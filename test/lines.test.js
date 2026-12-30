import test from 'node:test'
import assert from 'node:assert/strict'
import { partyLine, quizLine } from '../public/lines.js'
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

test('The speaker never reads the private answer while judging', () => {
  const current = {id:'sample',category:'Test',points:100,question:'Question?',answer:'SECRET'}
  for (const phase of ['question','answering','result']) {
    const {text} = quizLine({phase,current,reaction:'Ого!'})
    assert.equal(text.includes(current.answer),phase === 'result')
  }
})
