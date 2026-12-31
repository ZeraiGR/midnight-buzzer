const voices = () => window.speechSynthesis?.getVoices().filter(v => /^ru(-|_|$)/i.test(v.lang)) || []

export function createSpeaker(button, mix = () => {}) {
  const synth = window.speechSynthesis
  const feedback = document.getElementById('speech-feedback')
  const files = new Map()
  const selects = [...document.querySelectorAll('[data-voice]')]
  let line, playing, timeout, pending

  function fillVoices() {
    const list = voices()
    selects.forEach(select => {
      let saved = select.value
      try { saved ||= localStorage.getItem(select.dataset.voice) } catch {}
      select.replaceChildren(new Option(select.dataset.name + ' · шоу', ''), ...list.map(v => new Option(v.name, v.voiceURI)))
      if (list.some(v => v.voiceURI === saved)) select.value = saved
      select.onchange = () => {
        try { localStorage.setItem(select.dataset.voice, select.value) } catch {}
      }
    })
  }
  if (selects.length) {
    fillVoices()
    synth?.addEventListener('voiceschanged', fillVoices)
    const input = document.getElementById('recordings')
    input.onchange = () => {
      for (const file of input.files) {
        if (/\.(mp3|wav|m4a)$/i.test(file.name)) files.set(file.name.replace(/\.[^.]+$/, ''), file)
      }
      document.getElementById('recording-count').textContent = 'Файлов в этой вкладке — ' + files.size
      input.value = ''
    }
  }

  function stop() {
    clearTimeout(timeout)
    feedback.hidden = true
    if (!playing && !pending) return
    clearTimeout(pending)
    pending = null
    const previous = playing
    playing = null
    if (previous instanceof Audio) {
      previous.pause()
      if (previous.src.startsWith('blob:')) URL.revokeObjectURL(previous.src)
      previous.removeAttribute('src')
      previous.load()
    } else if (previous) synth.cancel()
    mix(false)
    button.setAttribute('aria-pressed', 'false')
  }

  function failed() {
    stop()
    feedback.textContent = 'Не удалось включить голос. ' + line.text
    feedback.hidden = false
    timeout = setTimeout(() => { feedback.hidden = true }, 12000)
  }

  function play(role, url, builtIn = false) {
    if (!url && (!synth || !window.SpeechSynthesisUtterance)) return failed()
    const take = playing = url ? new Audio(url) : new SpeechSynthesisUtterance(line.text)
    const onError = () => {
      if (playing !== take) return
      if (!builtIn) return failed()
      clearTimeout(timeout)
      take.pause()
      take.removeAttribute('src')
      take.load()
      play(role)
    }
    const onEnd = () => { if (playing === take) stop() }
    timeout = setTimeout(onError, builtIn ? 10000 : 60000)
    take.onerror = onError
    if (url) {
      if (builtIn) {
        take.preservesPitch = true
        take.playbackRate = role ? 0.97 : 0.93
      }
      take.onplaying = () => {
        if (playing !== take) return
        clearTimeout(timeout)
        timeout = setTimeout(onEnd, 60000)
      }
      take.onended = onEnd
      take.play().catch(onError)
    } else {
      const list = voices()
      const voice = list.find(v => v.voiceURI === selects[role]?.value) || list[role] || list[0]
      if (voice) take.voice = voice
      take.lang = 'ru-RU'
      take.rate = role ? 0.92 : 1
      take.pitch = role ? 0.9 : 1
      take.onend = onEnd
      synth.speak(take)
    }
  }
  button.onclick = () => {
    if (!line || playing || pending) return stop()
    stop()
    const role = line.official ? 1 : 0
    const file = files.get(line.id)
    button.setAttribute('aria-pressed', 'true')
    const delay = mix(true)
    const begin = () => {
      pending = null
      if (file) play(role, URL.createObjectURL(file))
      else if (selects[role]?.value) play(role)
      else play(role, './voice/' + encodeURIComponent(line.id) + '.mp3?v=' + (line.id === 'chorus-rules' ? 6 : ['secret-rule','secret-draw'].includes(line.id) ? 4 : 3), true)
    }
    if (delay) pending = setTimeout(begin, delay)
    else begin()
  }
  window.addEventListener('pagehide', stop)
  return {
    stop,
    set(next) {
      if (line?.id !== next?.id || line?.text !== next?.text) stop()
      line = next
      button.disabled = !line
    }
  }
}
