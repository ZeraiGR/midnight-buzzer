// Invitations live only in the URL fragment. Keep the two reconnect keys in separate tabs.
export function remoteLink(role, receive) {
  const storage = 'mandarin:remote:' + role
  let key = sessionStorage.getItem(storage)
  let socket, retry, delay = 500
  const url = new URL('ws', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'

  function send(type, data) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({type:'remote.' + type, ...data}))
  }

  function end() {
    clearTimeout(retry)
    send('end')
    socket?.close()
    socket = null
    key = null
    sessionStorage.removeItem(storage)
    receive({type:'ended'})
  }

  function connect(invite) {
    clearTimeout(retry)
    if (invite) {
      key = null
      sessionStorage.removeItem(storage)
    }
    if (socket) socket.close()
    const ws = socket = new WebSocket(url)
    ws.onopen = () => {
      if (ws !== socket) return
      if (key) send('resume', {key})
      else if (invite) send('scan', {key:invite})
      else send('open')
    }
    ws.onmessage = event => {
      if (ws !== socket) return
      const msg = JSON.parse(event.data)
      if (msg.type === 'ended') return end()
      if (msg.type === 'ready') {
        key = msg.key
        sessionStorage.setItem(storage, key)
        delay = 500
      }
      receive(msg)
    }
    ws.onclose = event => {
      if (ws !== socket) return
      if (!key || event.code === 1008) return end()
      receive({type:'offline'})
      retry = setTimeout(() => connect(), delay)
      delay = Math.min(5000, delay * 2)
    }
  }
  window.addEventListener('pageshow', event => { if (event.persisted && key && socket?.readyState === WebSocket.CLOSED) connect() })
  return {connect, send, end, saved:!!key}
}
