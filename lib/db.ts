import 'server-only'
import { MongoClient, type Collection } from 'mongodb'
import { INBOX, type Status } from './types.ts'

export type TopicDoc = {
  _id: string
  title: string
  note: string
  status: Status
  parentId: string | null
  x?: number | null
  y?: number | null
  createdAt: Date
  updatedAt: Date
}
/** `pair` is the two topic ids in order, so the same two topics can only be linked once. */
export type LinkDoc = { _id: string; from: string; to: string; pair: string; label: string }
export type Collections = { topics: Collection<TopicDoc>; links: Collection<LinkDoc> }

// Kept on globalThis so hot reloads and warm serverless calls reuse one connection
const store = globalThis as typeof globalThis & { topicMapDb?: Promise<Collections> }

async function connect(): Promise<Collections> {
  const uri = process.env.MONGODB_URI
  if (!uri) throw new Error('MONGODB_URI is not set. See .env.example.')
  const client = await new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 6000 }).connect()
  const db = client.db(process.env.MONGODB_DB || 'topicmap')
  const topics = db.collection<TopicDoc>('topics')
  const links = db.collection<LinkDoc>('links')
  const now = new Date()
  await Promise.all([
    topics.createIndex({ parentId: 1 }),
    links.createIndex({ pair: 1 }, { unique: true }),
    topics.updateOne(
      { _id: INBOX },
      { $setOnInsert: { title: 'Inbox', note: '', status: 'explore', parentId: null, x: null, y: null, createdAt: now, updatedAt: now } },
      { upsert: true },
    ),
  ])
  return { topics, links }
}

export function collections() {
  store.topicMapDb ??= connect().catch(err => {
    store.topicMapDb = undefined // let the next request try again
    throw err
  })
  return store.topicMapDb
}
