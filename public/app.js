import { connect } from './client.js'
import { chorusIntro, chorusRules, quizLine } from './lines.js'
import { createSpeaker } from './speaker.js'
import { setupRemote } from './screen.js'

const $ = selector => document.querySelector(selector)
if (window === window.top) $('.portrait-frame').hidden = false
else if (window.name === 'mandarin-contest') $('.brand').hidden = true
const main = $('main')
const room = new URLSearchParams(location.search).get('room')
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const mascot = '<img class="mascot" src="./mandarin.svg" alt="">'
let state
let errorTimeout
const embedded = window !== parent && window.name === 'mandarin-contest'
const speaker = embedded ? null : createSpeaker($('#voice'))
if (window === window.top && !room) {
  $('#pair-start').hidden = false
  $('#pair-start').addEventListener('click', () => $('#rules').close())
  setupRemote($('#pair-start'))
}
let currentLine

function present(line) {
  if (embedded) parent.postMessage({type:'mandarin.slide', version:1, line}, state?.parent || location.origin)
  else speaker.set(line)
}

function slide(line) {
  currentLine = line
  if (!$('#rules').open) present(line)
}

$('#read-rules').onclick = () => $('#voice').click()
$('#rules').onclose = () => present(currentLine)

const chorusInvite = new URLSearchParams(location.search).get('mode') === 'chorus'
const quizRules = $('#rules ol')
const singingRules = document.createElement('ol')
singingRules.hidden = true
for (const rule of chorusRules) {
  const item = document.createElement('li')
  item.textContent = rule
  singingRules.append(item)
}
quizRules.after(singingRules)
function isChorus() {
  return state ? state.mode === 'chorus' : chorusInvite && !!$('form')
}

function home(join) {
  const chorus = join && chorusInvite
  slide(chorus ? chorusIntro : quizLine(null, join))
  main.className = 'home'
  main.innerHTML = `
    <div class="hero">
      <section>
        <div class="eyebrow">${chorus ? 'Продолжите песню' : 'Новогодняя викторина'}</div>
        <h1>${chorus ? 'А дальше хором' : 'Мандарин'}<span>!</span></h1>
        ${join ? `
          <form>
            <label>Код игры<input required name="code" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" placeholder="5 цифр" value="${/^\d{5}$/.test(room) ? room : ''}"></label>
            <label>Ваше имя<input required name="name" maxlength="20" placeholder="Или название команды" autocomplete="nickname"></label>
            <button type="submit" class="primary">Войти в игру</button>
            <button type="button" class="text" data-action="home">Назад</button>
          </form>` : `
          <p>Шесть раундов за одним экраном. <br>Кто быстрее нажмёт на кнопку?</p>
          <div class="actions">
            <button class="primary play" data-action="create">Создать игру</button>
            <button data-action="join">Войти по коду</button>
          </div>`}
      </section>
      ${mascot}
    </div>`
  if (join && !room) $('input').focus()
}

function ranking(players, me) {
  return `<ol class="ranking">${players.map(p =>
    `<li class="${p.id === me ? 'me' : ''}">${esc(p.name)} <b>${p.score}</b></li>`
  ).join('')}</ol>`
}

function lobby({players, code, qr}, host) {
  if (!host) return `
    ${mascot}<h1>Вы в игре!</h1>
    <p>Ждём старта. Когда появится вопрос, нажмите кнопку и отвечайте вслух.</p>`
  return `
    <div class="lobby">
      <section>
        <div class="eyebrow">Подключайтесь</div>
        <h1>Все в сборе?</h1>
        <p>Сканируйте QR-код камерой телефона или введите код игры.</p>
        <h2>Игроки · ${players.length} из 12</h2>
        <ul>${players.map(p => `<li>${esc(p.name)}</li>`).join('') || '<li>Ждём первого игрока…</li>'}</ul>
        <button class="primary play" data-action="start" ${players.length ? '' : 'disabled'}>Начать игру</button>
      </section>
      <aside><img src="${esc(qr)}" alt="QR-код для входа в игру"><b>${esc(code)}</b></aside>
    </div>`
}

function progress({ round, totalRounds, played, totalQuestions, phase }) {
  const label = phase === 'question' || phase === 'answering' ? 'Вопрос' : 'Сыграно'
  return `<div class="progress">
    <strong>Раунд ${round} из ${totalRounds}</strong>
    <progress aria-label="Ход игры" value="${played}" max="${totalQuestions}"></progress>
    <span>${label} ${played} из ${totalQuestions}</span>
  </div>`
}

function board({board, totalQuestions, played}, host) {
  if (!host) return `${mascot}<h1>Приготовьтесь!</h1><p>Ведущий выбирает вопрос</p>`
  return `
    <h1>Выберите вопрос</h1>
    <div class="board">${[...new Set(board.map(c => c.category))].map(category => `
      <strong>${esc(category)}</strong>
      ${board.filter(c => c.category === category).map(c => `
        <button data-action="pick" data-id="${esc(c.id)}" ${c.used ? 'disabled' : ''} aria-label="${esc(category)}, ${c.points}">${c.used ? '✓' : c.points}</button>
      `).join('')}
    `).join('')}</div>
    <div class="board-actions">
      <span>До финала ≈ ${Math.ceil((totalQuestions - played) * 37.5 / 60)} мин</span>
      <button class="text" data-action="finish">Завершить игру</button>
    </div>`
}

function question({current, players, phase, blocked, buzzer, me, reaction, board, round, totalRounds}, host) {
  const name = esc(players.find(p => p.id === buzzer)?.name)
  const price = current.points
  let controls
  if (phase === 'result') {
    const next = board.some(c => !c.used) ? 'К табло'
      : round < totalRounds ? `К раунду ${round + 1}` : 'К итогам'
    controls = `
      <h1>${esc(current.answer)}</h1>
      <h2>${buzzer ? `${name} · +${price}` : 'Никто не угадал'}</h2>
      <p>${esc(reaction)}</p>
      ${host ? `<button class="primary" data-action="next">${next}</button>` : ''}`
  } else if (phase === 'answering') {
    controls = `
      <h2>${me === buzzer ? 'Отвечайте вслух!' : `Отвечает ${name}`}</h2>
      ${host ? `
        <div class="actions">
          <button data-action="miss">Мимо −${price}</button>
          <button class="primary" data-action="hit">Верно +${price}</button>
        </div>
        <details><summary>Подсмотреть ответ на общем экране</summary>${esc(current.answer)}</details>` : ''}`
  } else {
    controls = `
      ${reaction ? `<p>${esc(reaction)}</p>` : ''}
      ${host ? '<h2>Кто знает? Жмите!</h2>' : blocked.includes(me)
        ? `<h2>−${price} очков. Ждём других.</h2>`
        : '<button class="buzz" data-action="buzz">ЖМИ!</button>'}`
  }
  return `
    <div class="eyebrow">${esc(current.category)} · ${price}</div>
    ${phase === 'result' ? '' : `<h1>${esc(current.question)}</h1>`}
    ${controls}
    ${host && phase !== 'result' ? '<button class="text" data-action="reveal">Открыть ответ</button>' : ''}`
}

function final(players, host) {
  const winners = players.filter(p => p.score === players[0].score)
  return `
    ${mascot}
    <div class="eyebrow">${winners.length > 1 ? 'Делят победу' : 'Победитель'}</div>
    <h1>${winners.map(p => esc(p.name)).join(', ')}</h1>
    ${host ? '<button class="primary" data-action="restart">Играть ещё</button>' : ''}`
}

let buzzTimer
function renderChorus({phase, players, me, buzzer, round, total, score, remaining, choices, vote, correct, won}) {
  clearTimeout(buzzTimer)
  slide(chorusIntro)
  const singer = players.find(p => p.id === buzzer)
  const self = buzzer === me
  const canAnswer = phase === 'question' && remaining > 0 && !self && vote === undefined
  let title, text
  if (phase === 'lobby') {
    title = 'Вы в хоре!'
    text = 'Когда в видео появятся варианты, выберите один или нажмите «Я знаю!», чтобы спеть.'
  } else if (phase === 'listening') {
    title = 'Слушайте песню…'
    text = 'Скоро здесь появятся четыре варианта.'
  } else if (phase === 'question') {
    title = self ? 'Вы поёте!' : vote !== undefined ? 'Ответ принят!' : 'Что дальше?'
    text = self ? 'После отсчёта спойте продолжение вслух.' : vote !== undefined ? 'Ждём остальных.' : 'Выберите один вариант.'
  } else if (phase === 'answering') {
    title = self ? 'Ваша очередь!' : 'Поёт ' + singer.name
    text = self ? 'Спойте продолжение вслух.' : 'Слушаем! Пока не подсказывайте.'
  } else if (phase === 'result') {
    title = won ? 'Семье +1!' : 'А дальше хором!'
    text = 'Правильный ответ · ' + choices[correct]
  } else {
    title = 'Семейный счёт'
    text = score + ' из ' + total
  }
  main.className = 'player'
  main.innerHTML = `
    <section class="stage" data-phase="${phase}">
      ${phase === 'lobby' || phase === 'final' ? '' : '<div class="eyebrow">Песня ' + round + ' из ' + total + ' · Счёт ' + score + '</div>'}
      <h1>${esc(title)}</h1>
      <p>${esc(text)}</p>
      ${choices && phase !== 'answering' ? '<div class="song-choices">' + choices.map((choice,i) =>
        `<button data-action="vote" data-choice="${i}" ${canAnswer ? '' : 'disabled'}
          class="${i === correct ? 'correct' : i === vote ? 'chosen' : ''}">
          <b>${'ABCD'[i]}</b>${esc(choice)}</button>`).join('') + '</div>' : ''}
      ${canAnswer && !singer ? '<button data-action="buzz" class="sing">Я знаю! Спою вслух</button>' : ''}
    </section>`
  if (canAnswer) buzzTimer = setTimeout(() => {
    for (const button of main.querySelectorAll('button')) button.disabled = true
  },remaining)
}

function render(next) {
  // A different guest's vote must not replace the button under this guest's finger.
  if (next.mode === 'chorus' && next.phase === 'question' && state?.phase === 'question' &&
      next.revision === state.revision && next.vote === state.vote && next.buzzer === state.buzzer) return
  state = next
  const host = state.role === 'host'
  const {phase, me} = state
  const players = [...state.players].sort((a, b) => b.score - a.score)
  $('.brand').hidden = false
  $('.brand').removeAttribute('href')
  $('#brand').textContent = host ? `Код ${state.code}` : players.find(p => p.id === me)?.name
  $('#exit').hidden = false
  $('#error').hidden = true
  if (state.mode === 'chorus') return renderChorus(state)
  $('#series').hidden = state.totalRounds === 1
  slide(quizLine(state))
  if (phase !== 'board') $('#confirm').close()
  main.className = host ? 'host' : 'player'
  main.innerHTML = `
    <section class="stage" data-phase="${phase}">
      ${phase === 'lobby' ? '' : progress(state)}
      ${phase === 'lobby' ? lobby(state, host) :
        phase === 'board' ? board(state, host) :
        phase === 'final' ? final(players, host) : question(state, host)}
    </section>
    ${phase === 'lobby' ? '' : ranking(players, me)}`
}

function error(text) {
  clearTimeout(errorTimeout)
  $('#error').textContent = text
  $('#error').hidden = false
  errorTimeout = setTimeout(() => { $('#error').hidden = true }, 5000)
}

function confirm(action) {
  const end = action === 'finish'
  $('#confirm h2').textContent = end ? 'Подвести итоги?' : 'Выйти из игры?'
  $('#confirm p').textContent = end ? 'Оставшиеся вопросы сгорят.' : state.role === 'host'
    ? 'Вы потеряете управление этой игрой.' : isChorus() ? 'Семейный счёт сохранится.' : 'Вы потеряете доступ к своему счёту.'
  const ok = $('#confirm .primary')
  ok.textContent = end ? 'К итогам' : 'Выйти'
  ok.dataset.action = 'confirm-' + action
  $('#confirm').showModal()
}

home(Boolean(room))
const client = connect(render, error, online => { $('#status').hidden = online })
window.addEventListener('message', ({source, origin, data}) => {
  if (window === parent || source !== parent || data?.type !== 'mandarin.requestMenu' || data.version !== 1) return
  if (!state) {
    parent.postMessage({type:'mandarin.left', version:1}, origin)
    return
  }
  if (origin !== (state.parent || location.origin)) return
  $('#rules').close()
  confirm('leave')
})
document.addEventListener('submit', event => {
  event.preventDefault()
  const form = new FormData(event.target)
  client.send({ type: 'join', code: form.get('code'), name: form.get('name').trim() })
})
document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]')
  if (!button) return
  const action = button.dataset.action
  switch (action) {
    case 'join': return home(true)
    case 'home': return home(false)
    case 'rules':
      quizRules.hidden = isChorus()
      singingRules.hidden = !quizRules.hidden
      present(isChorus() ? chorusIntro : quizLine({phase:'rules'}))
      return $('#rules').showModal()
    case 'close': return button.closest('dialog').close()
    case 'leave':
    case 'finish': return confirm(action)
    case 'confirm-leave': return client.leave()
    case 'confirm-finish': return client.send({ type: 'finish' })
    case 'vote': return client.send({type:'vote',choice:Number(button.dataset.choice)})
    case 'pick': return client.send({ type: 'pick', id: button.dataset.id })
    case 'hit':
    case 'miss': return client.send({ type: 'judge', correct: action === 'hit' })
    default: client.send({ type: action })
  }
})
