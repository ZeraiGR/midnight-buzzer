import test from 'node:test'
import assert from 'node:assert/strict'
import { facts } from '../public/facts.js'

test('Rest screen has 1000 distinct short stories with source links', () => {
  assert.equal(facts.length,1000)
  assert.equal(new Set(facts.map(f => f.text.trim().toLowerCase())).size,1000)
  for (const fact of facts) {
    assert.ok(fact.topic && fact.text.length > 10 && fact.text.length <= 155)
    assert.equal(new URL(fact.source).protocol,'https:')
  }
})
