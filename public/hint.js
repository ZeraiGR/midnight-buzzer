// Keep third-party scripts inside the YouTube frame. Only accept messages from this player.
const origin = 'https://www.youtube-nocookie.com'

export function youtubeHint(id, poster, {mix, level, failed}) {
  const status = poster.querySelector('output')
  status.textContent = 'Загружаем видео…'
  const frame = document.createElement('iframe')
  frame.title = 'Видеоподсказка'
  frame.allow = 'autoplay; encrypted-media; fullscreen'
  frame.referrerPolicy = 'strict-origin'
  frame.src = origin + '/embed/' + id + '?enablejsapi=1&playsinline=1&rel=0&origin=' + encodeURIComponent(location.origin)
  let playing = false, started = false, disposed = false, ducked = false
  let start, fade
  const send = data => frame.contentWindow?.postMessage(JSON.stringify(data), origin)
  const command = (func, ...args) => send({event:'command',func,args})
  const listen = () => send({event:'listening',id:frame.id})
  const handshake = setInterval(listen, 350)
  const timeout = setTimeout(() => fail('YouTube не ответил. Проверьте подключение.'), 12000)

  function release() {
    clearTimeout(start)
    clearInterval(fade)
    if (ducked) mix(false)
    ducked = false
    playing = false
  }
  function destroy() {
    if (disposed) return
    disposed = true
    clearTimeout(timeout)
    clearInterval(handshake)
    window.removeEventListener('message', receive)
    frame.remove()
    status.textContent = ''
    poster.hidden = false
    release()
  }
  function fail(message) {
    if (disposed) return
    destroy()
    status.textContent = message
    failed()
  }
  function receive(event) {
    if (event.origin !== origin || event.source !== frame.contentWindow || disposed) return
    let data
    try { data = JSON.parse(event.data) } catch { return }
    if (data?.event === 'onError') return fail('Не удалось запустить видео YouTube.')
    if (data?.event === 'onReady' || data?.event === 'initialDelivery') {
      if (started) return
      started = true
      clearInterval(handshake)
      for (const name of ['onStateChange','onError','onAutoplayBlocked']) command('addEventListener',name)
      command('setVolume',0)
      frame.hidden = false
      poster.hidden = true
      ducked = true
      mix(true)
      start = setTimeout(() => command('playVideo'),550)
      return
    }
    const state = data?.event === 'onStateChange' ? data.info : data?.info?.playerState
    if (data?.event === 'onAutoplayBlocked' || state === 2 || state === 0) {
      clearTimeout(timeout)
      frame.hidden = false
      poster.hidden = true
      release()
      return
    }
    if (state !== 1 || playing) return
    clearTimeout(timeout)
    poster.hidden = true
    frame.hidden = false
    if (!ducked) mix(true)
    ducked = true
    playing = true
    let step = 0
    fade = setInterval(() => {
      command('setVolume', Math.round(level() * ++step / 6))
      if (step === 6) clearInterval(fade)
    },30)
  }
  frame.id = 'youtube-hint'
  frame.hidden = true
  window.addEventListener('message', receive)
  poster.after(frame)
  return {destroy, volume:() => command('setVolume',level())}
}
