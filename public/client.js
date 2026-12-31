function announce(state, event) {
  if (parent === window || state.role !== 'host') return
  const scores = state.players.map(({ name, score }) => ({ name, score }))
  parent.postMessage({ type:'mandarin.' + event, version:1, code:state.code, scores },
    state.parent || location.origin)
}

export function connect(onState, onError, onStatus, mode) {
  const secret = mode === 'secret'
  const sessionKey = 'mandarin:' + location.pathname + (secret ? ':secret' : '')
  const invited = secret ? (location.pathname.endsWith('/secret.html') && location.hash.slice(1))
    : new URLSearchParams(location.search).get('room')
  let session = JSON.parse(sessionStorage.getItem(sessionKey) || 'null')
  if (invited && (session?.code !== invited || session?.role === 'host')) session = null
  let socket, timer, last, pendingEntry, ready = false, delay = 400
  const url = new URL('ws', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  function open() {
    clearTimeout(timer)
    const ws = socket = new WebSocket(url)
    ws.onopen = () => {
      if (session) ws.send(JSON.stringify({type:'resume', mode, code:session.code, token:session.token}))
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
        if (secret) {
          session = null
          return onError(state.message)
        }
        location.replace(location.pathname)
        return
      }
      if (state.type !== 'state') return onError(state.message)
      session = { code:state.code, role:state.role, token }
      if (secret && state.phase === 'final') sessionStorage.removeItem(sessionKey)
      else sessionStorage.setItem(sessionKey, JSON.stringify(session))
      delay = 400
      onStatus(ready = true)
      onState(state)
      if (!secret && state.phase !== last?.phase) {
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
  function online() { if (socket.readyState === WebSocket.CLOSED) open() }
  window.addEventListener('online', online)
  open()
  return {
    close() {
      window.removeEventListener('online', online)
      clearTimeout(timer)
      socket.onclose = socket.onmessage = socket.onopen = null
      socket.close()
      sessionStorage.removeItem(sessionKey)
    },
    send(msg) {
      if (session && (msg.type === 'create' || (secret && msg.type === 'join'))) return
      if (secret) msg = {...msg,mode}
      if (!session && !ready && ['create', 'join'].includes(msg.type)) {
        pendingEntry = msg
        onStatus(false)
        return
      }
      if (!ready || socket.readyState !== WebSocket.OPEN) return onError('Восстанавливаем связь. Попробуйте ещё раз.')
      socket.send(JSON.stringify({...msg, revision:last?.revision}))
    },
    leave() {
      sessionStorage.removeItem(sessionKey)
      if (last?.role === 'player' && parent !== window) {
        parent.postMessage({type:'mandarin.left', version:1}, last.parent || location.origin)
      } else if (last) announce(last, 'left')
      // The menu unloads its frame after verifying the source of mandarin.left.
      if (parent !== window && window.name === 'mandarin-contest') return
      location.replace(location.pathname)
    }
  }
}
