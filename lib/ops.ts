import type { Link, MapData, Point, Topic, TopicPatch } from './types.ts'

/** Every change to the map. The same list is applied on screen, sent to the server and reversed by undo. */
export type Op =
  | { kind: 'topic.create'; topic: Topic }
  | { kind: 'topic.patch'; id: string; patch: TopicPatch }
  | { kind: 'topic.delete'; id: string }
  | { kind: 'link.create'; link: Link }
  | { kind: 'link.patch'; id: string; label: string }
  | { kind: 'link.delete'; id: string }
  | { kind: 'layout'; at: Record<string, Point> }

export function apply(data: MapData, op: Op): MapData {
  const { topics, links } = data
  switch (op.kind) {
    case 'topic.create':
      return topics.some(t => t.id === op.topic.id) ? data : { links, topics: [...topics, op.topic] }
    case 'topic.patch':
      return { links, topics: topics.map(t => (t.id === op.id ? { ...t, ...op.patch } : t)) }
    case 'topic.delete': {
      const parentId = topics.find(t => t.id === op.id)?.parentId ?? null
      return {
        topics: topics.filter(t => t.id !== op.id).map(t => (t.parentId === op.id ? { ...t, parentId, x: null, y: null } : t)),
        links: links.filter(l => l.from !== op.id && l.to !== op.id),
      }
    }
    case 'link.create':
      return links.some(l => l.id === op.link.id) ? data : { topics, links: [...links, op.link] }
    case 'link.patch':
      return { topics, links: links.map(l => (l.id === op.id ? { ...l, label: op.label } : l)) }
    case 'link.delete':
      return { topics, links: links.filter(l => l.id !== op.id) }
    case 'layout':
      return { links, topics: topics.map(t => (Object.hasOwn(op.at, t.id) ? { ...t, ...op.at[t.id] } : t)) }
  }
}

/** The changes that undo `op`, given the map as it was before it. */
export function invert(data: MapData, op: Op): Op[] {
  switch (op.kind) {
    case 'topic.create':
      return [{ kind: 'topic.delete', id: op.topic.id }]
    case 'topic.patch': {
      const t = data.topics.find(t => t.id === op.id)
      if (!t) return []
      const patch = Object.fromEntries(Object.keys(op.patch).map(k => [k, t[k as keyof Topic]])) as TopicPatch
      return [{ kind: 'topic.patch', id: op.id, patch }]
    }
    case 'topic.delete': {
      const topic = data.topics.find(t => t.id === op.id)
      if (!topic) return []
      return [
        { kind: 'topic.create', topic },
        ...data.topics.filter(t => t.parentId === op.id)
          .map((t): Op => ({ kind: 'topic.patch', id: t.id, patch: { parentId: op.id, x: t.x, y: t.y } })),
        ...data.links.filter(l => l.from === op.id || l.to === op.id).map((link): Op => ({ kind: 'link.create', link })),
      ]
    }
    case 'link.create':
      return [{ kind: 'link.delete', id: op.link.id }]
    case 'link.patch': {
      const l = data.links.find(l => l.id === op.id)
      return l ? [{ kind: 'link.patch', id: l.id, label: l.label }] : []
    }
    case 'link.delete': {
      const link = data.links.find(l => l.id === op.id)
      return link ? [{ kind: 'link.create', link }] : []
    }
    case 'layout':
      return [] // tidying is not something the user did
  }
}

/** Combines a change with the one waiting before it, so typing becomes one save. */
export function merge(a: Op, b: Op): Op | null {
  if (a.kind === 'topic.patch' && b.kind === 'topic.patch' && a.id === b.id) return { ...a, patch: { ...a.patch, ...b.patch } }
  if (a.kind === 'link.patch' && b.kind === 'link.patch' && a.id === b.id) return b
  if (a.kind === 'layout' && b.kind === 'layout') return { kind: 'layout', at: { ...a.at, ...b.at } }
  return null
}

export function request(op: Op): { method: string; url: string; body?: unknown } {
  switch (op.kind) {
    case 'topic.create': return { method: 'POST', url: '/api/topics', body: op.topic }
    case 'topic.patch': return { method: 'PATCH', url: `/api/topics/${op.id}`, body: op.patch }
    case 'topic.delete': return { method: 'DELETE', url: `/api/topics/${op.id}` }
    case 'link.create': return { method: 'POST', url: '/api/links', body: op.link }
    case 'link.patch': return { method: 'PATCH', url: `/api/links/${op.id}`, body: { label: op.label } }
    case 'link.delete': return { method: 'DELETE', url: `/api/links/${op.id}` }
    case 'layout': return { method: 'PATCH', url: '/api/layout', body: op.at }
  }
}
