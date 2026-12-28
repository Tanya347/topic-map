// Uses the built app as a phone and a laptop, in headless Chrome, against a throwaway database.
// Run `npm run build` first. Set SHOTS=<folder> to save screenshots, CHROME=<path> to use another Chrome.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MongoMemoryServer } from 'mongodb-memory-server'

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const URL_ = 'http://localhost:3188', DEBUG = 'http://127.0.0.1:9378'
const wait = ms => new Promise(r => setTimeout(r, ms))
const until = async (what, check) => {
  for (let i = 0; i < 60; i++) {
    const value = await check().catch(() => null)
    if (value) return value
    await wait(200)
  }
  throw new Error(`Timed out: ${what}`)
}

const problems = []
async function openPage(width, height, mobile) {
  const target = await until('Chrome', async () => (await fetch(`${DEBUG}/json/new?about:blank`, { method: 'PUT' })).json())
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise(r => (ws.onopen = r))
  const waiting = new Map()
  let n = 0
  ws.onmessage = e => {
    const d = JSON.parse(e.data)
    if (d.id) waiting.get(d.id)(d.result)
    if (d.method === 'Runtime.exceptionThrown') problems.push(d.params.exceptionDetails.exception?.description)
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') problems.push(d.params.args.map(a => a.value ?? a.description).join(' '))
  }
  const send = (method, params = {}) => new Promise(r => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })) })
  const run = async expression => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description)
    return r.result.value
  }
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1.5, mobile })
  for (const d of ['Page', 'Runtime', 'Network']) await send(`${d}.enable`)
  await size(width, height)
  if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await send('Page.navigate', { url: URL_ })
  await wait(1200)
  return {
    run, size,
    front: () => send('Page.bringToFront'),
    place: async title => {
      const { id } = await find(title)
      const at = await run(`document.querySelector('canvas').engine.locate(${JSON.stringify(id)})`)
      return [at.x, at.y]
    },
    zoom: () => run(`document.querySelector('canvas').engine.locate('inbox').r`),
    touch: (type, ...points) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) }),
    mouse: (type, [x, y], held) => send('Input.dispatchMouseEvent', { type, x, y, clickCount: 1, button: held || type === 'mouseReleased' ? 'left' : 'none', buttons: held ? 1 : 0 }),
    text: () => run(`document.querySelector('main').innerText`),
    online: on => send('Network.emulateNetworkConditions', { offline: !on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
    shot: async name => process.env.SHOTS && writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from((await send('Page.captureScreenshot')).data, 'base64')),
    type: async (selector, text) => {
      await run(`document.querySelector(${JSON.stringify(selector)}).focus()`)
      await send('Input.insertText', { text })
    },
    press: async (label, within = 'body') => {
      const found = await run(`(() => {
        const b = [...document.querySelectorAll('${within} button')].filter(b => (b.ariaLabel || b.innerText).trim().startsWith(${JSON.stringify(label)})).at(-1)
        b?.click()
        return !!b
      })()`)
      assert(found, `No button "${label}"`)
      await wait(300)
    },
  }
}

const topics = async () => (await (await fetch(`${URL_}/api/map`)).json()).topics
const links = async () => (await (await fetch(`${URL_}/api/map`)).json()).links
const find = async title => (await topics()).find(t => t.title === title)
const profile = mkdtempSync(join(tmpdir(), 'topic-map-'))
const db = await MongoMemoryServer.create()
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', '3188'], {
  env: { ...process.env, MONGODB_URI: db.getUri(), MONGODB_DB: 'test' }, stdio: ['ignore', 'ignore', 'inherit'],
})
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9378', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' })
const step = name => console.log('✔', name)
let failed = false

try {
  await until('the app', async () => (await fetch(URL_)).ok)
  const phone = await openPage(390, 844, true)
  await phone.press('+ Add topic')
  await phone.type('dialog input', 'Modes')
  await phone.shot('phone-add')
  await phone.press('Add topic')
  await until('new topic saved', async () => (await find('Modes'))?.parentId === 'inbox')
  step('a topic added on the phone goes to the Inbox')

  let n = 0
  const make = async (title, parentId, status = 'explore', note = '') => {
    const id = `s${n++}`
    await fetch(`${URL_}/api/topics`, { method: 'POST', body: JSON.stringify({ id, title, parentId, status, note }) })
    return id
  }
  const ml = await make('Machine learning', null), tr = await make('Transformers', ml)
  await make('Attention', tr, 'revise', 'Work the matrix shapes by hand.\nhttps://arxiv.org/abs/1706.03762')
  await make('KV cache', tr, 'exploring')
  await make('Gradient descent', ml, 'explored')
  await make('Kimchi', await make('Cooking', null))

  const laptop = await openPage(1280, 800, false)
  await laptop.press('Topics', 'nav')
  assert((await laptop.text()).includes('Modes'))
  await laptop.press('Attention')
  await laptop.shot('laptop-panel')
  step('the laptop shows it')
  await phone.front()
  await phone.press('Topics', 'nav')
  await until('phone refresh', async () => (await phone.text()).includes('Kimchi'))
  await phone.shot('phone-topics')
  step('an open page picks up changes from another device')

  await phone.press('Revise', 'nav')
  await phone.shot('phone-revise')
  await phone.press('Move to exploring')
  await until('status saved', async () => (await find('Attention')).status === 'exploring')
  assert(!(await phone.text()).includes('Attention'))
  await phone.press('Exploring', 'nav')
  assert((await phone.text()).includes('Attention'))
  await phone.shot('phone-exploring')
  step('Revise moves a topic to Exploring')

  await phone.press('Topics', 'nav')
  await phone.press('Kimchi')
  for (const part of ['Try ', '2% ', 'salt']) await phone.type('textarea', part)
  await until('note saved', async () => (await find('Kimchi')).note === 'Try 2% salt')
  await phone.shot('phone-panel')
  await phone.online(false)
  await phone.type('textarea', ' overnight')
  await until('offline message', async () => (await phone.run(`document.querySelector('.sync')?.innerText ?? ''`)).includes('kept on this device'))
  await phone.online(true)
  await until('note saved after reconnecting', async () => (await find('Kimchi')).note === 'Try 2% salt overnight')
  await until('message cleared', async () => (await phone.run(`document.querySelector('.sync')?.innerText ?? ''`)) === '')
  step('notes save while typing, and after a dropped connection')

  await phone.press('Close')
  await phone.press('Transformers')
  await phone.press('Delete topic')
  await until('deleted', async () => !(await find('Transformers')) && (await find('Attention')).parentId === ml)
  await phone.press('Undo')
  await until('restored', async () => (await find('Transformers')) && (await find('Attention')).parentId === tr && (await find('KV cache')).parentId === tr)
  step('deleting a cluster keeps its topics, and Undo puts it back')

  // ---- the map, by touch
  const between = ([x, y], [a, b], t) => [x + (a - x) * t, y + (b - y) * t]
  const tap = async (page, title) => {
    await page.touch('touchStart', await page.place(title))
    await page.touch('touchEnd')
    await wait(700)
  }
  const carry = async (from, to, hold) => {
    await phone.touch('touchStart', from)
    await wait(hold)
    for (let i = 1; i <= 8; i++) await phone.touch('touchMove', between(from, to, i / 8))
    await wait(80)
  }
  await phone.press('Map', 'nav')
  await phone.press('Show everything')
  await wait(900)
  await phone.shot('map-phone')
  await tap(phone, 'Machine learning')
  await phone.shot('map-phone-cluster')
  let from = await phone.place('Gradient descent')
  await carry(from, [from[0] + 60, from[1] + 30], 0)
  await phone.touch('touchEnd')
  await wait(300)
  assert.equal((await find('Gradient descent')).parentId, ml)
  assert((await phone.place('Gradient descent'))[0] > from[0] + 30, 'a quick swipe scrolls the map')
  await carry(await phone.place('Gradient descent'), await phone.place('Transformers'), 450)
  await phone.shot('map-phone-drag')
  await phone.touch('touchEnd')
  await until('moved', async () => (await find('Gradient descent')).parentId === tr)
  await phone.press('Undo')
  await until('move undone', async () => (await find('Gradient descent')).parentId === ml)
  step('on the map, a swipe scrolls, hold and drag moves a topic, and Undo returns it')

  const size = await phone.zoom()
  await phone.touch('touchStart', [150, 400], [240, 400])
  for (let i = 1; i <= 8; i++) await phone.touch('touchMove', [150 - i * 10, 400], [240 + i * 10, 400])
  await phone.touch('touchEnd')
  assert(await phone.zoom() > size * 2)
  step('pinching zooms')

  await phone.press('Show everything')
  await wait(900)
  await tap(phone, 'Machine learning')
  await tap(phone, 'Gradient descent')
  await phone.shot('map-phone-panel')
  await phone.press('Link to another topic')
  await phone.shot('phone-link')
  await phone.press('Pick on the map')
  await wait(600)
  await phone.press('Show everything')
  await wait(900)
  await tap(phone, 'Cooking')
  await tap(phone, 'Kimchi')
  const kimchi = (await find('Kimchi')).id, gradient = (await find('Gradient descent')).id
  await until('linked', async () => (await links()).some(l => l.from === gradient && l.to === kimchi))
  await phone.press('+ Add topic')
  await phone.type('dialog input', 'Miso')
  await phone.press('Add topic')
  await until('added where I am', async () => (await find('Miso')).parentId === (await find('Cooking')).id)
  step('links topics across clusters by tapping, and adds to the cluster on screen')

  // ---- the map, by mouse
  await laptop.front()
  await laptop.press('Close')
  await laptop.press('Map', 'nav')
  await wait(1200)
  await laptop.shot('map-laptop')
  const click = async title => {
    const p = await laptop.place(title)
    await laptop.mouse('mouseMoved', p)
    await laptop.mouse('mousePressed', p, true)
    await laptop.mouse('mouseReleased', p)
    await wait(700)
  }
  await click('Cooking')
  const start = await laptop.place('Miso'), end = await laptop.place('Kimchi')
  await laptop.mouse('mouseMoved', start)
  await wait(100)
  const handle = await laptop.run(`(() => { const e = document.querySelector('canvas').engine; return e.locate(${JSON.stringify((await find('Miso')).id)}) })()`)
  const k = handle.r / 54, dot = Math.max(5, Math.min(20, 15 * k))
  const grip = [start[0] + dot + 13, start[1]]
  await laptop.mouse('mouseMoved', grip)
  await laptop.mouse('mousePressed', grip, true)
  for (let i = 1; i <= 8; i++) await laptop.mouse('mouseMoved', between(grip, end, i / 8), true)
  await laptop.mouse('mouseReleased', end)
  await until('linked by handle', async () => (await links()).length === 2)
  await click('Kimchi')
  await laptop.shot('map-laptop-panel')
  step('on a laptop, dragging from the handle links topics')

  // ---- changes made without signal survive closing the page
  await phone.front()
  await wait(500)
  await phone.press('Exploring', 'nav')
  await phone.online(false)
  await phone.press('Explored')
  await phone.online(true)
  await phone.run('location.reload()')
  await until('unsent change sent after reopening', async () => (await topics()).filter(t => t.status === 'exploring').length === 1)
  await wait(800)
  step('a change made without signal is sent when the app is opened again')

  // ---- backup buttons
  await phone.press('Topics', 'nav')
  await phone.run(`{ const make = URL.createObjectURL; URL.createObjectURL = b => { window.backup = b; return make.call(URL, b) } }`)
  await phone.press('Download backup')
  const saved = JSON.parse(await phone.run(`window.backup.text()`))
  assert.equal(saved.topics.length, (await topics()).length)
  await fetch(`${URL_}/api/topics/${(await find('Kimchi')).id}`, { method: 'DELETE' })
  await phone.run(`{
    const files = new DataTransfer(), input = document.querySelector('input[type=file]')
    files.items.add(new File([window.backup], 'backup.json'))
    input.files = files.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }`)
  await until('restored', async () => (await find('Kimchi'))?.note === 'Try 2% salt overnight' && (await links()).length === saved.links.length)
  await until('restore message', async () => (await phone.run(`document.querySelector('.toast')?.innerText ?? ''`)).includes('restored'))
  await phone.press('Map', 'nav')
  step('a downloaded backup brings back a deleted topic and its links')

  // ---- size
  const topicsNow = await topics()
  const big = { links: [], topics: Array.from({ length: 1000 }, (_, i) => ({ id: `big${i}`, title: `Topic number ${i}`, note: '', status: ['explore', 'exploring', 'revise', 'explored'][i % 4], parentId: i < 12 ? null : i < 72 ? `big${i % 12}` : `big${12 + (i % 60)}`, x: null, y: null })) }
  for (let i = 0; i < 300; i++) big.links.push({ id: `bl${i}`, from: `big${100 + i}`, to: `big${900 - i}`, label: '' })
  big.links = big.links.filter(l => l.from !== l.to && Number(l.from.slice(3)) < Number(l.to.slice(3)))
  assert.equal((await fetch(`${URL_}/api/restore`, { method: 'POST', body: JSON.stringify(big) })).status, 200)
  await phone.run('location.reload()')
  await until('big map', () => phone.run(`!!document.querySelector('canvas')?.engine?.locate('big999')`))
  await until('places saved', async () => (await topics()).length === topicsNow.length + 1000 && (await topics()).every(t => t.x !== null))
  await wait(500)
  await phone.shot('map-big')
  const frames = await phone.run(`new Promise(done => {
    const e = document.querySelector('canvas').engine, times = []
    e.focus('big12')
    let last = performance.now()
    const next = now => { times.push(now - last); last = now; if (times.length === 40) e.home(); times.length < 80 ? requestAnimationFrame(next) : done(times.sort((a, b) => a - b)[72]) }
    requestAnimationFrame(next)
  })`)
  console.log(`  90% of frames within ${Math.round(frames)} ms with 1,000 topics`)
  assert(frames < 34, 'the map stutters')
  step('1,000 topics are placed, saved and drawn smoothly')

  for (const width of [360, 320]) {
    await phone.size(width, 700)
    await wait(200)
    assert(await phone.run(`document.documentElement.scrollWidth <= ${width} && document.querySelector('nav').scrollWidth <= document.querySelector('nav').clientWidth`), `Too wide at ${width}px`)
  }
  step('fits small phones')
  const errors = problems.filter(p => !/Failed to (fetch|load)/.test(p))
  assert.deepEqual(errors, [])
  step('no errors in the browser')
} catch (err) {
  failed = true
  console.error('✖', err, problems)
} finally {
  chrome.kill()
  app.kill()
  await db.stop()
  await wait(500)
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
}
process.exit(failed ? 1 : 0)
