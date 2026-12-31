import { createServer } from 'node:http'
import { randomInt, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { createReadStream, readdirSync, statSync } from 'node:fs'
import { pipeline } from 'node:stream'
import { dirname, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { WebSocketServer } from 'ws'
import QRCode from 'qrcode'
import { createGame, createChorus, apply, view } from './game.js'
import { secretRooms } from './secrets.js'
import { remoteControl } from './remote.js'

const ttl = 12 * 60 * 60 * 1000
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain', '.png': 'image/png', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.webmanifest':'application/manifest+json' }

function sendFile(req, res, { file, size, type }) {
  res.setHeader('Content-Type', type)
  res.setHeader('Accept-Ranges', 'bytes')
  let start = 0, end = size - 1
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '')
  if (range && (range[1] || range[2])) {
    start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    if (range[1] && range[2]) end = Math.min(end, Number(range[2]))
    if (start > end) return res.writeHead(416, {'Content-Range':'bytes */' + size}).end()
    res.writeHead(206, {'Content-Range':`bytes ${start}-${end}/${size}`, 'Content-Length':end - start + 1})
  } else res.setHeader('Content-Length', size)
  if (!size || req.method === 'HEAD') return res.end()
  pipeline(createReadStream(file, {start, end}), res, () => {})
}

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
    const type = types[extname(name)]
    if (!type) continue
    const file = new URL(name, dir)
    files.set('/' + name, { file, type, size:statSync(file).size })
  }
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', /\.(mp3|mp4|woff2|png)$/.test(req.url) ? 'public, max-age=3600' : 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    const path = req.url.split('?')[0]
    res.setHeader('Content-Security-Policy', "frame-src 'self'; default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'self' " + parent)
    if (dbPath !== ':memory:' && /^\/word-hints\/(0[1-9]|1[0-4])\.(jpg|png)$/.test(path)) {
      const file = join(dirname(dbPath),path)
      const info = statSync(file,{throwIfNoEntry:false})
      if (!info?.isFile()) return res.writeHead(404).end()
      return sendFile(req,res,{file,size:info.size,type:path.endsWith('.png') ? 'image/png' : 'image/jpeg'})
    }
    if (path === '/health') {
      res.setHeader('Content-Type','application/json')
      return res.end(JSON.stringify({release, ok: !!files.get('/index.html') && count.get().n >= 0}))
    }
    // Signed downloads are provisioned separately from the application's Git history.
    if (dbPath !== ':memory:' && (path === '/mandarin-remote.apk' || path === '/.well-known/assetlinks.json')) {
      const apk = path === '/mandarin-remote.apk'
      const file = join(dirname(dbPath), 'android-downloads', apk ? 'mandarin-remote.apk' : 'assetlinks.json')
      const info = statSync(file, {throwIfNoEntry:false})
      if (!info?.isFile()) return res.writeHead(404).end()
      if (apk) res.setHeader('Content-Disposition', 'attachment; filename="mandarin-remote.apk"')
      return sendFile(req,res,{file,size:info.size,type:apk ? 'application/vnd.android.package-archive' : 'application/json'})
    }
    const asset = path === '/' ? '/index.html' : path
    if (!files.has(asset)) return res.writeHead(404).end()
    sendFile(req, res, files.get(asset))
  })
  const remote = remoteControl()
  const secrets = secretRooms()
  const sockets = new WebSocketServer({noServer:true, maxPayload:8192})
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
      room = { game:msg.mode === 'chorus' ? createChorus() : createGame(), revision:0, keys:{host:randomUUID()} }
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
        // Independent votes share the open question revision until the host closes it.
        if (room.game.mode !== 'chorus' || !['vote','buzz'].includes(msg.type)) room.revision++
      }
    }
    save.run(code, Date.now(), JSON.stringify(room))
    Object.assign(ws, {code, actor, token:room.keys[actor]})
    if (opening && actor === 'host') {
      const url = new URL(origin)
      url.searchParams.set('room', code)
      if (room.game.mode === 'chorus') url.searchParams.set('mode','chorus')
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
      if (data.length > 2048 && ws.remote?.screen !== ws) return ws.close(1009)
      try {
        const msg = JSON.parse(data)
        if (ws.secret || (!ws.actor && !ws.remote && msg?.mode === 'secret')) return secrets.handle(ws,msg,origin)
        if (!ws.actor && (ws.remote || msg?.type?.startsWith?.('remote.'))) return remote(ws, msg, origin)
        handle(ws, msg, origin)
      }
      catch (error) {
        const message = error.constructor === Error && !error.code ? error.message : 'Не удалось обработать ход.'
        ws.send(JSON.stringify({type:'error', message}))
      }
    })
  })
  expire.run(Date.now()-ttl)
  const timer = setInterval(() => {
    expire.run(Date.now()-ttl)
    secrets.expire()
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
