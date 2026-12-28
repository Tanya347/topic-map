// Runs the app against a local MongoDB, so no Atlas account is needed. Data is kept in .data/
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { MongoMemoryServer } from 'mongodb-memory-server'

const dbPath = new URL('../.data', import.meta.url).pathname
mkdirSync(dbPath, { recursive: true })
const db = await MongoMemoryServer.create({ instance: { dbPath, storageEngine: 'wiredTiger' } })
const app = spawn('npx', ['next', 'dev', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, MONGODB_URI: db.getUri(), MONGODB_DB: 'topicmap' },
})
let closing = false
const stop = async () => {
  if (closing) return
  closing = true
  app.kill()
  await db.stop({ doCleanup: false })
  process.exit()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
app.on('exit', stop)
