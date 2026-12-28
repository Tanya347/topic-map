// Runs the built app against a throwaway database. Run `npm run build` first.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { after, before, test } from 'node:test'
import { MongoMemoryServer } from 'mongodb-memory-server'

const PORT = 3187
const API = `http://127.0.0.1:${PORT}/api`
let db, app

const call = async (method, path = '', body) => {
  const res = await fetch(API + path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, body: await res.json() }
}
const map = async () => (await call('GET', '/map')).body
const all = async () => new Map((await map()).topics.map(t => [t.id, t]))

before(async () => {
  db = await MongoMemoryServer.create()
  app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
    env: { ...process.env, MONGODB_URI: db.getUri(), MONGODB_DB: 'test' }, stdio: 'ignore',
  })
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${API}/map`).then(r => r.ok, () => false)) return
    await new Promise(r => setTimeout(r, 200))
  }
  throw new Error('The app did not start')
})
after(async () => {
  app?.kill()
  await db?.stop()
})

test('starts with an Inbox, and new topics go there', async () => {
  assert.deepEqual([...(await all()).keys()], ['inbox'])
  const { status, body } = await call('POST', '/topics', { id: 'a', title: '  Modes ' })
  assert.equal(status, 200)
  assert.deepEqual(body, { id: 'a', title: 'Modes', note: '', status: 'explore', parentId: 'inbox', x: null, y: null })
})

test('sending the same topic twice adds it once', async () => {
  await call('POST', '/topics', { id: 'a', title: 'Again' })
  assert.equal((await all()).get('a').title, 'Modes')
  assert.equal((await all()).size, 2)
})

test('saves status, note and cluster', async () => {
  await call('POST', '/topics', { id: 'music', title: 'Music', parentId: null })
  await call('PATCH', '/topics/a', { status: 'revise', note: 'https://example.com', parentId: 'music' })
  const { status, note, parentId } = (await all()).get('a')
  assert.deepEqual({ status, note, parentId }, { status: 'revise', note: 'https://example.com', parentId: 'music' })
})

test('refuses bad changes', async () => {
  const bad = [
    ['PATCH', '/topics/music', { parentId: 'a' }], ['PATCH', '/topics/music', { parentId: 'music' }], ['PATCH', '/topics/a', { parentId: 'nope' }],
    ['PATCH', '/topics/a', { status: 'done' }], ['PATCH', '/topics/a', { title: ' ' }], ['PATCH', '/topics/a', { note: { $gt: '' } }],
    ['PATCH', '/topics/inbox', { title: 'X' }], ['DELETE', '/topics/inbox'], ['POST', '/topics', { id: { $ne: 1 }, title: 'X' }], ['POST', '/topics', []],
  ]
  for (const args of bad) assert.equal((await call(...args)).status, 400, JSON.stringify(args))
  assert.equal((await call('PATCH', '/topics/gone', { title: 'X' })).status, 404)
})

test('links two topics once, in either direction', async () => {
  assert.equal((await call('POST', '/links', { id: 'l1', from: 'a', to: 'music', label: 'part of' })).status, 200)
  assert.equal((await call('POST', '/links', { id: 'l1', from: 'a', to: 'music' })).status, 200) // a repeat of the same request
  for (const link of [{ id: 'l2', from: 'music', to: 'a' }, { id: 'l3', from: 'a', to: 'a' }, { id: 'l4', from: 'a', to: 'gone' }]) {
    assert.equal((await call('POST', '/links', link)).status, 400)
  }
  await call('PATCH', '/links/l1', { label: 'belongs to' })
  assert.deepEqual((await map()).links, [{ id: 'l1', from: 'a', to: 'music', label: 'belongs to' }])
})

test('saves places on the map', async () => {
  assert.equal((await call('PATCH', '/layout', { a: { x: 5, y: -6.5 }, gone: { x: 1, y: 1 } })).status, 200)
  assert.equal((await call('PATCH', '/layout', { a: { x: 'left', y: 1 } })).status, 400)
  const { x, y } = (await all()).get('a')
  assert.deepEqual([x, y], [5, -6.5])
})

test('a backup restores what was changed and keeps what was added', async () => {
  const backup = await map()
  await call('PATCH', '/topics/a', { title: 'Changed' })
  await call('DELETE', '/topics/music')
  await call('POST', '/topics', { id: 'later', title: 'Later' })
  assert.equal((await call('POST', '/restore', backup)).status, 200)
  const now = await map()
  assert.deepEqual(now.links, backup.links)
  for (const t of backup.topics) assert.deepEqual(now.topics.find(n => n.id === t.id), t)
  assert(now.topics.some(t => t.id === 'later'))
  assert.equal((await call('POST', '/restore', { topics: 'x' })).status, 400)
})

test('deleting a cluster keeps the topics inside it', async () => {
  await call('DELETE', '/topics/music')
  const topics = await all()
  assert.equal(topics.has('music'), false)
  assert.equal(topics.get('a').parentId, null)
  assert.deepEqual((await map()).links, [])
})
