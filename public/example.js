import { generations, songs } from './rounds.js'
import { enterContest, leaveRound, playClip, prepareMeme, showMeme, silenceClip } from './media.js'

// Для другого домена замените адрес игры и задайте PARENT_ORIGIN на сервере.
const game = new URL('./', location.href)
const frame = document.querySelector('iframe')
const menu = document.querySelector('main')
const results = document.querySelector('section')
const scores = results.querySelector('ol')

function tick() {
  const now = new Date()
  const seconds = Math.ceil((new Date(now.getFullYear()+1, 0, 1) - now)/1000)
  const clock = [Math.floor(seconds/3600)%24, Math.floor(seconds/60)%60, seconds%60]
  document.querySelector('time').textContent = 'До Нового года ' + Math.floor(seconds/86400) +
    ' дн. ' + clock.map(n => String(n).padStart(2,'0')).join(':')
}
tick()
setInterval(tick, 1000)

menu.querySelector('[data-game="mandarin"]').onclick = () => {
  enterContest('mandarin')
  menu.hidden = true
  frame.hidden = false
  frame.src = game.href
}
window.addEventListener('message', ({origin, source, data}) => {
  if (origin !== game.origin || source !== frame.contentWindow || data?.version !== 1) return
  if (data.type === 'mandarin.finished') {
    results.hidden = false
    scores.replaceChildren(...data.scores.sort((a,b) => b.score-a.score).map(player => {
      const row = document.createElement('li')
      row.textContent = player.name + ' · ' + player.score
      return row
    }))
  }
  if (data.type === 'mandarin.left') {
    document.body.dataset.scene = 'menu'
    frame.hidden = true
    frame.removeAttribute('src')
    menu.hidden = false
  }
})

const el = id => document.getElementById(id)
const stage = document.querySelector('article')
const rules = {
  generations: ['Битва поколений', `Разделитесь на «Молодых» и «Вечно молодых». По очереди объясняйте слова другого поколения. У каждой команды по ${generations.length / 2} ходов. Гуглить запрещено. Уверенно нести чушь разрешается.`, 'Начать битву'],
  secret: ['Чей это секрет?', 'Запишите по одному забавному факту о себе без имени и сложите записки в шляпу. Например, «Я тайно репетирую интервью в душе».', 'Начать расследование'],
  songs: ['Угадай песню по описанию', 'Ведущий читает описание. Угадайте название, откройте ответ и спойте вместе! Для отрывка выберите на устройстве свою запись песни. Файл остаётся в браузере.', 'Поехали!']
}
let mode, index
let audio, objectUrl, stopTimer, preloadTimer

function stopMusic() {
  leaveRound()
  clearTimeout(preloadTimer)
  clearTimeout(stopTimer)
  audio?.pause()
  if (objectUrl) URL.revokeObjectURL(objectUrl)
  audio = objectUrl = null
  el('file').value = ''
  el('feedback').textContent = ''
  el('play').disabled = true
  el('play').onclick = null
  el('play').textContent = el('play').dataset.label || ''
}

function back() {
  stopMusic()
  document.body.dataset.scene = 'menu'
  stage.hidden = true
  menu.hidden = false
}

function showRound() {
  stopMusic()
  const [title, intro, start] = rules[mode]
  const count = mode === 'songs' ? songs.length : mode === 'generations' ? generations.length : 1
  if (index >= count) return back()
  el('solution').hidden = el('music').hidden = true
  el('reveal').hidden = index < 0 || mode === 'secret'
  el('reveal').textContent = 'Показать ответ'
  el('next').textContent = index < 0 ? start : index + 1 === count ? 'К конкурсам' : 'Дальше'
  el('tag').textContent = index < 0 ? 'Как играть' : (index+1) + ' из ' + count
  el('title').textContent = title
  el('text').textContent = intro
  if (index < 0) return
  if (mode === 'secret') {
    el('tag').textContent = 'Передайте шляпу ведущему'
    el('text').textContent = 'Вытяните записку и прочитайте её вслух. После догадок автор признаётся и рассказывает подробности. Повторяйте, пока шляпа не опустеет.'
  } else if (mode === 'generations') {
    // Let the previous clip fade out before reusing the video element.
    preloadTimer = setTimeout(() => prepareMeme(index), 150)
    const [word, hint, answer] = generations[index]
    el('tag').textContent += index % 2 ? ' · Молодые' : ' · Вечно молодые'
    el('title').textContent = word
    el('text').textContent = hint
    el('solution').textContent = answer
  } else {
    const song = songs[index]
    el('title').textContent = song.tag
    el('text').textContent = song.text
    el('solution').textContent = song.solution
    const time = n => Math.floor(n/60) + ':' + String(n%60).padStart(2,'0')
    el('play').dataset.label = 'Включить ' + time(song.start) + '–' + time(song.start + 30)
    el('play').textContent = el('play').dataset.label
  }
}

for (const button of menu.querySelectorAll('[data-game]')) {
  if (!rules[button.dataset.game]) continue
  button.onclick = () => {
    menu.hidden = true
    stage.hidden = false
    mode = button.dataset.game
    enterContest(mode)
    index = -1
    showRound()
  }
}
el('back').onclick = back
el('next').onclick = () => { index++; showRound() }
el('reveal').onclick = () => {
  el('solution').hidden = false
  el('reveal').hidden = true
  el('music').hidden = mode !== 'songs'
  if (mode === 'generations') {
    clearTimeout(preloadTimer)
    showMeme(index)
  }
}

el('file').onchange = () => {
  const file = el('file').files[0]
  stopMusic()
  if (!file) return
  objectUrl = URL.createObjectURL(file)
  const clip = audio = new Audio(objectUrl)
  const start = songs[index].start
  clip.onloadedmetadata = () => {
    if (clip !== audio) return
    const valid = clip.duration >= start + 30
    el('feedback').textContent = valid ? file.name : 'Запись короче отрывка. Выберите другую.'
    el('play').disabled = !valid
  }
  clip.onerror = () => {
    if (clip === audio) el('feedback').textContent = 'Не удалось прочитать запись. Попробуйте другой файл.'
  }
  const label = el('play').textContent
  function checkEnd() {
    if (clip !== audio || clip.paused) return
    clearTimeout(stopTimer)
    const remaining = start + 30 - clip.currentTime
    if (remaining <= 0) silenceClip()
    else stopTimer = setTimeout(checkEnd, Math.max(10, remaining * 1000))
  }
  clip.onplaying = () => {
    if (clip === audio) el('play').textContent = 'Остановить'
    checkEnd()
  }
  clip.onpause = () => {
    if (clip !== audio) return
    clearTimeout(stopTimer)
    el('play').textContent = label
  }
  clip.ontimeupdate = checkEnd
  el('play').onclick = () => {
    if (!clip.paused) { silenceClip(); return }
    playClip(clip, start, () => {
      if (clip === audio) el('feedback').textContent = 'Воспроизведение недоступно. Проверьте файл.'
    })
  }
}
