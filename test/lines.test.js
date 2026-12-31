import test from 'node:test'
import assert from 'node:assert/strict'
import { chorusIntro, partyLine, quizLine } from '../public/lines.js'
import { generations, songs } from '../public/rounds.js'

test('Every prompt and revealed answer has a distinct take', () => {
  const ids = new Set()
  for (const [mode, items] of Object.entries({generations, songs})) {
    items.forEach((card, i) => {
      const answer = card.solution || card[2]
      const before = partyLine(mode,i)
      const after = partyLine(mode,i,true)
      assert.ok(!before.text.includes(answer))
      assert.ok(after.text.includes(answer))
      assert.ok(!after.text.includes('undefined'))
      ids.add(before.id)
      ids.add(after.id)
    })
  }
  assert.equal(ids.size,2*(generations.length + songs.length))
})

test('New positions keep the recordings for the same words', () => {
  assert.match(partyLine('generations').text, /десять ходов/)
  const takes = {Прайм:23, Фарцовщик:18, Сигма:19, Авоська:16, Рофл:21, Несун:22}
  for (const [word, take] of Object.entries(takes)) {
    const index = generations.findIndex(([title]) => title === word)
    assert.equal(partyLine('generations',index).id, 'word-' + take)
    assert.equal(partyLine('generations',index,true).id, 'word-' + take + '-answer')
  }
})

test('The new songs precede the original finale without taking its audio slot', () => {
  assert.deepEqual(songs.map(song => song.slot),[1,2,3,4,5,6,7,9,10,11,12,13,14,8])
  assert.match(songs[7].solution,/Песня про зайцев/)
  assert.match(songs[11].solution,/Династия/)
  assert.match(songs.at(-1).solution,/Верка Сердючка/)
  assert.equal(partyLine('songs',7).id,'song-9')
  assert.equal(partyLine('songs',13,true).id,'song-8-answer')
})

test('The speaker never reads the private answer while judging', () => {
  const current = {id:'sample',category:'Test',points:100,question:'Question?',answer:'SECRET'}
  for (const phase of ['question','answering','result']) {
    const {text} = quizLine({phase,current,reaction:'Ого!'})
    assert.equal(text.includes(current.answer),phase === 'result')
  }
})

test('A complete set of host recordings covers all cards and contests', async () => {
  const {cards} = await import('../src/cards.js')
  const {readdirSync} = await import('node:fs')
  const lines = ['menu','scores','secret','generations','songs'].map(mode => partyLine(mode))
  lines.push(chorusIntro,partyLine('secret',0),partyLine('secret',1),quizLine(),quizLine(null,true))
  for (const [mode, items] of Object.entries({generations, songs})) {
    items.forEach((card,i) => lines.push(partyLine(mode,i),partyLine(mode,i,true)))
  }
  for (const phase of ['lobby','rules','answering','final']) lines.push(quizLine({phase}))
  for (let round=1;round<=6;round++) lines.push(quizLine({phase:'board',round}))
  for (const current of cards) {
    for (const reaction of ['',current.miss]) lines.push(quizLine({phase:'question',current,reaction}))
    for (const buzzer of [null,'host']) lines.push(quizLine({phase:'result',current,buzzer}))
  }
  const recordings = readdirSync(new URL('../public/voice/',import.meta.url)).filter(f => f.endsWith('.mp3'))
  assert.deepEqual(recordings.sort(),lines.map(l => l.id + '.mp3').sort())
})
