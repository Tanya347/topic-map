import type { Op } from './ops.ts'

const PREFIX = 'topic-map-unsent:'

/**
 * Keeps unsent changes in the browser, so they survive closing the app without signal.
 * Every open page has its own entry and holds a lock on it. An entry nobody holds was
 * left by a closed page, and the next page to open takes it over.
 */
export function createOutbox() {
  const key = PREFIX + crypto.getRandomValues(new Uint32Array(2)).join('-')
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (locks) void locks.request(key, () => new Promise(() => {})).catch(() => {})

  return {
    save(queue: Op[]) {
      try {
        if (queue.length) localStorage.setItem(key, JSON.stringify(queue))
        else localStorage.removeItem(key)
      } catch { /* storage is full or blocked: changes still wait in memory */ }
    },
    async adopt(): Promise<Op[]> {
      const found: Op[] = []
      try {
        for (const other of Object.keys(localStorage).filter(k => k.startsWith(PREFIX) && k !== key)) {
          const take = () => {
            found.push(...(JSON.parse(localStorage.getItem(other) ?? '[]') as Op[]))
            localStorage.removeItem(other)
          }
          if (locks) await locks.request(other, { ifAvailable: true }, lock => { if (lock) take() })
          else take()
        }
      } catch { /* unreadable entry */ }
      return found
    },
  }
}
