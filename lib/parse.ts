import { LABEL_MAX, NOTE_MAX, STATUSES, TITLE_MAX, type Link, type MapData, type Point, type Status, type Topic, type TopicPatch } from './types.ts'

/** A problem with the request, safe to show to the user. */
export class RequestError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const ID = /^[A-Za-z0-9-]{1,64}$/
type Fields = Record<string, unknown>

const fields = (body: unknown): Fields => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RequestError(400, 'Nothing to save')
  return body as Fields
}
export const parseId = (value: unknown, name = 'id'): string => {
  if (typeof value !== 'string' || !ID.test(value)) throw new RequestError(400, `Missing ${name}`)
  return value
}
const isPlace = (v: unknown): v is number => typeof v === 'number' && Math.abs(v) < 1e7 // also refuses NaN

export function parseTopicPatch(body: unknown): TopicPatch {
  const b = fields(body)
  const out: TopicPatch = {}
  if ('title' in b) {
    const title = typeof b.title === 'string' ? b.title.trim() : ''
    if (!title || title.length > TITLE_MAX) throw new RequestError(400, `A title needs 1 to ${TITLE_MAX} characters`)
    out.title = title
  }
  if ('note' in b) {
    if (typeof b.note !== 'string' || b.note.length > NOTE_MAX) throw new RequestError(400, `Notes can have up to ${NOTE_MAX} characters`)
    out.note = b.note
  }
  if ('status' in b) {
    if (!STATUSES.includes(b.status as Status)) throw new RequestError(400, 'Unknown status')
    out.status = b.status as Status
  }
  if ('parentId' in b) out.parentId = b.parentId === null ? null : parseId(b.parentId, 'cluster')
  for (const axis of ['x', 'y'] as const) {
    if (!(axis in b)) continue
    if (b[axis] !== null && !isPlace(b[axis])) throw new RequestError(400, 'That place is not on the map')
    out[axis] = b[axis] as number | null
  }
  return out
}

export function parseLabel(body: unknown): string {
  const { label = '' } = fields(body)
  if (typeof label !== 'string' || label.length > LABEL_MAX) throw new RequestError(400, `Labels can have up to ${LABEL_MAX} characters`)
  return label
}

export function parseLink(body: unknown): Link {
  const b = fields(body)
  const link = { id: parseId(b.id), from: parseId(b.from, 'topic'), to: parseId(b.to, 'topic'), label: parseLabel(b) }
  if (link.from === link.to) throw new RequestError(400, 'A topic cannot be linked to itself')
  return link
}

export function parseLayout(body: unknown): [string, Point][] {
  return Object.entries(fields(body)).map(([id, at]) => {
    const { x, y } = fields(at)
    if (!isPlace(x) || !isPlace(y)) throw new RequestError(400, 'That place is not on the map')
    return [parseId(id), { x, y }]
  })
}

/** Checks a whole backup before any of it is written. */
export function parseBackup(body: unknown): MapData {
  const b = fields(body)
  if (!Array.isArray(b.topics) || !Array.isArray(b.links)) throw new RequestError(400, 'That file is not a topic map backup')
  const topics = b.topics.map((t): Topic => {
    const p = parseTopicPatch(t)
    if (!p.title) throw new RequestError(400, 'A topic in that file has no title')
    return { id: parseId((t as Fields).id), title: p.title, note: p.note ?? '', status: p.status ?? 'explore', parentId: p.parentId ?? null, x: p.x ?? null, y: p.y ?? null }
  })
  const ids = new Set(topics.map(t => t.id))
  if (ids.size !== topics.length) throw new RequestError(400, 'That file lists a topic twice')
  for (const t of topics) if (t.parentId !== null && !ids.has(t.parentId)) t.parentId = null
  const links = b.links.map(parseLink).filter(l => ids.has(l.from) && ids.has(l.to))
  return { topics, links }
}
