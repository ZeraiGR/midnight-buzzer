import { generations, songs } from './rounds.js'
import { createSpeaker } from './speaker.js'

const el = id => document.getElementById(id)
el('media-panel').innerHTML = `
  <audio id="song-clip" preload="metadata"></audio>
  <audio id="background-track" preload="none"></audio>
  <dialog id="player" aria-labelledby="playlist-title">
    <div class="player-top"><h2 id="playlist-title">Музыка</h2>
      <button id="close-player" aria-label="Закрыть">×</button></div>
    <p id="track-name" aria-live="polite"></p>
    <a id="open-playlist" target="_blank" rel="noopener noreferrer" href="https://music.yandex.ru/playlists/ed.45a892cb-6784-4b6d-a5ec-bab9aaec9424">Открыть в Яндекс Музыке ↗</a>
    <p id="external-music" class="player-note" role="status" hidden></p>
    <div class="player-controls" hidden>
      <button id="prev-track" aria-label="Предыдущий трек">❮</button>
      <button id="play-track">Играть</button>
      <button id="next-track" aria-label="Следующий трек">❯</button>
    </div>
    <label class="volume">Фон<input id="bg-level" type="range" min="0" max="100" value="38"></label>
    <p id="player-feedback" role="status"></p>
    <button id="manage-remote">Пульт ведущего</button>
    <details id="settings">
      <summary>Настройки</summary>
      <label class="volume">Ролики и песни<input id="clip-level" type="range" min="0" max="100" value="80"></label>
      <div id="queue"></div>
      <label class="choose-music">Выбрать песни<input id="playlist-files" type="file" accept="audio/*" multiple></label>
      <label class="choose-music" hidden>Выбрать папку<input id="playlist-folder" type="file" webkitdirectory multiple></label>
      <p class="player-note">Песни сохранятся в этом браузере. Новый выбор заменит плейлист. На сервер ничего не отправляется.</p>
      <p id="storage-note" role="status"></p>
      <button id="forget-music" hidden>Удалить плейлист из браузера</button>
      <details>
        <summary>Угадай песню · <span id="ready-count"></span></summary>
        <p class="player-note">Песни из плейлиста подбираются по названию. Для замены нажмите на нужную строку. Отдельные записи для конкурса сохраняются в этом браузере и не играют фоном.</p>
        <div id="answers"></div>
        <button id="forget-answers" hidden>Удалить отдельные записи</button>
        <p id="answer-note" role="status"></p>
      </details>
      <details>
        <summary>Голоса ведущего</summary>
        <label class="volume">Ведущий<select data-voice="mandarin-host" data-name="Евгений"></select></label>
        <label class="volume">Диктор<select data-voice="mandarin-announcer" data-name="Айдар"></select></label>
        <p class="player-note">Евгений ведёт игру, Айдар читает шуточные объявления. Вместо них можно выбрать русские голоса устройства.</p>
        <label class="choose-music">Выбрать реплики<input id="recordings" type="file" accept=".mp3,.m4a,.wav" multiple></label>
        <p class="player-note">Свои записи заменяют голос до перезагрузки. Например, welcome.mp3 для приветствия. Файлы остаются на устройстве.</p>
        <p id="recording-count" role="status"></p>
      </details>
    </details>
  </dialog>`
el('meme').innerHTML = `
  <img alt="Подсказка" id="hint-image" hidden>
  <video playsinline disablepictureinpicture preload="auto" aria-label="Видеошутка"></video>
  <div class="meme-actions">
    <button id="meme-replay">Ещё раз</button>
    <label class="choose-meme" hidden>Заменить мем<input id="meme-file" type="file" accept="video/*,image/*" disabled></label>
    <button id="meme-reset" hidden>Вернуть оригинал</button>
  </div>
  <small id="meme-storage" role="status" hidden></small>
  <p id="meme-error" role="status"></p>`

const music = el('background-track')
const player = el('player')
const video = el('meme').querySelector('video')
let context, bed, duck, clips
let queue = [], position = 0, musicUrl
let active, pending, selected
let playRequest = 0
const inputs = new WeakMap()
const replacements = new Map()
el('external-music').hidden = !window.mandarinMix

let chorusQuiet = false
export function quietForChorus(quiet) {
  chorusQuiet = quiet
  mixBackground(quiet)
}

// Only the Mac launcher provides this local volume control.
function mixBackground(quiet, seconds = 0.55) {
  quiet ||= chorusQuiet
  if (context) fade(duck, quiet ? 0.08 : 1, quiet ? seconds : 1.05)
  window.mandarinMix?.(quiet)
}

export const presenter = createSpeaker(el('presenter'), speaking => {
  if (speaking) {
    silenceClip()
  }
  mixBackground(speaking, 0.25)
  return speaking && window.mandarinMix ? 550 : 0
})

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
    duck = gain(el('presenter').getAttribute('aria-pressed') === 'true' ? 0.08 : 1)
    clips = gain(el('clip-level').value / 100)
    context.createMediaElementSource(music).connect(bed).connect(duck).connect(limiter)
    clips.connect(limiter)
  }
  if (context.state === 'suspended') context.resume()
}

el('bg-level').oninput = e => {
  const level = e.target.value / 100
  if (context) fade(bed, level, 0.08)
  window.mandarinMix?.(level)
}
el('clip-level').oninput = e => {
  if (context) fade(clips, e.target.value / 100, 0.08)
}
el('open-player').onclick = () => player.showModal()
el('close-player').onclick = () => player.close()
el('manage-remote').onclick = () => {
  player.close()
  el('pair-start').click()
}

let external = null
let musicCheck
el('external-music').addEventListener('transport', event => {
  if (external?.paused === event.detail?.paused) return
  clearTimeout(musicCheck)
  el('player-feedback').textContent = ''
  external = event.detail
  if (external) music.pause()
  updatePlayer()
})

export async function controlMusic(command) {
  const feedback = el('player-feedback')
  clearTimeout(musicCheck)
  feedback.textContent = command === 'connect' ? 'Подключаем Яндекс Музыку…' : ''
  const ok = await window.mandarinMusic(command).catch(() => false)
  const check = () => { feedback.textContent = 'Проверьте вкладку Яндекс Музыки и вход в аккаунт.' }
  if (!ok) return check()
  if (command === 'connect' || command === 'play' || command === 'pause') {
    musicCheck = setTimeout(() => {
      if (!external || (command !== 'connect' && external.paused !== (command === 'pause'))) check()
    }, 5000)
  }
}

function updatePlayer() {
  const stopped = external ? external.paused : music.paused
  const available = !!external || queue.length > 0
  el('toggle-music').classList.toggle('playing', !stopped)
  el('toggle-music').setAttribute('aria-label', !available ? 'Выбрать музыку' : stopped ? 'Включить музыку' : 'Поставить музыку на паузу')
  player.querySelector('.player-controls').hidden = !available
  el('play-track').textContent = stopped ? 'Играть' : 'Пауза'
  el('track-name').textContent = external || !queue.length ? 'Хиты Нового года' : queue[position].title
  el('open-playlist').hidden = available
  el('bg-level').parentElement.hidden = !available && !window.mandarinMix
  player.classList.toggle('yandex', !!external)
  for (const [i, button] of [...el('queue').children].entries()) {
    button.setAttribute('aria-current', String(i === position))
  }
}

function playMusic() {
  unlock()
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
  musicUrl = URL.createObjectURL(track.file)
  music.src = musicUrl
  updatePlayer()
  playMusic()
}

function list() {
  listAnswers()
  el('forget-music').hidden = !queue.length
  el('queue').replaceChildren(...queue.map(({title}, i) => {
    const item = document.createElement('button')
    item.textContent = (i+1) + '. ' + title
    item.onclick = () => choose(i)
    return item
  }))
}
// A single transaction replaces the whole list, including its private file copies.
function playlistStorage(files, key = 'songs') {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('mandarin-player', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('music')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      try {
        const tx = db.transaction('music', files ? 'readwrite' : 'readonly')
        const store = tx.objectStore('music')
        const op = !files ? store.get(key) : files.length ? store.put(files, key) : store.delete(key)
        tx.oncomplete = () => resolve(op.result)
        tx.onabort = () => reject(tx.error)
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}

// Store blobs, never temporary object URLs. Match by word across changes in round order.
function replaceHint(index, file) {
  const previous = replacements.get(index)
  if (previous) URL.revokeObjectURL(previous.url)
  if (!file) return replacements.delete(index)
  replacements.set(index, {file, url:URL.createObjectURL(file), image:file.type.startsWith('image/')})
}

const hintStorage = el('meme-storage')
try {
  for (const [word,file] of await playlistStorage(null, 'word-hints') || []) {
    const index = generations.findIndex(([name]) => name === word)
    if (index >= 0 && file instanceof Blob) replaceHint(index,file)
  }
} catch {
  hintStorage.textContent = 'Не удалось прочитать сохранённые подсказки.'
}

async function saveHint(file) {
  const index = selected
  replaceHint(index,file)
  showMeme(index)
  const note = file ? 'Сохраняем на устройстве…' : 'Удаляем с устройства…'
  hintStorage.textContent = note
  const current = replacements.get(index)
  const copies = Array.from(replacements, ([i,item]) => [generations[i][0],item.file])
  let result
  try {
    await playlistStorage(copies, 'word-hints')
    result = file ? 'Сохранено в этом браузере.' : 'Локальная копия удалена.'
  } catch {
    result = file ? 'Не удалось сохранить. Замена действует только в этой вкладке.' : 'Не удалось удалить копию. После перезагрузки она может вернуться.'
  }
  if (index === selected && replacements.get(index) === current) hintStorage.textContent = result
}

const storageNote = el('storage-note')
async function savePlaylist() {
  const songs = queue
  storageNote.textContent = songs.length ? 'Сохраняем на устройстве…' : 'Удаляем плейлист…'
  try {
    await playlistStorage(songs)
    if (songs === queue) storageNote.textContent = songs.length ? 'Плейлист сохранён в этом браузере.' : 'Локальная копия удалена.'
  } catch {
    if (songs !== queue) return
    el('forget-music').hidden = false
    storageNote.textContent = songs.length ? 'Не удалось сохранить плейлист. Новые песни доступны до закрытия страницы.' : 'Не удалось удалить копию. Очистите данные сайта в браузере.'
  }
}

const videos = new Map(await playlistStorage(null, 'song-videos').catch(() => []))
let libraryChanged = false
playlistStorage().then(songs => {
  if (libraryChanged || !songs?.length) return
  queue = songs
  list()
  updatePlayer()
}).catch(() => {
  if (!libraryChanged) storageNote.textContent = 'Хранилище браузера недоступно. Выберите песни для этой вкладки.'
})

el('forget-music').onclick = () => {
  libraryChanged = true
  music.pause()
  music.removeAttribute('src')
  music.load()
  if (musicUrl) URL.revokeObjectURL(musicUrl)
  musicUrl = null
  queue = []
  position = 0
  el('player-feedback').textContent = ''
  list()
  updatePlayer()
  savePlaylist()
}

updatePlayer()
music.onplaying = music.onpause = updatePlayer
music.onended = () => choose(position+1)
el('next-track').onclick = () => external ? controlMusic('next') : choose(position+1)
el('prev-track').onclick = () => external ? controlMusic('previous') : choose(position-1)
el('play-track').onclick = el('toggle-music').onclick = () => {
  if (external) controlMusic(external.paused ? 'play' : 'pause')
  else if (!queue.length) player.showModal()
  else if (!music.src) choose(0)
  else if (music.paused) playMusic()
  else music.pause()
}
const folder = el('playlist-folder')
folder.parentElement.hidden = !('webkitdirectory' in folder)
folder.onchange = el('playlist-files').onchange = e => {
  const files = Array.from(e.target.files).filter(file =>
    file.type.startsWith('audio/') || /\.(mp3|m4a|wav|flac|ogg|aac|opus)$/i.test(file.name))
  e.target.value = ''
  if (!files.length) {
    el('player-feedback').textContent = 'Аудиозаписей не нашлось. Выберите песни в формате MP3 или M4A.'
    return
  }
  if (e.target === folder) files.sort((a,b) => a.webkitRelativePath.localeCompare(b.webkitRelativePath, 'ru', {numeric:true}))
  libraryChanged = true
  queue = files.map(file => ({file, title:file.name.replace(/\.[^.]+$/, '')}))
  list()
  choose(0)
  savePlaylist()
}

export function enterContest(mode) {
  document.body.dataset.scene = mode
  if (queue.length && !music.src && !window.mandarinMix) choose(0)
}

function finishClip(source) {
  if (source !== active) return
  clearTimeout(pending)
  pending = null
  active = null
  mixBackground(false)
}

export function silenceClip() {
  const source = active
  if (!source) return
  finishClip(source)
  fade(inputs.get(source), 0, 0.12)
  setTimeout(() => { if (source !== active) source.pause() }, 135)
}

export function playClip(source, start, failed, backgroundQuiet = false) {
  presenter.stop()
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
  // Consecutive words reuse the same video element. An older play() can still reject.
  const request = ++playRequest
  active = source
  const wait = backgroundQuiet || (music.paused && !window.mandarinMix) ? 0 : 550
  mixBackground(true, wait / 1000)
  fade(level, 0, 0.08)
  const begin = () => {
    pending = null
    if (active !== source) return
    source.currentTime = start
    source.play().then(() => {
      if (active === source && request === playRequest) {
        fade(level, 1, 0.18)
        if (source instanceof HTMLVideoElement) source.classList.add('visible')
      }
    }).catch(() => {
      if (active !== source || request !== playRequest) return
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

export function showMeme(index) {
  silenceClip()
  presenter.stop()
  selected = index
  el('meme').hidden = false
  document.body.classList.add('has-meme')
  const local = replacements.get(index)
  el('meme-reset').hidden = el('meme-file').disabled || !local
  el('meme-error').textContent = ''
  hintStorage.textContent = local ? 'Локальная подсказка' : ''
  const image = el('hint-image')
  const still = local ? local.image : !generations[index][1].startsWith('./memes/')
  el('meme-replay').hidden = video.hidden = still
  image.hidden = !still
  image.onload = image.onerror = video.onloadeddata = video.onerror = null
  if (still) {
    image.style.visibility = 'hidden'
    image.onload = () => {
      image.style.setProperty('--ratio', image.naturalWidth / image.naturalHeight)
      image.style.visibility = ''
    }
    image.onerror = () => {
      image.hidden = true
      el('meme-error').textContent = 'Подсказка недоступна.'
    }
    const number = String(index+1).padStart(2,'0')
    image.src = local?.url || './word-hints/' + number + (number === '04' ? '.png' : '.jpg')
    return
  }
  const src = local?.url || generations[index][1]
  if (video.getAttribute('src') !== src || video.error) video.src = src
  video.onloadeddata = () => {
    video.style.setProperty('--ratio', video.videoWidth / video.videoHeight)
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
  video.onerror = video.onloadeddata = null
  silenceClip()
  clearTimeout(endTimer)
  if (!el('song-video').hidden) {
    el('song-video').hidden = true
    songVideo.classList.remove('visible')
    songVideo.onerror = null
    songVideo.removeAttribute('src')
    songVideo.load()
  }
  if (clipUrl) {
    URL.revokeObjectURL(clipUrl)
    clipUrl = null
  }
  el('meme').hidden = true
  document.body.classList.remove('has-meme')
}

el('meme-replay').onclick = () => showMeme(selected)
export function setVideoEditor(enabled) {
  const input = el('meme-file')
  input.disabled = input.parentElement.hidden = !enabled
  hintStorage.hidden = !enabled
  el('meme-reset').hidden = !enabled || !replacements.has(selected)
}
el('meme-file').onchange = e => {
  if (e.target.disabled) return
  const file = e.target.files[0]
  if (!file) return
  e.target.value = ''
  if (/^(video|image)\//.test(file.type)) saveHint(file)
}
el('meme-reset').onclick = () => {
  if (el('meme-file').disabled) return
  saveHint(null)
}

// Separate local recordings take priority over matches in the background playlist.
const clip = el('song-clip')
const songVideo = el('song-video').querySelector('video')
function songFile(i) {
  return videos.get(songs[i].solution)
}
const normal = name => ' ' + name.normalize('NFC').toLowerCase().replaceAll('ё','е').replace(/[^а-яa-z0-9]+/g, ' ').trim() + ' '
let answers = [], changed = false, clipUrl, endTimer
function recording(i) {
  const [first, second] = songs[i].solution.split(' — ')
  const title = normal(second.startsWith('«') ? first : second)
  return answers[songs[i].slot-1] || queue.find(track => normal(track.title).replace(' 5 минут ', ' пять минут ').includes(title))?.file
}

async function loadChorus() {
  const files = new Map(await playlistStorage(null,'chorus-videos'))
  if (!files.has('quiz.json')) return []
  const rounds = JSON.parse(await files.get('quiz.json').text())
  return rounds.filter(row => files.has(row.file) && row.start >= 0 && row.reveal > row.start + 10.2 &&
    row.end > row.reveal && row.choices?.length === 4 && [0,1,2,3].includes(row.correct))
    .map(row => ({...row,file:files.get(row.file)}))
}

export const chorusTracks = await loadChorus().catch(() => [])

export function songNotice(i) {
  if (i < 0) return 'Записей для конкурса · ' + el('ready-count').textContent
  return songFile(i) || recording(i) ? '' : 'Для этой песни нет файла. На общем экране откройте «Музыка» → «Угадай песню» и выберите запись.'
}

function listAnswers() {
  let count = 0
  el('answers').replaceChildren(...songs.map(({solution, start}, i) => {
    const movie = songFile(i)
    const file = movie || recording(i)
    const row = document.createElement('label')
    row.className = 'choose-music'
    row.textContent = solution
    const status = document.createElement('small')
    status.textContent = movie ? 'Видео · 30 секунд' : file ? file.name : 'Выбрать запись'
    if (file) {
      count++
      status.className = 'ready'
    }
    if (movie) {
      row.append(status)
      return row
    }
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'audio/*'
    input.onchange = () => {
      const file = input.files[0]
      if (!file) return
      const probe = new Audio()
      probe.preload = 'metadata'
      status.textContent = 'Проверяем запись…'
      probe.onerror = probe.onloadedmetadata = () => {
        probe.onerror = probe.onloadedmetadata = null
        URL.revokeObjectURL(probe.src)
        if (!row.isConnected) return
        if (!(probe.duration >= start + 30)) {
          status.textContent = 'Запись не читается или короче ' + (start + 30) + ' секунд'
          status.className = ''
          input.value = ''
          return
        }
        answers[songs[i].slot-1] = file
        saveAnswers()
      }
      probe.src = URL.createObjectURL(file)
    }
    row.append(status, input)
    return row
  }))
  el('ready-count').textContent = count + ' из ' + songs.length
  el('forget-answers').hidden = !answers.length
}

async function saveAnswers() {
  changed = true
  listAnswers()
  const note = el('answer-note')
  note.textContent = 'Сохраняем…'
  try {
    await playlistStorage(answers, 'answers')
    note.textContent = answers.length ? 'Записи сохранены в браузере.' : 'Отдельные записи удалены.'
  } catch {
    note.textContent = 'Не удалось изменить данные браузера. Выбор действует до перезагрузки.'
  }
}
el('forget-answers').onclick = () => { answers = []; saveAnswers() }
listAnswers()
playlistStorage(undefined, 'answers').then(saved => {
  if (!changed && saved) { answers = saved; listAnswers() }
}).catch(() => {})

function replaySong() {
  songVideo.classList.remove('visible')
  el('feedback').textContent = ''
  const fail = () => {
    el('feedback').textContent = 'Не удалось включить клип. Нажмите «Ещё раз».'
  }
  songVideo.onerror = () => {
    if (active === songVideo) { finishClip(songVideo); fail() }
  }
  playClip(songVideo, 0, fail)
}
el('song-replay').onclick = replaySong

export function playAnswer(i) {
  const movie = songFile(i)
  if (movie) {
    // The local video is already cut to the requested 30 seconds.
    el('song-video').hidden = false
    songVideo.src = clipUrl = URL.createObjectURL(movie)
    replaySong()
    return
  }
  const file = recording(i)
  if (!file) return
  const start = songs[i].start
  const fail = () => {
    if (document.body.dataset.scene === 'songs' && !el('solution').hidden) {
      el('feedback').textContent = 'Проверьте запись в «Музыке».'
    }
  }
  clip.onerror = () => { if (active === clip) { finishClip(clip); fail() } }
  clip.onloadedmetadata = () => {
    if (active === clip && clip.duration < start + 30) { silenceClip(); fail() }
  }
  clip.src = clipUrl = URL.createObjectURL(file)
  clip.onplaying = clip.ontimeupdate = function checkEnd() {
    clearTimeout(endTimer)
    if (active !== clip || clip.paused) return
    const remaining = start + 30 - clip.currentTime
    if (remaining <= 0) silenceClip()
    else endTimer = setTimeout(checkEnd, Math.max(10, remaining * 1000))
  }
  playClip(clip, start, fail)
}
