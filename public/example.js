import { connect } from './client.js'
import { chorusAnswer, openChorus, closeChorus, restChorus } from './chorus.js'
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
  const days = Math.floor(seconds/86400)
  document.querySelector('time').textContent = 'До Нового года ' + (days ? days + ' дн. ' : '') +
    clock.map(n => String(n).padStart(2,'0')).join(':')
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
let mode, index, secretClient, secretState
const invite = el('secret-invite')
const link = invite.querySelector('a')

const startSecrets = el('secret-start')
startSecrets.onclick = () => secretClient.send({type:'start'})

function openSecrets() {
  secretState = null
  link.hidden = true
  el('secret-count').textContent = 'Подключаемся…'
  const error = message => { el('feedback').textContent = message }
  secretClient = connect(state => {
    if (state.phase === 'final') return back()
    secretState = state
    if (state.phase !== 'collect') index = 0
    el('feedback').textContent = ''
    showSecrets()
  },error, online => {
    if (!online) error('Подключаемся…')
  },'secret')
  secretClient.send({type:'create'})
}

function showSecrets() {
  const state = secretState
  const collect = !state || state.phase === 'collect'
  const revealed = state?.phase === 'revealed'
  const next = el('next'), reveal = el('reveal')
  examples.hidden = !collect || index < 0
  invite.hidden = !collect
  el('solution').hidden = !revealed
  el('solution').textContent = revealed ? state.author : ''
  startSecrets.hidden = !collect
  startSecrets.disabled = !collect || !state?.received || state.received !== state.total
  startSecrets.title = state?.received < state?.total
    ? 'Ждём остальные записки. Кто не участвует, может закрыть пустую форму.' : ''
  next.hidden = collect ? index >= 0 : !revealed
  reveal.hidden = collect || revealed
  reveal.textContent = 'Раскрыть'
  presenter.set(revealed ? null : partyLine('secret',collect ? index : 1))
  if (collect) {
    el('tag').textContent = 'Как играть'
    el('title').textContent = index < 0 ? rules.secret[0] : 'Примеры записок'
    el('text').textContent = index < 0 ? secretRule : ''
    next.textContent = rules.secret[2]
    if (state) {
      if (state.qr && link.hidden) {
        link.href = state.invite
        link.querySelector('img').src = state.qr
        link.hidden = false
      }
      el('secret-count').textContent = state.total
        ? 'Получено ' + state.received + ' из ' + state.total
        : 'Ждём участников…'
    }
  } else {
    el('tag').textContent = 'Секрет ' + state.number + ' из ' + state.total
    el('title').textContent = revealed ? 'Вот кто это был!' : 'Чей это секрет?'
    el('text').textContent = state.text
    next.textContent = state.number === state.total ? 'К конкурсам' : 'Следующий секрет'
  }
  invite.dispatchEvent(new Event('secret-state'))
}

function closeSecrets() {
  secretClient.send({type:'finish'})
  secretClient.close()
  secretClient = secretState = null
  invite.hidden = examples.hidden = true
  link.removeAttribute('href')
  link.querySelector('img').removeAttribute('src')
  startSecrets.hidden = startSecrets.disabled = true
  el('next').hidden = false
  el('solution').textContent = el('text').textContent = ''
}

setupRemote(el('pair-start'), {
  controlMusic,
  chorusAnswer,
  setRest,
  setVideoEditor,
  notice: () => mode === 'songs' ? el('feedback').textContent || songNotice(index) : '',
  available: () => !stage.hidden && index >= 0 && (mode !== 'secret' || !invite.hidden),
  run: () => { index--; showRound() }
})

function stopMusic() {
  leaveRound()
  el('feedback').textContent = ''
}

function back() {
  if (secretClient) closeSecrets()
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
  if (mode === 'secret') return showSecrets()
  const [title, intro, start] = rules[mode]
  const count = mode === 'songs' ? songs.length : generations.length
  if (index >= count) return back()
  presenter.set(partyLine(mode, index))
  el('solution').hidden = true
  el('reveal').hidden = index < 0
  el('reveal').textContent = 'Показать ответ'
  el('next').textContent = index < 0 ? start : index + 1 === count ? 'К конкурсам' : 'Дальше'
  el('tag').textContent = index < 0 ? 'Как играть' : (index+1) + ' из ' + count
  el('title').textContent = title
  el('text').textContent = intro
  if (index < 0) return
  if (mode === 'generations') {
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
  if (mode === 'secret') openSecrets()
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
  if (mode === 'secret' && index === 0 && secretState) {
    if (secretState.phase !== 'revealed') return
    if (secretState.number === secretState.total) return back()
    return secretClient.send({type:'next'})
  }
  index++
  showRound()
}
el('reveal').onclick = () => {
  if (mode === 'secret') return secretClient.send({type:'reveal'})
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
