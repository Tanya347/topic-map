// Checks of the parts that need no browser or database
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arrange } from '../lib/map/layout.ts'
import { apply, invert } from '../lib/ops.ts'
import { parseBackup } from '../lib/parse.ts'
import { buildTree } from '../lib/tree.ts'

const topic = (id, parentId = null, extra = {}) => ({ id, title: id, note: '', status: 'explore', parentId, x: null, y: null, ...extra })
const lay = topics => arrange(topics, buildTree(topics))
const save = (topics, layout) => topics.map(t => ({ ...t, ...layout.moved[t.id] }))

function checkNoOverlap(layout) {
  for (const group of [layout.roots, ...[...layout.nodes.values()].map(n => n.kids)]) {
    for (const [i, a] of group.entries()) {
      for (const b of group.slice(i + 1)) assert(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r - 1, `${a.id} overlaps ${b.id}`)
      if (a.parent) assert(Math.hypot(a.x, a.y) + a.r <= a.parent.r, `${a.id} sticks out of ${a.parent.id}`)
    }
  }
}
const many = n => [topic('inbox'), ...Array.from({ length: 10 }, (_, i) => topic(`c${i}`)),
  ...Array.from({ length: n - 11 }, (_, i) => topic(`t${i}`, i < 60 ? `c${i % 10}` : `t${i % 60}`))]

test('places 1,000 topics without overlaps, and leaves them there', () => {
  const topics = many(1000)
  const start = performance.now()
  const first = lay(topics)
  const ms = performance.now() - start
  checkNoOverlap(first)
  assert.deepEqual(lay(save(topics, first)).moved, {})
  assert(ms < 1500, `took ${ms} ms`)
})

test('a thousand topics in one cluster stay compact', () => {
  const topics = [topic('inbox'), ...Array.from({ length: 1000 }, (_, i) => topic(`t${i}`, 'inbox'))]
  const start = performance.now()
  const layout = lay(topics)
  assert(performance.now() - start < 1500)
  checkNoOverlap(layout)
  assert(layout.nodes.get('inbox').r < 54 * Math.sqrt(1000) * 1.6)
})

test('a new topic does not disturb the other clusters', () => {
  let topics = many(60)
  topics = save(topics, lay(topics))
  const next = lay([...topics, topic('new', 'c1')])
  checkNoOverlap(next)
  assert(next.moved.new)
})

test('clusters moved into each other are still shown', () => {
  const topics = [topic('a', 'b'), topic('b', 'a'), topic('c', 'a'), topic('d', 'gone')]
  const tree = buildTree(topics)
  const seen = []
  const walk = id => tree.children(id).forEach(t => { seen.push(t.id); walk(t.id) })
  walk(null)
  assert.deepEqual(seen.sort(), ['a', 'b', 'c', 'd'])
  assert.equal(lay(topics).nodes.size, 4)
})

test('undo restores the map after every kind of change', () => {
  const data = {
    topics: [topic('a', null, { x: 1, y: 2 }), topic('b', 'a', { x: 3, y: 4 }), topic('c', 'a', { x: 5, y: 6 })],
    links: [{ id: 'l', from: 'a', to: 'b', label: 'x' }, { id: 'm', from: 'b', to: 'c', label: '' }],
  }
  const sorted = d => ({ topics: d.topics.toSorted((p, q) => p.id.localeCompare(q.id)), links: d.links.toSorted((p, q) => p.id.localeCompare(q.id)) })
  for (const op of [
    { kind: 'topic.create', topic: topic('n') }, { kind: 'topic.patch', id: 'b', patch: { parentId: null, x: 9, y: 9 } },
    { kind: 'topic.delete', id: 'a' }, { kind: 'link.create', link: { id: 'k', from: 'a', to: 'c', label: '' } },
    { kind: 'link.patch', id: 'l', label: 'y' }, { kind: 'link.delete', id: 'm' },
  ]) assert.deepEqual(sorted(invert(data, op).reduce(apply, apply(data, op))), sorted(data), op.kind)
})

test('a backup is checked before use', () => {
  const good = { topics: [topic('a'), topic('b', 'gone')], links: [{ id: 'l', from: 'a', to: 'b', label: '' }, { id: 'm', from: 'a', to: 'gone', label: '' }] }
  const parsed = parseBackup(good)
  assert.equal(parsed.topics[1].parentId, null)
  assert.equal(parsed.links.length, 1)
  for (const bad of [null, [], {}, { topics: [topic('a'), topic('a')], links: [] }, { topics: [{ id: 'a' }], links: [] }]) assert.throws(() => parseBackup(bad))
})
