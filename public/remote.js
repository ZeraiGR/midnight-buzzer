import { remoteLink } from './remote-link.js'

const el = id => document.getElementById(id)
const form = document.querySelector('form')
let revision, previousActions
const invite = location.hash.slice(1)
history.replaceState(null, '', location.pathname)

function render(view) {
  revision = view.revision
  el('intro').hidden = true
  document.querySelector('main').hidden = false
  for (const id of ['title','subtitle','body']) el(id).textContent = view[id] || ''
  el('answer').textContent = view.answer ? 'Только вам · ' + view.answer : ''
  const resting = view.actions.some(item => item.id === 'wake')
  document.querySelector('footer').hidden = resting
  el('editor').hidden = resting
  el('speak').hidden = !!view.noVoice
  el('speak').textContent = view.speaking ? '■ Остановить' : '▶ Ведущий'
  el('speak').setAttribute('aria-pressed',String(view.speaking))
  el('home').hidden = !view.actions.some(item => item.id === 'menu')
  const actions = JSON.stringify(view.actions)
  if (previousActions !== actions) {
    previousActions = actions
    el('actions').replaceChildren(...view.actions.filter(item => item.id !== 'menu').map(item => {
      const button = document.createElement('button')
      button.dataset.id = item.id
      button.textContent = item.label
      button.className = item.kind
      return button
    }))
    window.scrollTo(0,0)
  }
  el('sound').hidden = !view.audio
  el('editor').textContent = view.editor ? 'Вернуть режим зрителя' : 'Режим редактора'
  el('editor').setAttribute('aria-pressed',String(!!view.editor))
  if (view.audio) {
    el('track').textContent = view.audio.track || (view.actions.some(item => item.id === 'yandex-connect')
      ? 'Подключите Яндекс Музыку кнопкой вверху.' : 'Добавьте плейлист на общем экране.')
    el('transport').hidden = !view.audio.track
    document.querySelector('[data-id="toggle-music"]').textContent = view.audio.paused ? 'Играть' : 'Пауза'
    for (const id of ['background','effects']) {
      if (!el(id).matches(':active')) el(id).value = view.audio[id]
    }
  }
}

const channel = remoteLink('phone', msg => {
  if (msg.type === 'state') {
    el('status').className = 'online'
    el('status').textContent = '● На связи'
    render(msg.view)
    return
  }
  document.querySelector('main').hidden = true
  el('intro').hidden = false
  el('status').className = ''
  form.hidden = msg.type !== 'ended'
  if (msg.type === 'ended') {
    el('status').textContent = 'Нет связи'
    el('help').textContent = 'Для подключения откройте «Пульт» на общем экране и отсканируйте новый QR.'
  } else {
    el('status').textContent = 'Подключение…'
    el('help').textContent = 'Ждём общий экран. Команды во время перерыва не отправляются.'
  }
})

function press(id, value) {
  channel.send('press', {id, value, revision})
}
document.addEventListener('click', event => {
  const button = event.target.closest('button[data-id]')
  if (button) press(button.dataset.id)
})
for (const id of ['background','effects']) el(id).onchange = () => press(id, Number(el(id).value))
el('leave').onclick = () => { if (confirm('Отключить пульт от экрана?')) channel.end() }
form.onsubmit = event => {
  event.preventDefault()
  form.hidden = true
  channel.connect(el('code').value)
  form.reset()
}
if (invite || channel.saved) {
  form.hidden = true
  channel.connect(invite)
}
else {
  form.hidden = false
  el('status').textContent = 'Не подключён'
}
