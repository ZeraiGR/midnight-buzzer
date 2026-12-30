import { generations, songs } from './rounds.js'
import { enterContest, leaveRound, playAnswer, prepareMeme, showMeme, presenter, setVideoEditor, songNotice } from './media.js'
import { partyLine } from './lines.js'
import { setupRemote } from './screen.js'

// Для другого домена замените адрес игры и задайте PARENT_ORIGIN на сервере.
const game = new URL('./', location.href)
const frame = document.querySelector('iframe')
const menu = document.querySelector('main')
const results = document.querySelector('section')
const scores = results.querySelector('ol')
presenter.set(partyLine('menu'))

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
  presenter.set(null)
  menu.hidden = true
  frame.hidden = false
  frame.src = game.href
}
window.addEventListener('message', ({origin, source, data}) => {
  if (origin !== game.origin || source !== frame.contentWindow || data?.version !== 1) return
  if (data.type === 'mandarin.slide' && !frame.hidden && typeof data.line?.text === 'string') {
    presenter.set(data.line)
  }
  if (data.type === 'mandarin.finished') {
    results.hidden = false
    scores.replaceChildren(...data.scores.sort((a,b) => b.score-a.score).map(player => {
      const row = document.createElement('li')
      row.textContent = player.name + ' · ' + player.score
      return row
    }))
  }
  if (data.type === 'mandarin.left') {
    frame.hidden = true
    frame.removeAttribute('src')
    back()
  }
})

const el = id => document.getElementById(id)
const stage = document.querySelector('article')
const rules = {
  generations: ['Битва поколений', `Разделитесь на «Молодых» и «Вечно молодых». По очереди объясняйте слова другого поколения. У каждой команды по ${generations.length / 2} ходов. Гуглить запрещено. Уверенно нести чушь разрешается.`, 'Начать битву'],
  secret: ['Чей это секрет?', 'Запишите по одному забавному факту о себе без имени и сложите записки в шляпу. Например, «Я тайно репетирую интервью в душе».', 'Начать расследование'],
  songs: ['Угадай песню по описанию', 'Ведущий читает описание. Угадайте название, откройте ответ и спойте вместе! Если записи добавлены в «Музыке», после ответа заиграет отрывок.', 'Поехали!']
}
let mode, index
let preloadTimer
setupRemote(el('pair-start'), {
  setVideoEditor,
  notice: () => mode === 'songs' ? el('feedback').textContent || songNotice(index) : '',
  available: () => !stage.hidden && index >= 0,
  run: () => { index--; showRound() }
})

function stopMusic() {
  leaveRound()
  clearTimeout(preloadTimer)
  el('feedback').textContent = ''
}

function back() {
  stopMusic()
  presenter.set(partyLine(results.hidden ? 'menu' : 'scores'))
  document.body.dataset.scene = 'menu'
  stage.hidden = true
  menu.hidden = false
  window.scrollTo(0, 0)
}

function showRound() {
  stopMusic()
  const [title, intro, start] = rules[mode]
  const count = mode === 'songs' ? songs.length : mode === 'generations' ? generations.length : 1
  if (index >= count) return back()
  presenter.set(partyLine(mode, index))
  el('solution').hidden = true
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
el('back').onclick = () => {
  if (frame.hidden) return back()
  frame.contentWindow.postMessage({type:'mandarin.requestMenu', version:1}, game.origin)
}
el('next').onclick = () => { index++; showRound() }
el('reveal').onclick = () => {
  presenter.set(partyLine(mode, index, true))
  el('solution').hidden = false
  el('reveal').hidden = true
  if (mode === 'songs') playAnswer(index)
  if (mode === 'generations') {
    clearTimeout(preloadTimer)
    showMeme(index)
  }
}
