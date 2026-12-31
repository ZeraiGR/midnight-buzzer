import test from 'node:test'
import assert from 'node:assert/strict'
import { once, on } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'
import QRCode from 'qrcode'
import { serve } from '../src/server.js'

async function start(dbPath, urls = {}) {
  const server = serve({dbPath, ...urls})
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const connections = []
  async function connect(requestOrigin = origin) {
    const socket = new WebSocket(origin.replace('http:', 'ws:') + '/ws', {origin:requestOrigin})
    connections.push(socket)
    await once(socket, 'open')
    const messages = on(socket, 'message')
    let revision
    return async function exchange(type, extra = {}) {
      if (type) socket.send(JSON.stringify({type, revision, ...extra}))
      const msg = JSON.parse((await messages.next()).value[0])
      revision = msg.revision ?? revision
      return msg
    }
  }
  return { connect, origin, async close() {
    for (const socket of connections) socket.terminate()
    await new Promise(resolve => server.close(resolve))
  } }
}

test('Only numbered hint images are public and frames are same-origin', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mandarin-hints-'))
  const app = await start(join(dir,'rooms.sqlite'))
  t.after(async () => { await app.close(); rmSync(dir,{recursive:true,force:true}) })
  const hints = join(dir,'word-hints')
  mkdirSync(hints)
  for (const name of ['01.jpg','04.png','15.jpg','14.html','notes.jpg']) writeFileSync(join(hints,name),'image')
  const get = path => fetch(app.origin + '/word-hints/' + path)
  assert.equal((await get('01.jpg')).headers.get('content-type'),'image/jpeg')
  assert.equal((await get('04.png')).headers.get('content-type'),'image/png')
  for (const name of ['02.jpg','15.jpg','14.html','notes.jpg','..%2frooms.sqlite']) assert.equal((await get(name)).status,404)
  const policy = async path => (await fetch(app.origin+path)).headers.get('content-security-policy')
  assert.match(await policy('/example.html'),/frame-src 'self';/)
  assert.doesNotMatch(await policy('/'),/youtube/)
})

test('Android downloads expose only the package and domain association', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mandarin-download-'))
  const app = await start(join(dir,'rooms.sqlite'))
  t.after(async () => { await app.close(); rmSync(dir,{recursive:true,force:true}) })
  const url = app.origin + '/mandarin-remote.apk'
  assert.equal((await fetch(url)).status,404)
  const downloads = join(dir,'android-downloads')
  mkdirSync(downloads)
  writeFileSync(join(downloads,'mandarin-remote.apk'),'package')
  writeFileSync(join(downloads,'assetlinks.json'),'[]')
  const result = await fetch(url)
  assert.equal(result.headers.get('content-type'),'application/vnd.android.package-archive')
  assert.match(result.headers.get('content-disposition'),/^attachment;/)
  assert.equal(await result.text(),'package')
  assert.deepEqual(await (await fetch(app.origin+'/.well-known/assetlinks.json')).json(),[])
  assert.equal((await fetch(app.origin+'/rooms.sqlite')).status,404)
})

test('Videos support seeking and reject unsatisfiable ranges', async t => {
  const app = await start()
  t.after(() => app.close())
  for (const [file, type] of [['/memes/01.mp4','video/mp4'], ['/memes/22.mp4','video/mp4']]) {
    const url = app.origin + file
    const head = await fetch(url, {method:'HEAD'})
    assert.equal(head.headers.get('content-type'), type)
    assert.equal(head.headers.get('accept-ranges'), 'bytes')
    const size = Number(head.headers.get('content-length'))
    assert.ok(size > 100)
    for (const [range, start] of [['0-15',0], ['-16',size-16], [size-16 + '-',size-16]]) {
      const part = await fetch(url, {headers:{Range:'bytes=' + range}})
      assert.equal(part.status, 206)
      assert.equal(part.headers.get('content-range'), `bytes ${start}-${start+15}/${size}`)
      assert.equal((await part.arrayBuffer()).byteLength, 16)
    }
    const invalid = await fetch(url, {headers:{Range:'bytes=' + size + '-'}})
    assert.equal(invalid.status, 416)
    assert.equal(invalid.headers.get('content-range'), 'bytes */' + size)
  }
})

test('Two phones compete, only the host can judge, saved sessions survive restart', {timeout:8000}, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mandarin-'))
  const path = join(dir, 'game.sqlite')
  let app = await start(path)
  t.after(async () => { await app.close(); rmSync(dir,{recursive:true}) })
  const host = await app.connect()
  const {code, token, qr} = await host('create')
  assert.match(qr, /^data:image\/png/)
  const a = await app.connect(), b = await app.connect()
  const player = await a('join',{code, name:'Ира'})
  assert.notEqual(player.token, token)
  await host()
  await b('join',{code, name:'Юра'})
  await host()
  await a()
  const board = await host('start')
  await a()
  await b()
  assert.equal((await a('finish')).type, 'error')
  await host('pick',{id:board.board[0].id})
  const question = await a()
  await b()
  assert.ok(!JSON.stringify(question).includes('"answer"'))
  const race = await Promise.all([a('buzz'), b('buzz')])
  const winner = await host()
  assert.equal(winner.phase, 'answering')
  assert.ok(race.every(m => m.buzzer === winner.buzzer && !m.current.answer))
  const slow = winner.buzzer === player.me ? b : a
  assert.equal((await slow()).type,'error')
  assert.equal((await a('judge',{correct:true})).type,'error')
  const result = await host('judge',{correct:true})
  assert.equal(result.players.filter(p => p.score > 0).length,1)
  await app.close()
  app = await start(path)
  const resume = await app.connect()
  assert.equal((await resume('resume',{code, token:player.me})).type,'expired')
  const restored = await resume('resume',{code,token})
  assert.deepEqual(restored.players, result.players)
  assert.equal(restored.phase, 'result')
  assert.equal((await fetch(app.origin + '/src/cards.js')).status,404)
})

test('QR uses the approved entry URL, unrelated origins are refused', async t => {
  const urls = {publicUrl:'https://main.example/quiz/', alternateUrl:'https://play.example/'}
  const app = await start(':memory:', urls)
  t.after(() => app.close())
  for (const url of Object.values(urls)) {
    const host = await app.connect(new URL(url).origin)
    const {code, qr} = await host('create')
    assert.equal(qr, await QRCode.toDataURL(url + '?room=' + code,{margin:3,width:420}))
  }
  await assert.rejects(app.connect('https://unrelated.example'))
})

test('A single scan pairs immediately with independent reconnect keys', async t => {
  const app = await start()
  t.after(() => app.close())
  const screen = await app.connect()
  const invitation = await screen('remote.open')
  const phone = await app.connect()
  const connected = await phone('remote.scan',{key:invitation.code})
  const hosted = await screen()
  assert.equal(hosted.type,'ready')
  assert.equal(connected.type,'ready')
  assert.notEqual(hosted.key,connected.key)
  const pressed = phone('remote.press',{id:'voice',revision:4})
  assert.deepEqual(await screen(), {type:'press',id:'voice',revision:4})
  const stopped = screen('remote.end')
  assert.equal((await pressed).type,'ended')
  assert.equal((await stopped).type,'ended')
})

test('Secret room withholds the author until reveal and closes the invitation on exit', async t => {
  const app = await start()
  t.after(() => app.close())
  const host = await app.connect()
  const {code,invite,qr,token} = await host('create',{mode:'secret'})
  assert.equal(invite,app.origin+'/secret.html#'+code)
  assert.equal(qr,await QRCode.toDataURL(invite,{margin:3,width:420}))
  assert.equal(invite.includes(token),false)
  const guest = await app.connect()
  const joined = await guest('join',{mode:'secret',code})
  assert.equal(joined.sent,false)
  assert.equal((await host()).total,1)
  assert.equal((await host('start')).type,'error')
  const note = {name:'Тестовый автор',text:'Забавная история'}
  for (const bad of [{name:' '},{text:' '},{name:'я'.repeat(33)},{text:'я'.repeat(281)}]) {
    assert.equal((await guest('submit',{...note,...bad})).type,'error')
  }
  assert.equal((await guest('submit',note)).sent,true)
  const collected = await host()
  assert.equal(collected.received,1)
  assert.doesNotMatch(JSON.stringify(collected),/Тестовый автор|Забавная история/)
  assert.equal((await guest('submit',{...note,name:'Другая запись'})).sent,true)
  assert.equal((await guest('start')).type,'error')
  const draw = await host('start')
  assert.equal(draw.text,note.text)
  assert.doesNotMatch(JSON.stringify(draw),/Тестовый автор/)
  assert.doesNotMatch(JSON.stringify(await guest()),/Тестовый автор|Забавная история/)
  assert.equal((await guest('reveal')).type,'error')
  assert.equal((await host('next')).type,'error')
  assert.equal((await host('reveal')).author,note.name)
  assert.doesNotMatch(JSON.stringify(await guest()),/Тестовый автор|Забавная история/)
  assert.equal((await host('finish')).phase,'final')
  const late = await app.connect()
  assert.equal((await late('resume',{mode:'secret',code,token})).type,'expired')
})
