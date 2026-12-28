import 'server-only'
import { collections, type LinkDoc, type TopicDoc } from './db.ts'
import { RequestError, parseBackup, parseId, parseLabel, parseLayout, parseLink, parseTopicPatch } from './parse.ts'
import { INBOX, type Link, type MapData, type Topic } from './types.ts'

// These protect the free database, since anyone with the address can add things
const MAX_TOPICS = 5000
const MAX_LINKS = 20000

const toTopic = (d: TopicDoc): Topic => ({
  id: d._id, title: d.title, note: d.note, status: d.status, parentId: d.parentId, x: d.x ?? null, y: d.y ?? null,
})
const toLink = (d: LinkDoc): Link => ({ id: d._id, from: d.from, to: d.to, label: d.label })
const pairOf = (l: Link) => [l.from, l.to].sort().join(' ')

/** Checks that the cluster exists and that moving `id` there would not put it inside itself. */
async function checkParent(id: string, parentId: string | null) {
  const { topics } = await collections()
  const seen = new Set<string>()
  for (let p = parentId; p !== null; ) {
    if (p === id) throw new RequestError(400, 'A topic cannot be moved inside itself')
    if (seen.has(p)) break
    seen.add(p)
    const doc: TopicDoc | null = await topics.findOne({ _id: p })
    if (!doc) {
      if (p === parentId) throw new RequestError(400, 'That cluster no longer exists')
      break
    }
    p = doc.parentId
  }
}

export async function loadMap(): Promise<MapData> {
  const { topics, links } = await collections()
  const [t, l] = await Promise.all([topics.find().sort({ createdAt: 1, _id: 1 }).toArray(), links.find().toArray()])
  return { topics: t.map(toTopic), links: l.map(toLink) }
}

export async function createTopic(body: unknown): Promise<Topic> {
  const { topics } = await collections()
  const patch = parseTopicPatch(body)
  const id = parseId((body as { id?: unknown }).id)
  if (!patch.title) throw new RequestError(400, 'A topic needs a title')

  // The browser picks the id, so sending the same topic twice adds it once
  const existing = await topics.findOne({ _id: id })
  if (existing) return toTopic(existing)
  if (await topics.estimatedDocumentCount() >= MAX_TOPICS) throw new RequestError(400, `The map is full (${MAX_TOPICS} topics)`)

  const parentId = patch.parentId === undefined ? INBOX : patch.parentId
  await checkParent(id, parentId)
  const now = new Date()
  const doc: TopicDoc = {
    _id: id, title: patch.title, note: patch.note ?? '', status: patch.status ?? 'explore', parentId,
    x: patch.x ?? null, y: patch.y ?? null, createdAt: now, updatedAt: now,
  }
  await topics.updateOne({ _id: id }, { $setOnInsert: doc }, { upsert: true })
  return toTopic(doc)
}

export async function updateTopic(id: string, body: unknown): Promise<Topic> {
  const { topics } = await collections()
  const patch = parseTopicPatch(body)
  if (id === INBOX && ('title' in patch || 'parentId' in patch)) throw new RequestError(400, 'The Inbox cannot be renamed or moved')
  if (patch.parentId !== undefined) await checkParent(id, patch.parentId)
  const doc = await topics.findOneAndUpdate({ _id: id }, { $set: { ...patch, updatedAt: new Date() } }, { returnDocument: 'after' })
  if (!doc) throw new RequestError(404, 'That topic no longer exists')
  return toTopic(doc)
}

/** Topics inside a deleted cluster move up one level instead of being deleted with it. */
export async function deleteTopic(id: string) {
  if (id === INBOX) throw new RequestError(400, 'The Inbox cannot be deleted')
  const { topics, links } = await collections()
  const doc = await topics.findOne({ _id: id })
  if (!doc) return
  await topics.updateMany({ parentId: id }, { $set: { parentId: doc.parentId, x: null, y: null, updatedAt: new Date() } })
  await links.deleteMany({ $or: [{ from: id }, { to: id }] })
  await topics.deleteOne({ _id: id })
}

export async function saveLayout(body: unknown) {
  const places = parseLayout(body)
  if (!places.length) return
  const { topics } = await collections()
  await topics.bulkWrite(places.map(([_id, at]) => ({ updateOne: { filter: { _id }, update: { $set: at } } })), { ordered: false })
}

export async function createLink(body: unknown): Promise<Link> {
  const { topics, links } = await collections()
  const link = parseLink(body)
  const pair = pairOf(link)
  if (await topics.countDocuments({ _id: { $in: [link.from, link.to] } }) < 2) throw new RequestError(400, 'One of those topics no longer exists')
  const existing = await links.findOne({ pair })
  if (existing) {
    if (existing._id === link.id) return toLink(existing)
    throw new RequestError(400, 'Those topics are already linked')
  }
  if (await links.estimatedDocumentCount() >= MAX_LINKS) throw new RequestError(400, `The map is full (${MAX_LINKS} links)`)
  await links.updateOne({ pair }, { $setOnInsert: { _id: link.id, from: link.from, to: link.to, label: link.label } }, { upsert: true })
  return link
}

export async function updateLink(id: string, body: unknown): Promise<Link> {
  const { links } = await collections()
  const doc = await links.findOneAndUpdate({ _id: id }, { $set: { label: parseLabel(body) } }, { returnDocument: 'after' })
  if (!doc) throw new RequestError(404, 'That link no longer exists')
  return toLink(doc)
}

export async function deleteLink(id: string) {
  const { links } = await collections()
  await links.deleteOne({ _id: id })
}

/** Puts back everything in a backup. Topics that are not in it stay as they are. */
export async function restore(body: unknown): Promise<MapData> {
  const backup = parseBackup(body)
  if (backup.topics.length > MAX_TOPICS || backup.links.length > MAX_LINKS) throw new RequestError(400, 'That backup is too large')
  const { topics, links } = await collections()
  const start = Date.now()
  const now = new Date(start)
  if (backup.topics.length) {
    await topics.bulkWrite(backup.topics.map(({ id, ...t }, i) => ({
      updateOne: {
        filter: { _id: id },
        update: {
          $set: { ...t, ...(id === INBOX && { title: 'Inbox', parentId: null }), updatedAt: now },
          $setOnInsert: { createdAt: new Date(start + i) }, // keeps the backup's order
        },
        upsert: true,
      },
    })))
  }
  if (backup.links.length) {
    await links.bulkWrite(backup.links.map(l => ({
      updateOne: {
        filter: { pair: pairOf(l) },
        update: { $set: { from: l.from, to: l.to, label: l.label }, $setOnInsert: { _id: l.id } },
        upsert: true,
      },
    })))
  }
  return loadMap()
}
