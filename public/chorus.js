import { connect } from './client.js'
import { chorusRules, chorusIntro } from './lines.js'
import { chorusTracks, presenter, playClip, silenceClip, quietForChorus } from './media.js'

const panel = document.getElementById('chorus')
const el = key => document.getElementById('chorus-' + key)
const actions = panel.querySelector('.actions')
const video = el('video')
const clip = el('clip')
let client, state, tracks, countdown, cutoff, online, resting

function error(message) {
  el('error').textContent = message
}

function stop() {
  clearTimeout(cutoff)
  clearTimeout(countdown)
  el('retry').hidden = true
  video.onplaying = video.ontimeupdate = video.onerror = video.onended = null
  silenceClip()
  video.pause()
}

function release() {
  if (!video.src) return
  video.pause()
  URL.revokeObjectURL(video.src)
  video.removeAttribute('src')
  video.load()
}

function listen() {
  if (state.phase !== 'question') stop()
  error('')
  const track = tracks[state.round - 1]
  if (!track) return error('Откройте шоу в профиле с записями.')
  const intro = state.phase === 'listening'
  const voting = state.phase === 'question'
  const boundary = track.reveal - .18
  const start = intro ? track.start : voting ? boundary - state.remaining/1000 : track.reveal
  const end = intro ? boundary - 10 : voting ? boundary : track.end
  const failed = () => {
    stop()
    error('Проверьте запись и нажмите «Включить звук» на общем экране.')
    el('retry').hidden = false
  }
  video.onerror = failed
  if (!video.src) video.src = URL.createObjectURL(track.file)
  video.onplaying = video.ontimeupdate = function checkTime() {
    clearTimeout(cutoff)
    if (video.paused || video.seeking) return
    const left = end - video.currentTime
    if (left > 0) cutoff = setTimeout(checkTime, Math.max(15,left * 1000))
    else {
      stop()
      if (intro) client.send({type:'open',choices:track.choices,correct:track.correct})
      if (voting) client.send({type:'lock'})
    }
  }
  if (intro) video.onended = failed
  playClip(video,start,failed,voting)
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
  const title = el('title'), copy = el('copy')
  const send = type => () => client.send({type})
  actions.replaceChildren()
  el('names').textContent = ''
  el('invite').hidden = !lobby
  el('tag').textContent = 'Песня ' + round + ' из ' + total + ' · Семейный счёт ' + score
  panel.dataset.phase = phase
  clip.hidden = !['listening','question','result'].includes(phase)
  el('number').textContent = round + ' / ' + total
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
    copy.textContent = 'Готовьтесь выбрать продолжение.'
    button('repeat','Сначала',listen)
  } else if (phase === 'question') {
    title.textContent = 'Выбирайте на телефоне'
    copy.textContent = 'Ответили ' + state.count + ' из ' + players.length + (singer ? ' · Споёт ' + singer.name : '')
    if (changed) {
      // The video contains the countdown. Close even if playback stalls.
      countdown = setTimeout(() => {
        if (online && state.phase === 'question') client.send({type:'lock'})
      },remaining + 50)
    }
  } else if (phase === 'answering') {
    title.textContent = singer.name
    copy.textContent = 'Ваша очередь! Спойте продолжение вслух.'
    button('hit','Засчитать +1',() => client.send({type:'judge',correct:true}),true)
    button('miss','Не угадали',() => client.send({type:'judge',correct:false}))
  } else if (phase === 'result') {
    title.textContent = state.won ? 'Семье +1!' : 'А дальше хором!'
    copy.textContent = 'Правильный ответ · ' + state.choices[state.correct]
    button('repeat','Ещё раз',listen)
    button('next',round === total ? 'К итогам' : 'Следующая песня',send('next'),true)
  } else if (phase === 'final') {
    el('tag').textContent = 'Семейный счёт'
    title.textContent = score + ' из ' + total
    copy.textContent = 'Браво! Соседи уже просят на бис.'
    button('restart','Сыграть ещё',send('restart'),true)
  }
  if (phase === 'question') button('lock','Завершить ответы',send('lock'))
  if (changed) restChorus(resting)
  panel.dispatchEvent(new Event('chorus-state'))
}

export function restChorus(enabled) {
  resting = enabled
  if (!state) return
  quietForChorus(!resting && ['listening','question','answering'].includes(state.phase))
  if (!resting && ['listening','question','result'].includes(state.phase)) listen()
}

export function openChorus() {
  panel.hidden = false
  resting = false
  online = false
  tracks = chorusTracks
  clip.hidden = true
  el('tag').textContent = 'Правила'
  el('title').textContent = 'А дальше хором!'
  el('copy').textContent = chorusRules.join('\n')
  el('names').textContent = ''
  el('invite').hidden = true
  actions.replaceChildren()
  presenter.set(chorusIntro)
  if (!tracks.length) {
    error('Нет видео для конкурса. Перезапустите «Мандарин + Яндекс Музыка» с рабочего стола Mac.')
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
  delete panel.dataset.phase
  panel.hidden = true
}
