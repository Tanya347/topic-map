import { createTopic } from '@/lib/data'
import { readJson, respond } from '@/lib/http'

export const POST = (req: Request) => respond(async () => createTopic(await readJson(req)))
