import { tracks } from './tracks.js'

const el = id => document.getElementById(id)
el('media-panel').innerHTML = `
  <audio id="background-track" preload="none"></audio>
  <dialog id="player" aria-labelledby="playlist-title">
    <div class="player-top"><h2 id="playlist-title">Музыка вечера</h2>
      <button id="close-player" aria-label="Закрыть">×</button></div>
    <p id="track-name" aria-live="polite"></p>
    <div class="player-controls">
      <button id="prev-track" aria-label="Предыдущий трек">❮</button>
      <button id="play-track">Играть</button>
      <button id="next-track" aria-label="Следующий трек">❯</button>
    </div>
    <label class="volume">Фон<input id="bg-level" type="range" min="0" max="100" value="38"></label>
    <label class="volume">Ролики и песни<input id="clip-level" type="range" min="0" max="100" value="80"></label>
    <div id="queue"></div>
    <label class="choose-music">Выбрать свои песни<input id="playlist-files" type="file" accept="audio/*" multiple></label>
    <p class="player-note">Можно выбрать сразу несколько песен. Они останутся в этой вкладке.</p>
    <button id="originals" hidden>Вернуть музыку вечера</button>
    <p id="player-feedback" role="status"></p>
  </dialog>`
el('meme').innerHTML = `
  <video playsinline preload="auto" aria-label="Видеошутка"></video>
  <div class="meme-actions">
    <button id="meme-replay">Ещё раз</button>
    <label class="choose-meme">Своё видео<input id="meme-file" type="file" accept="video/*"></label>
    <button id="meme-reset" hidden>Вернуть оригинал</button>
  </div>
  <p id="meme-error" role="status"></p>`

const music = el('background-track')
const player = el('player')
const video = el('meme').querySelector('video')
let context, bed, duck, clips
let queue = tracks, position = 0, musicUrl, started = false
let active, pending, selected
const inputs = new WeakMap()
const replacements = new Map()

function fade(gain, target, seconds) {
  const param = gain.gain
  const now = context.currentTime
  // Anchor the new ramp here, even when the previous ramp ended seconds ago.
  const value = param.value
  param.cancelScheduledValues(now)
  param.setValueAtTime(value, now)
  param.linearRampToValueAtTime(target, now + seconds)
}

function gain(value) {
  const node = context.createGain()
  node.gain.value = value
  return node
}

// The ducking stage is separate so moving the background slider cannot unmute a ducked track.
function unlock() {
  if (!context) {
    context = new AudioContext()
    const limiter = context.createDynamicsCompressor()
    limiter.threshold.value = -9
    limiter.knee.value = 8
    limiter.ratio.value = 6
    limiter.attack.value = 0.006
    limiter.release.value = 0.24
    limiter.connect(context.destination)
    bed = gain(el('bg-level').value / 100)
    duck = gain(1)
    clips = gain(el('clip-level').value / 100)
    context.createMediaElementSource(music).connect(bed).connect(duck).connect(limiter)
    clips.connect(limiter)
  }
  if (context.state === 'suspended') context.resume()
}

el('bg-level').oninput = e => { if (context) fade(bed, e.target.value / 100, 0.08) }
el('clip-level').oninput = e => { if (context) fade(clips, e.target.value / 100, 0.08) }
el('open-player').onclick = () => player.showModal()
el('close-player').onclick = () => player.close()

function updatePlayer() {
  const stopped = music.paused
  el('toggle-music').textContent = stopped ? '▶' : 'Ⅱ'
  el('toggle-music').setAttribute('aria-label', stopped ? 'Включить музыку' : 'Поставить музыку на паузу')
  el('play-track').textContent = stopped ? 'Играть' : 'Пауза'
  el('track-name').textContent = queue[position].title
  for (const [i, button] of [...el('queue').children].entries()) {
    button.setAttribute('aria-current', String(i === position))
  }
}

function playMusic() {
  unlock()
  started = true
  el('player-feedback').textContent = ''
  music.play().catch(error => {
    if (error.name === 'AbortError') return
    el('player-feedback').textContent = 'Не удалось включить запись. Выберите другой трек.'
    updatePlayer()
  })
}

function choose(i) {
  position = (i + queue.length) % queue.length
  const track = queue[position]
  if (musicUrl) URL.revokeObjectURL(musicUrl)
  musicUrl = track.file ? URL.createObjectURL(track.file) : null
  music.src = musicUrl || track.src
  updatePlayer()
  playMusic()
}

function list() {
  el('queue').replaceChildren(...queue.map(({title}, i) => {
    const item = document.createElement('button')
    item.textContent = (i+1) + '. ' + title
    item.onclick = () => choose(i)
    return item
  }))
  el('originals').hidden = queue === tracks
}
list()
updatePlayer()
music.onplaying = music.onpause = updatePlayer
music.onended = () => choose(position+1)
el('next-track').onclick = () => choose(position+1)
el('prev-track').onclick = () => choose(position-1)
el('play-track').onclick = el('toggle-music').onclick = () => {
  if (!music.src) choose(0)
  else if (music.paused) playMusic()
  else music.pause()
}
el('playlist-files').onchange = e => {
  const files = Array.from(e.target.files)
  if (!files.length) return
  queue = files.map(file => ({file, title:file.name.replace(/\.[^.]+$/, '')}))
  e.target.value = ''
  list()
  choose(0)
}
el('originals').onclick = () => { queue = tracks; list(); choose(0) }

export function enterContest(mode) {
  document.body.dataset.scene = mode
  if (!started) choose(0)
}

function finishClip(source) {
  if (source !== active) return
  clearTimeout(pending)
  pending = null
  active = null
  fade(duck, 1, 1.05)
}

export function silenceClip() {
  const source = active
  if (!source) return
  finishClip(source)
  fade(inputs.get(source), 0, 0.12)
  setTimeout(() => { if (source !== active) source.pause() }, 135)
}

export function playClip(source, start, failed) {
  unlock()
  if (active && active !== source) silenceClip()
  clearTimeout(pending)
  if (!inputs.has(source)) {
    const level = gain(0)
    context.createMediaElementSource(source).connect(level).connect(clips)
    inputs.set(source, level)
    source.addEventListener('ended', () => finishClip(source))
    source.addEventListener('pause', () => {
      if (source.paused && !pending) finishClip(source)
    })
  }
  const level = inputs.get(source)
  active = source
  const wait = music.paused ? 0 : 550
  fade(duck, 0.08, wait / 1000)
  fade(level, 0, 0.08)
  const begin = () => {
    pending = null
    if (active !== source) return
    source.currentTime = start
    source.play().then(() => {
      if (active === source) {
        fade(level, 1, 0.18)
        if (source === video) video.classList.add('visible')
      }
    }).catch(() => {
      if (active !== source) return
      finishClip(source)
      failed()
    })
  }
  if (wait) pending = setTimeout(begin, wait)
  else begin()
}

function replay() {
  video.classList.remove('visible')
  el('meme-error').textContent = ''
  playClip(video, 0, () => {
    el('meme-error').textContent = 'Нажмите «Ещё раз» или выберите другое видео.'
  })
}
export function prepareMeme(index) {
  const src = replacements.get(index) || './memes/' + String(index+1).padStart(2,'0') + '.mp4'
  if (video.getAttribute('src') !== src || video.error) video.src = src
}

export function showMeme(index) {
  selected = index
  el('meme').hidden = false
  document.body.classList.add('has-meme')
  el('meme-reset').hidden = !replacements.has(index)
  prepareMeme(index)
  video.onloadeddata = () => {
    if (el('meme').hidden) return
    el('meme').scrollIntoView({block:'nearest',behavior:'instant'})
  }
  if (video.readyState >= 2) video.onloadeddata()
  video.onerror = () => {
    finishClip(video)
    el('meme-error').textContent = 'Не удалось открыть ролик. Попробуйте другое видео.'
  }
  replay()
}

export function leaveRound() {
  silenceClip()
  el('meme').hidden = true
  document.body.classList.remove('has-meme')
}

el('meme-replay').onclick = replay
el('meme-file').onchange = e => {
  const file = e.target.files[0]
  if (!file) return
  if (replacements.has(selected)) URL.revokeObjectURL(replacements.get(selected))
  replacements.set(selected, URL.createObjectURL(file))
  e.target.value = ''
  showMeme(selected)
}
el('meme-reset').onclick = () => {
  URL.revokeObjectURL(replacements.get(selected))
  replacements.delete(selected)
  showMeme(selected)
}
