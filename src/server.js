import { createServer } from 'node:http'
import { randomInt, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { WebSocketServer } from 'ws'
import QRCode from 'qrcode'
import { createGame, apply, view } from './game.js'

const ttl = 12 * 60 * 60 * 1000
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain', '.png': 'image/png' }

export function serve({ dbPath = ':memory:', publicUrl, alternateUrl, parentOrigin, release = 'local' } = {}) {
  const db = new DatabaseSync(dbPath)
  db.exec('CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, updated INTEGER, data TEXT)')
  const load = db.prepare('SELECT data FROM rooms WHERE code=? AND updated>?')
  const save = db.prepare('INSERT OR REPLACE INTO rooms VALUES (?,?,?)')
  const expire = db.prepare('DELETE FROM rooms WHERE updated<=?')
  const count = db.prepare('SELECT count(*) AS n FROM rooms')
  const base = publicUrl && new URL(publicUrl)
  const alternate = alternateUrl && new URL(alternateUrl)
  const parent = parentOrigin ? new URL(parentOrigin).origin : ''
  const dir = new URL('../public/', import.meta.url)
  const files = new Map()
  for (const name of readdirSync(dir, {recursive:true})) {
    if (types[extname(name)]) files.set('/' + name, readFileSync(new URL(name, dir)))
  }
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'self' " + parent)
    const path = req.url.split('?')[0]
    if (path === '/health') {
      res.setHeader('Content-Type','application/json')
      return res.end(JSON.stringify({release, ok: !!files.get('/index.html') && count.get().n >= 0}))
    }
    const asset = path === '/' ? '/index.html' : path
    if (!files.has(asset)) return res.writeHead(404).end()
    res.setHeader('Content-Type', types[extname(asset)])
    res.end(files.get(asset))
  })
  const sockets = new WebSocketServer({noServer:true, maxPayload:2048})
  server.on('upgrade', (req, stream, head) => {
    const entry = alternate && req.headers.origin === alternate.origin ? alternate : base
    const origin = entry?.origin || 'http://' + req.headers.host
    if (req.url !== '/ws' || req.headers.origin !== origin || sockets.clients.size >= 256) return stream.destroy()
    sockets.handleUpgrade(req, stream, head, ws => sockets.emit('connection', ws, entry?.href || origin))
  })
  function sendState(ws, room) {
    const role = ws.actor === 'host' ? 'host' : 'player'
    ws.send(JSON.stringify({ type:'state', code:ws.code, role, me:ws.actor, revision:room.revision,
      ...view(room.game, ws.actor), parent, qr:ws.qr, token:room.keys[ws.actor] }))
  }
  function handle(ws, msg, origin) {
    if (!msg || typeof msg.type !== 'string') throw Error('Неизвестная команда.')
    const opening = !ws.actor
    let code = ws.code || msg.code
    let actor = ws.actor
    let room
    if (opening && msg.type === 'create') {
      if (count.get().n >= 500) throw Error('Слишком много комнат. Попробуйте позже.')
      do { code = String(randomInt(10000,100000)) } while (load.get(code, 0))
      actor = 'host'
      room = { game:createGame(), revision:0, keys:{host:randomUUID()} }
    } else {
      if (typeof code !== 'string' || !/^\d{5}$/.test(code)) throw Error('Введите пять цифр кода.')
      const row = load.get(code, Date.now()-ttl)
      if (!row) return ws.send(JSON.stringify({type:'expired', message:'Комната не найдена. Проверьте код.'}))
      room = JSON.parse(row.data)
      if (opening && msg.type === 'resume') {
        actor = Object.keys(room.keys).find(id => room.keys[id] === msg.token)
        if (!actor) return ws.send(JSON.stringify({type:'expired', message:'Войдите в комнату заново.'}))
      } else if (opening && msg.type === 'join') {
        actor = randomUUID()
        apply(room.game, actor, msg)
        room.keys[actor] = randomUUID()
      } else {
        if (opening || msg.type === 'join' || room.keys[actor] !== ws.token) throw Error('Сначала войдите в игру.')
        if (msg.revision !== room.revision) throw Error('Ход уже изменился.')
        apply(room.game, actor, msg)
        room.revision++
      }
    }
    save.run(code, Date.now(), JSON.stringify(room))
    Object.assign(ws, {code, actor, token:room.keys[actor]})
    if (opening && actor === 'host') {
      const url = new URL(origin)
      url.searchParams.set('room', code)
      QRCode.toDataURL(url.href, {margin:3,width:420}).then(qr => {
        if (ws.readyState !== 1) return
        ws.qr = qr
        const current = load.get(code, Date.now()-ttl)
        if (current) sendState(ws, JSON.parse(current.data))
      }).catch(() => ws.close())
    } else if (msg.type === 'resume') sendState(ws, room)
    else for (const peer of sockets.clients) {
      if (peer.code === code && peer.token === room.keys[peer.actor] && peer.readyState === 1) sendState(peer, room)
    }
  }
  sockets.on('connection', (ws, origin) => {
    ws.alive = true
    ws.on('pong', () => { ws.alive = true })
    ws.on('error', () => ws.terminate())
    let budget = 20, last = Date.now()
    ws.on('message', data => {
      const now = Date.now()
      budget = Math.min(20, budget + (now-last)/200) - 1
      last = now
      if (budget < 0) return ws.close(1008)
      try { handle(ws, JSON.parse(data), origin) }
      catch (error) {
        const message = error.constructor === Error && !error.code ? error.message : 'Не удалось обработать ход.'
        ws.send(JSON.stringify({type:'error', message}))
      }
    })
  })
  expire.run(Date.now()-ttl)
  const timer = setInterval(() => {
    expire.run(Date.now()-ttl)
    for (const ws of sockets.clients) {
      if (!ws.alive) ws.terminate()
      else { ws.alive = false; ws.ping() }
    }
  }, 25000)
  timer.unref()
  server.on('close', () => { clearInterval(timer); db.close() })
  return server
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { PORT, HOST, DB_PATH, PUBLIC_URL, ALTERNATE_URL, PARENT_ORIGIN, RELEASE } = process.env
  serve({dbPath:DB_PATH || 'rooms.sqlite', publicUrl:PUBLIC_URL, alternateUrl:ALTERNATE_URL, parentOrigin:PARENT_ORIGIN, release:RELEASE})
    .listen(Number(PORT || 3000), HOST || '127.0.0.1')
}
