import { INBOX, type Topic } from './types.ts'

export type Tree = {
  byId: Map<string, Topic>
  /** Sorted by name, with the Inbox first */
  children: (id: string | null) => Topic[]
  parent: (id: string) => string | null
  isCluster: (t: Topic) => boolean
  path: (t: Topic) => string
  isUnder: (id: string, ancestor: string) => boolean
  /** Which of the six pastel colours the topic's top-level cluster uses */
  tint: (id: string) => number
}

/**
 * Each topic's parent, with broken ones replaced by null so that nothing is ever hidden:
 * the parent may be missing, or two devices may have moved two clusters into each other.
 */
function safeParents(topics: Topic[], byId: Map<string, Topic>) {
  const parents = new Map(topics.map(t => [t.id, t.parentId !== null && byId.has(t.parentId) ? t.parentId : null]))
  const checked = new Set<string>()
  for (const t of topics) {
    const trail = new Set<string>()
    for (let id: string | null = t.id; id !== null && !checked.has(id); id = parents.get(id) ?? null) {
      trail.add(id)
      const next = parents.get(id) ?? null
      if (next !== null && trail.has(next)) parents.set(id, null)
    }
    trail.forEach(id => checked.add(id))
  }
  return parents
}

export function buildTree(topics: Topic[]): Tree {
  const byId = new Map(topics.map(t => [t.id, t]))
  const parents = safeParents(topics, byId)
  const parent = (id: string) => parents.get(id) ?? null
  const kids = new Map<string | null, Topic[]>()
  for (const t of topics) {
    const list = kids.get(parent(t.id))
    if (list) list.push(t)
    else kids.set(parent(t.id), [t])
  }
  const tints = new Map((kids.get(null) ?? []).map((t, i) => [t.id, i % 6]))
  for (const list of kids.values()) {
    list.sort((a, b) => Number(b.id === INBOX) - Number(a.id === INBOX) || a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1))
  }
  const ancestors = (id: string) => {
    const out: Topic[] = []
    for (let p = parent(id); p !== null; p = parent(p)) out.unshift(byId.get(p)!)
    return out
  }
  return {
    byId,
    parent,
    children: id => kids.get(id) ?? [],
    isCluster: t => t.id === INBOX || kids.has(t.id),
    path: t => ancestors(t.id).map(a => a.title).join(' › ') || 'Top level',
    isUnder: (id, ancestor) => id === ancestor || ancestors(id).some(a => a.id === ancestor),
    tint: id => tints.get(ancestors(id)[0]?.id ?? id) ?? 0,
  }
}
