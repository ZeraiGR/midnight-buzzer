import { connect } from './client.js'
import { chorusRules, chorusIntro } from './lines.js'
import { chorusTracks, presenter, playClip, silenceClip, quietForChorus } from './media.js'

const panel = document.getElementById('chorus')
const el = key => document.getElementById('chorus-' + key)
const actions = panel.querySelector('.actions')
const audio = el('audio')
const split = 10
let client, state, tracks, countdown, cutoff, online, resting

function error(message) {
  el('error').textContent = message
}

function stop() {
  clearTimeout(cutoff)
  clearInterval(countdown)
  el('retry').hidden = true
  audio.onplaying = audio.ontimeupdate = audio.onerror = audio.onended = null
  silenceClip()
}

function release() {
  if (!audio.src) return
  audio.pause()
  URL.revokeObjectURL(audio.src)
  audio.removeAttribute('src')
  audio.load()
}

function listen() {
  stop()
  error('')
  const track = tracks[state.round - 1]
  if (!track) return error('Откройте шоу в профиле с записями.')
  const intro = state.phase === 'listening'
  const end = track.start + (intro ? split : 30)
  const failed = () => {
    stop()
    error('Проверьте запись и нажмите «Включить звук» на общем экране.')
    el('retry').hidden = false
  }
  audio.onerror = failed
  if (!audio.src) audio.src = URL.createObjectURL(track.file)
  audio.onplaying = audio.ontimeupdate = function checkTime() {
    clearTimeout(cutoff)
    if (audio.paused || audio.seeking) return
    const left = end - audio.currentTime
    if (left > 0) cutoff = setTimeout(checkTime, Math.max(15,left * 1000))
    else {
      stop()
      if (intro) client.send({type:'open'})
    }
  }
  if (intro) audio.onended = failed
  playClip(audio,track.start + (intro ? 0 : split),failed)
}
el('retry').onclick = listen

function button(id, label, fn, primary = false) {
  const b = document.createElement('button')
  b.dataset.cmd = id
  b.textContent = label
  b.classList.toggle('primary',primary)
  b.onclick = fn
  actions.append(b)
  return b
}

function render(next) {
  const changed = state?.phase !== next.phase || state.round !== next.round || !online
  if (changed) {
    stop()
    if (state?.round !== next.round || next.phase === 'final') release()
    error('')
  }
  online = true
  state = next
  const {phase, players, round, score, total, buzzer, remaining} = state
  const lobby = phase === 'lobby'
  const singer = players.find(p => p.id === buzzer)
  const title = el('title'), copy = el('copy'), clock = el('clock')
  const send = type => () => client.send({type})
  actions.replaceChildren()
  el('names').textContent = ''
  el('invite').hidden = !lobby
  el('tag').textContent = 'Песня ' + round + ' из ' + total + ' · Семейный счёт ' + score
  clock.hidden = phase !== 'question'
  presenter.set(lobby ? chorusIntro : null)
  if (lobby) {
    el('tag').textContent = 'Правила · Песен в игре ' + tracks.length
    title.textContent = 'А дальше хором!'
    copy.textContent = chorusRules.join('\n').replace('Я знаю!', 'Я\u00a0знаю!')
    el('qr').src = next.qr
    el('code').textContent = next.code
    el('names').textContent = players.length ? 'В хоре · ' + players.map(p => p.name).join(', ') : 'Ждём первого участника…'
    button('start','Начать игру',() => client.send({type:'start',total:tracks.length}),true).disabled = !players.length
  } else if (phase === 'listening') {
    title.textContent = 'Слушаем…'
    copy.textContent = 'Как только песня замолчит, жмите «Я знаю!»'
    button('repeat','Сначала',listen)
  } else if (phase === 'question') {
    title.textContent = 'Кто продолжит?'
    copy.textContent = 'Жмите «Я знаю!» на телефоне'
    const deadline = performance.now() + remaining
    clearInterval(countdown)
    clock.textContent = Math.ceil(remaining / 1000)
    countdown = setInterval(() => {
      const ms = deadline - performance.now()
      clock.textContent = Math.max(0,Math.ceil(ms / 1000))
      if (ms <= 0) {
        clearInterval(countdown)
        if (online) client.send({type:'reveal'})
      }
    },100)
  } else if (phase === 'answering') {
    title.textContent = singer.name
    copy.textContent = 'Ваша очередь! Спойте продолжение вслух.'
    button('hit','Засчитать +1',() => client.send({type:'judge',correct:true}),true)
    button('miss','Не угадали',() => client.send({type:'judge',correct:false}))
  } else if (phase === 'result') {
    title.textContent = singer ? 'Семье +1!' : 'А дальше хором!'
    copy.textContent = tracks[round - 1]?.title || ''
    button('repeat','Ещё раз',listen)
    button('next',round === total ? 'К итогам' : 'Следующая песня',send('next'),true)
  } else if (phase === 'final') {
    el('tag').textContent = 'Семейный счёт'
    title.textContent = score + ' из ' + total
    copy.textContent = 'Браво! Соседи уже просят на бис.'
    button('restart','Сыграть ещё',send('restart'),true)
  }
  if (['question','answering','listening'].includes(phase)) {
    button('reveal','Продолжить песню',send('reveal'))
  }
  if (changed) restChorus(resting)
  panel.dispatchEvent(new Event('chorus-state'))
}

export function restChorus(enabled) {
  resting = enabled
  if (!state) return
  quietForChorus(!resting && ['listening','question','answering'].includes(state.phase))
  if (!resting && ['listening','result'].includes(state.phase)) listen()
}

export function openChorus() {
  panel.hidden = false
  resting = false
  online = false
  tracks = chorusTracks()
  el('tag').textContent = 'Правила'
  el('title').textContent = 'А дальше хором!'
  el('copy').textContent = chorusRules.join('\n')
  el('names').textContent = ''
  el('invite').hidden = el('clock').hidden = true
  actions.replaceChildren()
  presenter.set(chorusIntro)
  if (!tracks.length) {
    error('В этом браузере нет песен. Откройте шоу с рабочего стола Mac или добавьте записи в «Музыке» и снова откройте конкурс.')
    return
  }
  error('Подключаемся…')
  client = connect(render,error,ready => {
    if (!ready) {
      online = false
      stop()
      error('Подключаемся…')
    }
  })
  client.send({type:'create',mode:'chorus'})
}

export function closeChorus() {
  if (online && state && state.phase !== 'final') client.send({type:'finish'})
  client?.close()
  client = state = null
  stop()
  release()
  quietForChorus(false)
  el('clock').hidden = panel.hidden = true
}
