import { connect } from './client.js'

const form = document.querySelector('form')
const button = form.querySelector('button')
const message = document.getElementById('message')
const title = document.querySelector('h1')
const code = location.hash.slice(1)
let done = false

function error(text) {
  message.textContent = text
  button.disabled = false
}

function render(state) {
  if (state.sent || state.phase !== 'collect') {
    done = true
    form.reset()
    form.hidden = true
    if (state.phase === 'final') {
      title.textContent = 'Игра завершена'
      message.textContent = 'Спасибо за участие!'
      client.close()
    } else {
      title.textContent = state.sent ? 'Записка отправлена!' : 'Сбор завершён'
      message.textContent = 'Смотрите на общий экран. Главное, не выдать себя улыбкой!'
    }
    return
  }
  form.hidden = false
  error('Напишите один забавный факт о себе. Имя увидят только после обсуждения.')
}

const client = connect(render,error,online => {
  if (!online && !done) {
    button.disabled = true
    message.textContent = 'Подключаемся…'
  }
},'secret')
client.send({type:'join',code})

form.onsubmit = event => {
  event.preventDefault()
  const {name,text} = Object.fromEntries(new FormData(form))
  if (!name.trim() || !text.trim()) return error('Заполните имя и секрет.')
  button.disabled = true
  client.send({type:'submit',name,text})
}
