import { randomInt, randomUUID } from 'node:crypto'
import QRCode from 'qrcode'

function send(ws, data) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(data))
}

// The first scan consumes both invitation formats. Reconnect keys are role-specific.
export function remoteControl() {
  const keys = new Map()
  const pairs = new Set()

  function end(pair) {
    clearTimeout(pair.timer)
    pairs.delete(pair)
    for (const key of [pair.invite, pair.pin, pair.screenKey, pair.phoneKey]) {
      if (keys.get(key) === pair) keys.delete(key)
    }
    for (const ws of [pair.screen, pair.phone]) {
      send(ws, {type:'ended'})
      ws?.close()
    }
  }

  function attach(pair, side, ws) {
    pair[side]?.close(1008)
    pair[side] = ws
    ws.remote = pair
    const peer = side === 'screen' ? 'phone' : 'screen'
    ws.on('close', () => {
      if (pair[side] !== ws || !pairs.has(pair)) return
      pair[side] = null
      if (!pair.screenKey) return end(pair)
      send(pair[peer], {type:'offline'})
    })
  }

  function ready(pair) {
    for (const side of ['screen','phone']) {
      send(pair[side], {type:'ready', key:pair[side+'Key'], online:!!(pair.screen && pair.phone)})
    }
  }

  function handle(ws, msg, origin) {
    const pair = ws.remote
    if (!pair) {
      if (msg.type === 'remote.open' && pairs.size < 64) {
        const p = {origin, invite:randomUUID()}
        do { p.pin = String(randomInt(10000000,100000000)) } while (keys.has(p.pin))
        pairs.add(p)
        keys.set(p.invite, p)
        keys.set(p.pin, p)
        attach(p, 'screen', ws)
        p.timer = setTimeout(() => end(p), 120000).unref()
        const url = new URL('remote.html', origin)
        url.hash = p.invite
        QRCode.toDataURL(url.href, {margin:3,width:420}).then(qr => {
          if (keys.has(p.invite)) send(ws, {type:'invite', url:url.href, qr, code:p.pin})
        }).catch(() => end(p))
        return
      }
      const p = keys.get(msg.key)
      if (!p || p.origin !== origin) return ws.close(1008)
      if (msg.type === 'remote.scan' && [p.invite,p.pin].includes(msg.key) && !p.screenKey && p.screen?.readyState === 1) {
        keys.delete(p.invite)
        keys.delete(p.pin)
        attach(p, 'phone', ws)
        clearTimeout(p.timer)
        p.timer = setTimeout(() => end(p), 12*3600000).unref()
        for (const side of ['screen','phone']) {
          const key = p[side+'Key'] = randomUUID()
          keys.set(key, p)
        }
        return ready(p)
      }
      if (msg.type === 'remote.resume' && p.screenKey) {
        attach(p, msg.key === p.screenKey ? 'screen' : 'phone', ws)
        return ready(p)
      }
      return ws.close(1008)
    }
    const screen = pair.screen === ws
    if (!screen && pair.phone !== ws) return ws.close(1008)
    if (msg.type === 'remote.end') return end(pair)
    if (!pair.screenKey) return
    if (screen && msg.type === 'remote.state') send(pair.phone, {type:'state', view:msg.view})
    if (!screen && msg.type === 'remote.press' && typeof msg.id === 'string') {
      send(pair.screen, {type:'press', id:msg.id, revision:msg.revision, value:msg.value})
    }
  }
  return handle
}
