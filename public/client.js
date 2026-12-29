const sessionKey = 'mandarin:' + location.pathname
const invited = new URLSearchParams(location.search).get('room')

function announce(state, event) {
  if (parent === window || state.role !== 'host') return
  const scores = state.players.map(({ name, score }) => ({ name, score }))
  parent.postMessage({ type:'mandarin.' + event, version:1, code:state.code, scores },
    state.parent || location.origin)
}

function narrator() {
  let enabled = false
  let line = ''
  function speak(text) {
    speechSynthesis.cancel()
    if (!text) return
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'ru-RU'
    speechSynthesis.speak(utterance)
  }
  document.addEventListener('click', event => {
    const button = event.target.closest('#voice')
    if (!button || !window.speechSynthesis) return
    enabled = !enabled
    button.setAttribute('aria-pressed', String(enabled))
    speak(enabled ? line || 'Мандарин на связи!' : '')
  })
  return state => {
    if (state.role !== 'host' || !window.speechSynthesis) return
    const text = state.phase === 'result' ? state.current.answer + '. ' + state.reaction
      : state.phase === 'question' ? state.reaction || state.current.question
      : state.phase === 'final' ? 'Игра окончена! Аплодисменты!' : ''
    if (enabled && text !== line) speak(text)
    line = text
  }
}

export function connect(onState, onError, onStatus) {
  const narrate = narrator()
  let session = JSON.parse(sessionStorage.getItem(sessionKey) || 'null')
  if (invited && (session?.code !== invited || session?.role === 'host')) session = null
  let socket, timer, last, pendingEntry, ready = false, delay = 400
  const url = new URL('ws', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  function open() {
    clearTimeout(timer)
    const ws = socket = new WebSocket(url)
    ws.onopen = () => {
      if (session) ws.send(JSON.stringify({type:'resume', code:session.code, token:session.token}))
      else {
        onStatus(ready = true)
        if (pendingEntry) ws.send(JSON.stringify(pendingEntry))
        pendingEntry = null
      }
    }
    ws.onmessage = event => {
      const { token, ...state } = JSON.parse(event.data)
      if (state.type === 'expired' && session) {
        sessionStorage.removeItem(sessionKey)
        location.replace(location.pathname)
        return
      }
      if (state.type !== 'state') return onError(state.message)
      session = { code:state.code, role:state.role, token }
      sessionStorage.setItem(sessionKey, JSON.stringify(session))
      delay = 400
      onStatus(ready = true)
      onState(state)
      narrate(state)
      if (state.phase !== last?.phase) {
        if (state.phase === 'final') announce(state, 'finished')
        if (state.phase === 'board' && last?.phase === 'lobby') announce(state, 'started')
      }
      last = state
    }
    ws.onclose = () => {
      onStatus(ready = false)
      timer = setTimeout(open, delay)
      delay = Math.min(delay * 2, 6000)
    }
  }
  window.addEventListener('online', () => { if (socket.readyState === WebSocket.CLOSED) open() })
  open()
  return {
    send(msg) {
      if (!session && !ready && ['create', 'join'].includes(msg.type)) {
        pendingEntry = msg
        onStatus(false)
        return
      }
      if (!ready || socket.readyState !== WebSocket.OPEN) return onError('Восстанавливаем связь. Попробуйте ещё раз.')
      socket.send(JSON.stringify({...msg, revision:last?.revision}))
    },
    leave() {
      if (last) announce(last, 'left')
      sessionStorage.removeItem(sessionKey)
      location.replace(location.pathname)
    }
  }
}
