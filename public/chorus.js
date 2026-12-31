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
  clearInterval(countdown)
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
  stop()
  error('')
  const track = tracks[state.round - 1]
  if (!track) return error('Откройте шоу в профиле с записями.')
  const intro = state.phase === 'listening'
  const start = intro ? track.start : track.reveal
  const end = intro ? track.reveal - 10.18 : track.end
  const failed = () => {
    stop()
    error('Проверьте запись и нажмите «Включить звук» на общем экране.')
    el('retry').hidden = false
  }
  clip.hidden = false
  el('board').hidden = true
  const finish = () => {
    stop()
    if (intro) return client.send({type:'open'})
    clip.hidden = true
    scoreboard(state.players,'result')
  }
  video.onerror = failed
  if (!video.src) video.src = URL.createObjectURL(track.file)
  video.onplaying = video.ontimeupdate = function checkTime() {
    clearTimeout(cutoff)
    if (video.paused || video.seeking) return
    const left = end - video.currentTime
    if (left > 0) cutoff = setTimeout(checkTime, Math.max(15,left * 1000))
    else finish()
  }
  video.onended = intro ? failed : finish
  playClip(video,start,failed)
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

export function chorusAnswer() {
  const track = tracks[state.round - 1]
  return track?.choices[track.correct] || ''
}

function scoreboard(players,phase) {
  const board = el('board')
  board.replaceChildren()
  board.hidden = !['result','final'].includes(phase)
  if (board.hidden) return
  const final = phase === 'final'
  const medals = ['','🥇','🥈','🥉']
  for (const p of players) {
    const row = document.createElement('div')
    const name = document.createElement('span')
    const points = document.createElement('b')
    name.textContent = p.name
    points.textContent = p.score
    row.append(name,points)
    if (final) {
      const award = document.createElement('strong')
      award.textContent = p.award || medals[p.place] + ' ' + p.place + ' место'
      row.prepend(award)
      if (!p.award) row.style.setProperty('--delay',(3-p.place)*.8+'s')
    }
    board.append(row)
  }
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
  const {phase, players, round, total, buzzer, remaining} = state
  const lobby = phase === 'lobby'
  const singer = players.find(p => p.id === buzzer)
  const title = el('title'), copy = el('copy')
  const send = type => () => client.send({type})
  actions.replaceChildren()
  el('names').textContent = ''
  el('invite').hidden = !lobby
  el('tag').textContent = 'Песня ' + round + ' из ' + total
  panel.dataset.phase = phase
  const paused = phase === 'question' || phase === 'answering'
  clip.hidden = !paused && !['listening','result'].includes(phase)
  el('timer').hidden = !paused
  if (paused && changed) {
    // All four choices are visible five seconds before the reveal.
    const track = tracks[round - 1]
    if (!video.src) video.src = URL.createObjectURL(track.file)
    const frame = track.reveal - 5
    if (Math.abs(video.currentTime - frame) > .05) video.currentTime = frame
    el('timer').textContent = 'Ⅱ'
  }
  if (phase !== 'result') scoreboard(players,phase)
  else if (!changed) clip.hidden = !el('board').hidden
  el('number').textContent = round + ' / ' + total
  presenter.set(lobby ? chorusIntro : null)
  if (lobby) {
    el('tag').textContent = 'Правила · Песен в игре ' + tracks.length
    title.textContent = 'А дальше хором!'
    copy.textContent = chorusRules.join('\n')
    el('qr').src = next.qr
    el('code').textContent = next.code
    el('names').textContent = players.length ? 'В хоре · ' + players.map(p => p.name).join(', ') : 'Ждём первого участника…'
    button('start','Начать игру',() => client.send({type:'start',total:tracks.length}),true).disabled = !players.length
  } else if (phase === 'listening') {
    title.textContent = 'Слушаем…'
    copy.textContent = 'Вспоминайте продолжение.'
    button('repeat','Сначала',listen)
  } else if (phase === 'question') {
    title.textContent = state.blocked.length ? 'Перехват! Жмите на телефоне' : 'Знаете продолжение?'
    copy.textContent = 'Жмите на телефоне!'
    if (changed) {
      const deadline = Date.now() + remaining
      const tick = () => {
        const left = Math.max(0,deadline - Date.now())
        el('timer').textContent = Math.ceil(left/1000)
        if (!left) {
          clearInterval(countdown)
          if (online && state.phase === 'question') client.send({type:'lock'})
        }
      }
      countdown = setInterval(tick,200)
      tick()
    }
  } else if (phase === 'answering') {
    title.textContent = singer.name
    copy.textContent = 'Ваша очередь! Спойте или скажите продолжение.'
    button('hit','Засчитать +1',() => client.send({type:'judge',correct:true}),true)
    button('miss','Не засчитать',() => client.send({type:'judge',correct:false}))
  } else if (phase === 'result') {
    title.textContent = state.won ? singer.name + ' +1!' : 'А дальше хором!'
    copy.textContent = 'Правильный ответ · ' + chorusAnswer()
    button('repeat','Ещё раз',listen)
    button('next',round === total ? 'К итогам' : 'Следующая песня',send('next'),true)
  } else if (phase === 'final') {
    el('tag').textContent = 'Итоги концерта'
    title.textContent = 'Звёзды нашего хора'
    copy.textContent = 'Браво! Соседи уже просят на бис.'
    button('restart','Сыграть ещё',send('restart'),true)
  }
  if (phase === 'question') button('lock','Пропустить песню',send('lock'))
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
  el('board').hidden = true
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
