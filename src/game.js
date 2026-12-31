import { randomInt } from 'node:crypto'
import { cards } from './cards.js'

const roundSize = 12

// Older saved rooms contain only one board and no round number.
function currentBoard({ board, round = 1 }) {
  return board.slice((round - 1) * roundSize, round * roundSize)
}

// Keep the chosen text with the room so a content release cannot change a live game.
export function createGame(previousBoard = []) {
  const previous = new Set(previousBoard.map(card => card.id))
  const available = cards.filter(card => !previous.has(card.id))
  const cells = Map.groupBy(available, card => `${card.category}/${card.points}`)
  const selected = Array.from(cells.values(), options => ({
    ...options[randomInt(options.length)],
    used: false
  }))
  const board = Array.from(Map.groupBy(selected, card => card.category).values()).flat()
  return { phase: 'lobby', players: [], board, round: 1, current: null, buzzer: null, blocked: [], reaction: '' }
}

function check(condition, message = 'Сейчас это действие недоступно.') {
  if (!condition) throw new Error(message)
}

export function createChorus() {
  return { mode:'chorus', phase:'lobby', players:[], total:0, round:0, score:0, votes:{}, buzzer:null }
}

function finishSong(game, sung = false) {
  game.won = sung || Object.values(game.votes).includes(game.correct)
  if (game.won) game.score++
  game.phase = 'result'
}

function chorusTurn(game, actor, msg) {
  if (msg.type === 'buzz' || msg.type === 'vote') {
    check(game.players.some(player => player.id === actor))
    check(game.phase === 'question' && Date.now() < game.until, 'Приём ответов завершён.')
    check(!Object.hasOwn(game.votes,actor) && game.buzzer !== actor,'Ответ уже принят.')
    if (msg.type === 'buzz') {
      check(!game.buzzer,'Солист уже выбран. Выберите вариант.')
      game.buzzer = actor
    } else {
      check(Number.isInteger(msg.choice) && msg.choice >= 0 && msg.choice < 4)
      game.votes[actor] = msg.choice
    }
    return
  }
  check(actor === 'host', 'Доступно только ведущему.')
  switch (msg.type) {
    case 'start':
      check(game.phase === 'lobby' && game.players.length)
      check(Number.isInteger(msg.total) && msg.total >= 1 && msg.total <= 50)
      game.total = msg.total
      game.round = 1
      game.phase = 'listening'
      return
    case 'open':
      check(game.phase === 'listening')
      check(Array.isArray(msg.choices) && msg.choices.length === 4 &&
        msg.choices.every(c => typeof c === 'string' && c.trim() && c.length <= 60))
      check([0,1,2,3].includes(msg.correct))
      game.votes = {}
      game.choices = msg.choices
      game.correct = msg.correct
      game.phase = 'question'
      game.until = Date.now() + 10000
      return
    case 'lock':
      check(game.phase === 'question')
      if (game.buzzer) game.phase = 'answering'
      else finishSong(game)
      return
    case 'judge':
      check(game.phase === 'answering' && typeof msg.correct === 'boolean')
      return finishSong(game,msg.correct)
    case 'next':
      check(game.phase === 'result')
      if (game.round === game.total) game.phase = 'final'
      else {
        game.round++
        game.phase = 'listening'
      }
      game.buzzer = null
      game.votes = {}
      delete game.choices
      delete game.correct
      return
    case 'finish':
      game.phase = 'final'
      return
    case 'restart':
      check(game.phase === 'final')
      Object.assign(game,createChorus(),{players:game.players})
      return
    default: throw new Error('Неизвестная команда.')
  }
}

function join(game, actor, rawName) {
  check(game.phase !== 'final', 'Игра уже закончилась.')
  check(game.players.length < 12, 'В комнате уже 12 игроков.')
  check(typeof actor === 'string' && actor && actor !== 'host' && !game.players.some(p => p.id === actor))
  const name = typeof rawName === 'string' ? rawName.normalize().trim().replace(/\s+/gu, ' ') : ''
  check(name && [...name].length <= 20 && !/[\p{Cc}\p{Cf}]/u.test(name), 'Введите имя от 1 до 20 знаков.')
  check(!game.players.some(p => p.name.toLowerCase() === name.toLowerCase()), 'Это имя уже занято.')
  game.players.push({ id: actor, name, score: 0 })
}

function judge(game, correct) {
  check(game.phase === 'answering' && typeof correct === 'boolean')
  const card = game.board.find(c => c.id === game.current)
  const player = game.players.find(p => p.id === game.buzzer)
  player.score += correct ? card.points : -card.points
  if (correct) {
    game.reaction = card.hit
    game.phase = 'result'
  } else {
    game.blocked.push(game.buzzer)
    game.buzzer = null
    game.phase = game.blocked.length === game.players.length ? 'result' : 'question'
    game.reaction = game.blocked.length === 1 ? card.miss
      : game.phase === 'result' ? 'Вопрос победил. Но мандаринов ему не дадим!' : 'Ещё версия?'
  }
}

export function apply(game, actor, msg) {
  check(msg && typeof msg.type === 'string')
  if (msg.type === 'join') return join(game, actor, msg.name)
  if (game.mode === 'chorus') return chorusTurn(game, actor, msg)
  if (msg.type === 'buzz') {
    check(game.players.some(p => p.id === actor))
    check(game.phase === 'question', 'Кнопка уже закрыта.')
    check(!game.blocked.includes(actor), 'Вы уже отвечали на этот вопрос.')
    game.buzzer = actor
    game.phase = 'answering'
    game.reaction = ''
    return
  }
  check(actor === 'host', 'Доступно только ведущему.')
  switch (msg.type) {
    case 'start':
      check(game.phase === 'lobby')
      check(game.players.length, 'Сначала пригласите хотя бы одного игрока.')
      game.phase = 'board'
      return
    case 'pick': {
      check(game.phase === 'board')
      const card = currentBoard(game).find(c => c.id === msg.id)
      check(card && !card.used, 'Выберите свободную клетку.')
      card.used = true
      game.current = card.id
      game.phase = 'question'
      return
    }
    case 'judge':
      return judge(game, msg.correct)
    case 'reveal':
      check(game.phase === 'question' || game.phase === 'answering')
      game.buzzer = null
      game.phase = 'result'
      game.reaction = 'А вот и разгадка!'
      return
    case 'next':
    case 'finish':
      check(game.phase === 'result' || (msg.type === 'finish' && game.phase === 'board'))
      game.phase = msg.type === 'finish' || game.board.every(c => c.used) ? 'final' : 'board'
      if (game.phase === 'board' && currentBoard(game).every(c => c.used)) game.round++
      game.current = null
      game.buzzer = null
      game.blocked = []
      game.reaction = ''
      return
    case 'restart':
      check(game.phase === 'final')
      Object.assign(game, createGame(game.board), { players: game.players.map(p => ({ ...p, score: 0 })) })
      return
    default:
      throw new Error('Неизвестная команда.')
  }
}

export function view(game, actor) {
  if (game.mode === 'chorus') {
    const {mode,phase,players,score,buzzer,total,round,until,choices,votes,correct,won} = game
    const state = {mode,phase,players:players.map(({id,name}) => ({id,name})),score,buzzer,total,round,
      remaining:phase === 'question' ? Math.max(0,until-Date.now()) : 0}
    if (['question','answering','result'].includes(phase)) {
      state.choices = choices
      state.vote = votes?.[actor]
      state.count = Object.keys(votes || {}).length
    }
    if (phase === 'result') Object.assign(state,{correct,won})
    return state
  }
  const { phase, players, buzzer, blocked, reaction, round = 1 } = game
  const board = currentBoard(game).map(({ id, category, points, used }) => ({ id, category, points, used }))
  const totalQuestions = game.board.length
  const totalRounds = totalQuestions / roundSize
  const played = (round - 1) * roundSize + board.filter(c => c.used).length
  const card = game.board.find(c => c.id === game.current)
  let current = null
  if (card) {
    const { id, category, points, question } = card
    current = { id, category, points, question }
    if (phase === 'result' || (phase === 'answering' && actor === 'host')) current.answer = card.answer
  }
  return { phase, players, board, current, buzzer, blocked, reaction, round, totalRounds, played, totalQuestions }
}
