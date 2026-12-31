import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, createGame, createChorus, view } from '../src/game.js'

function reject(game, actor, msg) {
  const before = structuredClone(game)
  assert.throws(() => apply(game, actor, msg), { name: 'Error', message: /[а-яё]/i })
  assert.deepEqual(game, before)
}

function started() {
  const game = createGame()
  apply(game, 'a', { type: 'join', name: 'Маша' })
  apply(game, 'b', { type: 'join', name: 'Лёва' })
  apply(game, 'host', { type: 'start' })
  return game
}

test('Lobby validates unique names, capacity, and player identities', () => {
  const game = createGame()
  reject(game, 'host', { type: 'start' })
  reject(game, 'host', { type: 'join', name: 'Аня' })
  for (const name of ['', ' ', null, {}, 'я'.repeat(21), '\u200b']) {
    reject(game, 'a', { type: 'join', name })
  }
  apply(game, 'a', { type: 'join', name: '  Дед   Мороз  ' })
  assert.equal(game.players[0].name, 'Дед Мороз')
  reject(game, 'a', { type: 'join', name: 'Второй' })
  reject(game, 'b', { type: 'join', name: 'дед мороз' })
  for (let i = 1; i < 12; i++) apply(game, String(i), { type: 'join', name: 'Игрок ' + i })
  reject(game, 'c', { type: 'join', name: 'Ира' })
})

test('First buzz wins the turn, failed player cannot retry, points paid once', () => {
  const game = started()
  const card = game.board[0]
  for (const item of view(game, 'a').board) {
    assert.deepEqual(Object.keys(item).sort(), ['category', 'id', 'points', 'used'])
  }
  reject(game, 'host', { type: 'pick', id: 'unknown' })
  reject(game, 'a', { type: 'pick', id: card.id })
  reject(game, 'a', { type: 'buzz' })
  apply(game, 'host', { type: 'pick', id: card.id })
  reject(game, 'ghost', { type: 'buzz' })
  reject(game, 'host', { type: 'buzz' })
  assert.equal(view(game, 'host').current.answer, undefined)
  apply(game, 'a', { type: 'buzz' })
  reject(game, 'b', { type: 'buzz' })
  assert.equal(game.buzzer, 'a')
  assert.equal(view(game, 'host').current.answer, card.answer)
  assert.equal(view(game, 'a').current.answer, undefined)
  reject(game, 'a', { type: 'judge', correct: true })
  reject(game, 'host', { type: 'judge', correct: 'false' })
  apply(game, 'host', { type: 'judge', correct: false })
  reject(game, 'a', { type: 'buzz' })
  assert.equal(game.reaction, card.miss)
  assert.equal(view(game, 'host').current.answer, undefined)
  assert.deepEqual(game.blocked, ['a'])
  assert.equal(game.players[0].score, -card.points)

  const restored = JSON.parse(JSON.stringify(game))
  apply(restored, 'b', { type: 'buzz' })
  apply(restored, 'host', { type: 'judge', correct: true })
  reject(restored, 'host', { type: 'judge', correct: true })
  const result = view(restored, 'b')
  assert.equal(result.phase, 'result')
  assert.equal(result.current.answer, card.answer)
  assert.equal(result.current.hit, undefined)
  assert.equal(result.current.miss, undefined)
  assert.equal(result.reaction, card.hit)
  assert.equal(result.players[1].score, card.points)
  assert.equal(result.buzzer, 'b')
  apply(restored, 'host', { type: 'next' })
  assert.deepEqual(restored.blocked, [])
  assert.equal(restored.buzzer, null)
  reject(restored, 'host', { type: 'pick', id: card.id })
})

test('Late join, exhausted attempts, silent room, disconnected speaker and early finish', () => {
  const game = started()
  apply(game, 'host', { type: 'pick', id: game.board[0].id })
  apply(game, 'c', { type: 'join', name: 'Юля' })
  for (const player of game.players) {
    apply(game, player.id, { type: 'buzz' })
    apply(game, 'host', { type: 'judge', correct: false })
  }
  assert.equal(game.phase, 'result')
  assert.equal(game.buzzer, null)
  assert.equal(view(game, 'a').current.answer, game.board[0].answer)
  for (const i of [1, 2]) {
    apply(game, 'host', { type: 'next' })
    apply(game, 'host', { type: 'pick', id: game.board[i].id })
    if (i === 2) apply(game, 'a', { type: 'buzz' })
    reject(game, 'b', { type: 'reveal' })
    apply(game, 'host', { type: 'reveal' })
    assert.equal(game.buzzer, null)
    assert.ok(game.players.every(p => p.score === -game.board[0].points))
  }
  apply(game, 'host', { type: 'finish' })
  assert.equal(game.phase, 'final')
  reject(game, 'd', { type: 'join', name: 'Ника' })
})

test('Saved rooms without a round still finish after twelve questions and allow ties', () => {
  const game = started()
  delete game.round
  game.board = game.board.slice(0, 12)
  assert.equal(view(game, 'host').round, 1)
  assert.equal(view(game, 'a').totalRounds, 1)
  for (const [i, card] of game.board.entries()) {
    apply(game, 'host', { type: 'pick', id: card.id })
    apply(game, i % 2 === 0 ? 'a' : 'b', { type: 'buzz' })
    apply(game, 'host', { type: 'judge', correct: true })
    apply(game, 'host', { type: 'next' })
  }
  assert.equal(game.phase, 'final')
  assert.deepEqual(game.players.map(p => p.score), [1200, 1200])
})

test('Each round has four new topics, only the current board is playable, rematch has no repeats', () => {
  let game = started()
  const questions = game.board.length
  const topics = new Set()
  const previous = new Set()
  for (let offset = 0; offset < questions; offset += 12) {
    game = JSON.parse(JSON.stringify(game))
    const state = view(game, 'host')
    assert.equal(state.phase, 'board')
    assert.equal(state.round, offset / 12 + 1)
    assert.equal(state.totalRounds, questions / 12)
    assert.equal(state.played, offset)
    assert.equal(state.board.length, 12)
    assert.equal(new Set(state.board.map(c => c.category + c.points)).size, 12)
    assert.equal(state.players[0].score, offset * 200)
    if (offset + 12 < questions) reject(game, 'host', { type: 'pick', id: game.board[offset + 12].id })
    for (const card of state.board) {
      topics.add(card.category)
      previous.add(card.id)
      apply(game, 'host', { type: 'pick', id: card.id })
      assert.equal(view(game, 'a').played, previous.size)
      apply(game, 'a', { type: 'buzz' })
      apply(game, 'host', { type: 'judge', correct: true })
      apply(game, 'host', { type: 'next' })
    }
    assert.equal(topics.size, offset / 3 + 4)
  }
  assert.equal(game.phase, 'final')
  assert.equal(previous.size, questions)
  assert.equal(view(game, 'a').totalQuestions, questions)
  assert.equal(view(game, 'b').played, questions)
  assert.equal(game.players[0].score, questions * 200)
  reject(game, 'a', { type: 'restart' })
  apply(game, 'host', { type: 'restart' })
  assert.equal(game.phase, 'lobby')
  assert.equal(game.round, 1)
  assert.deepEqual(game.players, started().players)
  assert.equal(game.board.length, questions)
  assert.ok(game.board.every(c => !c.used && !previous.has(c.id)))
  reject(game, 'host', null)
  reject(game, 'host', { type: 'unknown' })
})

test('Chorus takes only the first buzz, waits for judgement and resets scores', () => {
  const game = createChorus()
  const host = (type,extra = {}) => apply(game,'host',{type,...extra})
  const buzz = {type:'buzz'}
  reject(game,'host',{type:'start',total:1})
  for (const id of ['one','two','three','four','five']) apply(game,id,{type:'join',name:id})
  reject(game,'one',{type:'start',total:1})
  host('start',{total:8})
  for (const id of ['one','one','one','two','two','three','four']) {
    reject(game,id,buzz)
    host('open')
    reject(game,'guest',buzz)
    reject(game,id,{type:'vote',choice:1})
    apply(game,id,buzz)
    assert.equal(game.phase,'answering')
    reject(game,'five',buzz)
    reject(game,'host',{type:'lock'})
    reject(game,id,{type:'judge',correct:true})
    host('judge',{correct:id !== 'four'})
    if (id === 'four') {
      assert.equal(game.phase,'question')
      reject(game,id,buzz)
      host('lock')
    }
    reject(game,'host',{type:'judge',correct:true})
    host('next')
  }
  host('open')
  game.until = Date.now()-1
  reject(game,'one',buzz)
  host('lock')
  host('next')
  const result = view(game,'one')
  assert.equal(result.phase,'final')
  assert.deepEqual(result.players.map(p => p.score),[3,2,1,0,0])
  assert.deepEqual(result.players.map(p => p.place),[1,2,3,null,null])
  assert.equal(result.players[3].award,'Палец быстрее мысли')
  assert.ok(result.players[4].award)
  host('restart')
  assert.ok(game.players.every(p => p.score === 0 && p.best === undefined))
  host('start',{total:2})
  for (const id of ['one','two']) {
    host('open')
    apply(game,id,buzz)
    host('judge',{correct:true})
    host('next')
  }
  assert.deepEqual(view(game,'host').players.slice(0,2).map(p => p.place),[1,1])
})

test('Chorus gives each player one try per song and ends after the last miss', () => {
  const game = createChorus()
  const host = (type,extra = {}) => apply(game,'host',{type,...extra})
  const buzz = {type:'buzz'}
  for (const id of ['a','b','c']) apply(game,id,{type:'join',name:id})
  host('start',{total:2})
  host('open')
  for (const id of ['a','b','c']) {
    apply(game,id,buzz)
    host('judge',{correct:false})
    reject(game,id,buzz)
    assert.equal(game.buzzer,null)
    if (id !== 'c') {
      assert.equal(game.phase,'question')
      reject(game,'a',buzz)
      assert.ok(view(game,'a').remaining > 9000)
    }
  }
  assert.equal(game.phase,'result')
  host('next')
  host('open')
  apply(game,'a',buzz)
  host('judge',{correct:false})
  apply(game,'b',buzz)
  reject(game,'c',buzz)
  host('judge',{correct:true})
  assert.deepEqual(game.players.map(p => p.score),[0,1,0])
})
