import { randomInt, randomUUID } from 'node:crypto'
import QRCode from 'qrcode'

function field(value, limit, message) {
  const clean = typeof value === 'string' ? value.normalize().trim().replace(/\s+/gu,' ') : ''
  if (!clean || clean.length > limit || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(clean)) throw Error(message)
  return clean
}

function counts(room) {
  const guests = new Set(room.notes.keys())
  for (const peer of room.peers) if (peer.token !== room.host) guests.add(peer.token)
  return {received:room.notes.size, total:guests.size}
}

function send(ws, room) {
  if (ws.readyState !== 1) return
  const host = ws.token === room.host
  const state = {type:'state',mode:'secret',role:host ? 'host' : 'player',code:room.code,
    token:ws.token,phase:room.phase,revision:room.revision}
  if (!host) state.sent = room.notes.has(ws.token)
  else if (room.phase === 'collect') Object.assign(state,counts(room),{qr:room.qr,invite:room.invite})
  else if (room.phase !== 'final') {
    const note = room.order[room.index]
    Object.assign(state,{number:room.index+1,total:room.order.length,text:note.text})
    if (room.phase === 'revealed') state.author = note.name
  }
  ws.send(JSON.stringify(state))
}

function broadcast(room) {
  for (const peer of room.peers) send(peer,room)
}

function start(room) {
  const {received,total} = counts(room)
  if (room.phase !== 'collect' || !received || received !== total) throw Error('Ждём остальные записки.')
  room.order = [...room.notes.values()]
  for (let i = room.order.length - 1; i > 0; i--) {
    const j = randomInt(i+1)
    const tmp = room.order[i]
    room.order[i] = room.order[j]
    room.order[j] = tmp
  }
  room.index = 0
  room.phase = 'discussion'
}

// Keep names and notes out of the persistent quiz database.
export function secretRooms() {
  const rooms = new Map()
  function end(room) {
    rooms.delete(room.code)
    room.phase = 'final'
    broadcast(room)
    room.notes.clear()
    room.order = []
    room.peers.clear()
  }

  function handle(ws, msg, origin) {
    let room = rooms.get(ws.secret || msg.code)
    if (!ws.secret) {
      if (msg.type === 'create') {
        if (rooms.size >= 256) throw Error('Слишком много комнат. Попробуйте позже.')
        const code = randomUUID()
        const invite = new URL('/secret.html#' + code,origin).href
        room = {code, invite, host:randomUUID(), peers:new Set(), guests:new Set(), notes:new Map(),
          phase:'collect', revision:0, updated:Date.now()}
        rooms.set(code,room)
        ws.token = room.host
        QRCode.toDataURL(invite,{margin:3,width:420}).then(qr => {
          room.qr = qr
          send(ws,room)
        }).catch(() => end(room))
      } else if (!room) {
        return ws.send(JSON.stringify({type:'expired',message:'Сбор завершён. Попросите новый QR-код.'}))
      } else if (msg.type === 'join') {
        if (room.phase !== 'collect') throw Error('Сбор записок завершён.')
        if (room.guests.size >= 100) throw Error('Комната заполнена.')
        ws.token = randomUUID()
        room.guests.add(ws.token)
      } else if (msg.type === 'resume' && (msg.token === room.host || room.guests.has(msg.token))) {
        ws.token = msg.token
      } else throw Error('Откройте QR-код заново.')
      ws.secret = room.code
      room.peers.add(ws)
      ws.once('close', () => {
        room.peers.delete(ws)
        if (room.phase === 'collect') broadcast(room)
      })
      if (msg.type !== 'create') broadcast(room)
      return
    }

    if (!room) throw Error('Сбор завершён.')
    if (ws.token !== room.host) {
      if (msg.type !== 'submit' || room.phase !== 'collect') throw Error('Сейчас это действие недоступно.')
      if (room.notes.has(ws.token)) return send(ws,room)
      const name = field(msg.name,32,'Введите имя до 32 знаков.')
      const text = field(msg.text,280,'Введите секрет до 280 знаков.')
      room.notes.set(ws.token,{name,text})
    } else {
      if (msg.type === 'finish') return end(room)
      if (msg.revision !== room.revision) throw Error('Записка уже сменилась.')
      if (msg.type === 'start') start(room)
      else if (msg.type === 'reveal' && room.phase === 'discussion') room.phase = 'revealed'
      else if (msg.type === 'next' && room.phase === 'revealed' && room.index+1 < room.order.length) {
        room.index++
        room.phase = 'discussion'
      } else throw Error('Сейчас это действие недоступно.')
      room.revision++
    }
    room.updated = Date.now()
    broadcast(room)
  }

  function expire() {
    for (const room of rooms.values()) {
      if (Date.now() - room.updated > 3600000 && ![...room.peers].some(ws => ws.token === room.host)) end(room)
    }
  }
  return {handle,expire}
}
