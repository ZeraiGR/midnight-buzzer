import test from 'node:test'
import assert from 'node:assert/strict'
import { cards } from '../src/cards.js'

test('all 24 categories fill three price cells with three variants each', () => {
  const groups = Map.groupBy(cards, card => card.category)
  assert.equal(groups.size, 24)
  for (const [category, group] of groups) {
    assert.ok(category.trim() && category.length <= 16)
    assert.deepEqual(group.map(card => card.points).sort(), [
      100, 100, 100, 200, 200, 200, 300, 300, 300,
    ], category)
  }
})

test('card IDs, questions and host reactions are unique and fit the screen', () => {
  const ids = new Set()
  const lines = new Set()
  for (const card of cards) {
    assert.match(card.id, /^[a-z0-9-]+$/)
    assert.ok(!ids.has(card.id), card.id)
    ids.add(card.id)
    for (const [field, limit] of Object.entries({ question: 120, answer: 40, hit: 85, miss: 85 })) {
      const value = card[field]
      const label = `${card.id} ${field}`
      assert.equal(typeof value, 'string', label)
      assert.ok(value.trim() === value && value.length > 0 && value.length <= limit, label)
      if (field === 'answer') continue
      assert.ok(!lines.has(value), label)
      lines.add(value)
    }
  }
})
