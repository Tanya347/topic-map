import { createLink } from '@/lib/data'
import { readJson, respond } from '@/lib/http'

export const POST = (req: Request) => respond(async () => createLink(await readJson(req)))
