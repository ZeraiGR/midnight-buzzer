import { openChorus, closeChorus, restChorus } from './chorus.js'
import { generations, songs } from './rounds.js'
import { enterContest, leaveRound, silenceClip, playAnswer, showMeme, presenter, setVideoEditor, songNotice, controlMusic } from './media.js'
import { partyLine, secretExamples, secretRule } from './lines.js'
import { restMode, restClock } from './rest.js'
import { setupRemote } from './screen.js'

// Для другого домена замените адрес игры и задайте PARENT_ORIGIN на сервере.
const game = new URL('./', location.href)
const frame = document.querySelector('iframe[name=mandarin-contest]')
const menu = document.querySelector('main')
const results = document.querySelector('section')
const scores = results.querySelector('ol')
presenter.set(partyLine('menu'))

const rest = document.getElementById('rest')
function setRest(enabled) {
  if (enabled) {
    document.getElementById('player').close()
    presenter.stop()
    silenceClip()
  }
  rest.hidden = !enabled
  document.body.classList.toggle('resting', enabled)
  restMode(enabled)
  if (!elChorus.hidden) restChorus(enabled)
  if (enabled) {
    tick()
    rest.focus({preventScroll:true})
  }
}
rest.onclick = () => setRest(false)
window.addEventListener('keydown', e => {
  if (!rest.hidden && e.key === 'Escape') setRest(false)
})

function tick() {
  const now = new Date()
  const seconds = Math.ceil((new Date(now.getFullYear()+1, 0, 1) - now)/1000)
  const clock = [Math.floor(seconds/3600)%24, Math.floor(seconds/60)%60, seconds%60]
  if (!rest.hidden) restClock(now)
  document.querySelector('time').textContent = 'До Нового года ' + Math.floor(seconds/86400) +
    ' дн. ' + clock.map(n => String(n).padStart(2,'0')).join(':')
}
tick()
setInterval(tick, 1000)

const elChorus = document.getElementById('chorus')
menu.querySelector('[data-game="chorus"]').onclick = () => {
  enterContest('chorus')
  menu.hidden = true
  openChorus()
}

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
  generations: ['Битва поколений', 'Разделитесь на «Молодых» и «Вечно молодых». У каждой команды по 10 ходов. Смотрите на мем и объясняйте слово. Потом откройте ответ. Гуглить запрещено. Уверенно нести чушь разрешается.', 'Начать битву'],
  secret: ['Чей это секрет?', secretRule, 'Показать примеры'],
  songs: ['Угадай песню по описанию', 'Угадайте песню по описанию ведущего. Когда все назовут свои версии, нажмите «Показать ответ». У вас будет 30 секунд, чтобы спеть вместе!', 'Поехали!']
}
const examples = el('secret-examples')
for (const text of secretExamples) {
  const item = document.createElement('li')
  item.textContent = text
  examples.append(item)
}
let mode, index
setupRemote(el('pair-start'), {
  controlMusic,
  setRest,
  setVideoEditor,
  notice: () => mode === 'songs' ? el('feedback').textContent || songNotice(index) : '',
  available: () => !stage.hidden && index >= 0,
  run: () => { index--; showRound() }
})

function stopMusic() {
  leaveRound()
  el('feedback').textContent = ''
}

function back() {
  if (!elChorus.hidden) closeChorus()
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
  const count = mode === 'songs' ? songs.length : mode === 'generations' ? generations.length : 2
  if (index >= count) return back()
  presenter.set(partyLine(mode, index))
  el('solution').hidden = true
  el('reveal').hidden = index < 0 || mode === 'secret'
  el('reveal').textContent = 'Показать ответ'
  el('next').textContent = index < 0 ? start : index + 1 === count ? 'К конкурсам' : 'Дальше'
  el('tag').textContent = index < 0 ? 'Как играть' : (index+1) + ' из ' + count
  el('title').textContent = title
  el('text').textContent = intro
  examples.hidden = mode !== 'secret' || index !== 0
  if (!examples.hidden) {
    el('tag').textContent = ''
    el('title').textContent = 'Примеры записок'
    el('text').textContent = ''
    el('next').textContent = 'Начать расследование'
    return
  }
  if (index < 0) return
  if (mode === 'secret') {
    el('tag').textContent = 'Передайте шляпу ведущему'
    el('text').textContent = 'Вытяните записку и прочитайте её вслух. После догадок автор признаётся и рассказывает подробности. Повторяйте, пока шляпа не опустеет.'
  } else if (mode === 'generations') {
    const [word, , answer] = generations[index]
    el('tag').textContent += index % 2 ? ' · Молодые' : ' · Вечно молодые'
    el('title').textContent = word
    el('text').textContent = ''
    el('solution').textContent = answer
    showMeme(index)
  } else {
    const song = songs[index]
    el('title').textContent = song.tag
    el('text').textContent = song.text
    el('solution').textContent = song.solution
  }
}

function startRound(game, first = -1) {
  menu.hidden = true
  stage.hidden = false
  mode = game
  enterContest(mode)
  index = first
  showRound()
}
for (const button of menu.querySelectorAll('[data-game]')) {
  if (rules[button.dataset.game]) button.onclick = () => startRound(button.dataset.game)
}
el('back').onclick = () => {
  if (frame.hidden) return back()
  frame.contentWindow.postMessage({type:'mandarin.requestMenu', version:1}, game.origin)
}
el('next').onclick = () => {
  index++
  showRound()
}
el('reveal').onclick = () => {
  presenter.set(partyLine(mode, index, true))
  el('solution').hidden = false
  el('reveal').hidden = true
  if (mode === 'songs') playAnswer(index)
}

const requestedWord = /^#word=(\d{1,2})$/.exec(location.hash)
if (requestedWord) {
  const first = Number(requestedWord[1]) - 1
  if (first >= 0 && first < generations.length && (first % 2 === 0 || generations[first][1].startsWith('./memes/'))) {
    startRound('generations', first)
  }
}
