import { apply, invert, merge, request, type Op } from './ops.ts'
import { createOutbox } from './outbox.ts'
import type { MapData } from './types.ts'

export type State = { data: MapData | null; sync: 'saved' | 'saving' | 'offline'; error: string | null; canUndo: boolean }
type ActOptions = { delay?: number; undoable?: boolean }

const RETRY_MS = 5000
const UNDO_LIMIT = 60
const TYPING_GAP_MS = 2000

/**
 * Changes show at once and are sent to the server one at a time, in order.
 * If the connection drops they wait in the queue and are retried.
 */
export function createStore(initial: MapData | null) {
  let state: State = { data: initial, sync: 'saved', error: null, canUndo: false }
  let queue: Op[] = []
  let busy = false
  let refreshAfter = false
  let sent = 0 // tells a refresh whether anything was saved while it was loading
  let timer: ReturnType<typeof setTimeout> | undefined
  let outbox: ReturnType<typeof createOutbox> | undefined
  let undos: { ops: Op[]; typing: string | null; at: number }[] = []
  const listeners = new Set<() => void>()

  const set = (next: Partial<State>) => {
    state = { ...state, ...next }
    listeners.forEach(l => l())
  }
  const later = (ms: number, work: () => void = run) => {
    clearTimeout(timer)
    timer = setTimeout(work, ms)
  }

  async function send(op: Op) {
    const { method, url, body } = request(op)
    const text = body === undefined ? undefined : JSON.stringify(body)
    return fetch(url, {
      method, body: text, headers: { 'Content-Type': 'application/json' },
      // Lets a save finish while the page is closing. Browsers only allow it for small requests.
      keepalive: (text?.length ?? 0) < 15_000,
    })
  }

  async function run() {
    clearTimeout(timer)
    if (busy) return
    busy = true
    let rejected = false
    while (queue.length) {
      const res = await send(queue[0]).catch(() => null)
      if (!res || res.status >= 500) {
        busy = false
        set({ sync: 'offline' })
        later(RETRY_MS)
        return
      }
      queue.shift()
      sent++
      outbox?.save(queue)
      if (!res.ok) {
        rejected = true
        const reason = await res.json().then(j => j.error as string).catch(() => 'That change was not accepted')
        set({ error: reason })
      }
    }
    busy = false
    set({ sync: 'saved' })
    if (rejected || refreshAfter) await refresh() // a rejected change disappears from the screen here
  }

  /** Loads the server's copy, then puts unsent changes back on top. */
  async function refresh() {
    if (busy) {
      refreshAfter = true
      return
    }
    refreshAfter = false
    const before = sent
    const res = await fetch('/api/map', { cache: 'no-store' }).catch(() => null)
    if (!res?.ok) {
      set({ sync: 'offline' })
      later(RETRY_MS, sync)
      return
    }
    const data = (await res.json()) as MapData
    if (busy || sent !== before) return sync() // something was saved meanwhile, so this copy is out of date
    set({ data: queue.reduce(apply, data), sync: queue.length ? 'saving' : 'saved' })
  }

  /** Send what is waiting, then pick up changes from other devices. */
  async function sync() {
    if (queue.length) await run()
    if (state.sync !== 'offline' || !queue.length) await refresh()
  }

  function enqueue(ops: Op[], delay: number) {
    let data = state.data
    if (!data) return
    for (const op of ops) {
      data = apply(data, op)
      const last = queue.at(-1)
      const inFlight = busy && queue.length === 1
      const merged = last && !inFlight ? merge(last, op) : null
      if (merged) queue[queue.length - 1] = merged
      else queue.push(op)
    }
    outbox?.save(queue)
    set({ data, sync: state.sync === 'offline' ? 'offline' : 'saving', error: null, canUndo: undos.length > 0 })
    later(delay)
  }

  return {
    get: () => state,
    subscribe: (l: () => void) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    /** Call once in the browser: picks up changes an earlier visit could not send. */
    start: async () => {
      if (outbox) return
      outbox = createOutbox()
      const left = await outbox.adopt()
      if (left.length) {
        queue = [...left, ...queue]
        outbox.save(queue)
        if (state.data) set({ data: left.reduce(apply, state.data), sync: 'saving' })
      }
      if (left.length || !state.data) await sync()
    },
    /** Applies changes as one step. Quick typing in one field also counts as one step. */
    act: (ops: Op[], { delay = 0, undoable = true }: ActOptions = {}) => {
      if (!state.data) return
      if (undoable) {
        let data = state.data
        const back: Op[] = []
        for (const op of ops) {
          back.unshift(...invert(data, op))
          data = apply(data, op)
        }
        const op = ops[0]
        const typing = !delay ? null : op.kind === 'topic.patch' ? op.id + Object.keys(op.patch) : op.kind === 'link.patch' ? op.id : null
        const last = undos.at(-1)
        if (typing && last?.typing === typing && Date.now() - last.at < TYPING_GAP_MS) last.at = Date.now()
        else if (back.length) undos = [...undos.slice(-UNDO_LIMIT + 1), { ops: back, typing, at: Date.now() }]
      }
      enqueue(ops, delay)
    },
    undo: () => {
      const step = undos.pop()
      if (step) enqueue(step.ops, 0)
    },
    /** Replaces everything on screen, after a restore. */
    replace: (data: MapData) => {
      undos = []
      sent++
      set({ data: queue.reduce(apply, data), canUndo: false })
    },
    sync,
    flush: run,
    fail: (error: string) => set({ error }),
    clearError: () => set({ error: null }),
  }
}
export type Store = ReturnType<typeof createStore>
