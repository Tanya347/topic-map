import { saveLayout } from '@/lib/data'
import { readJson, respond } from '@/lib/http'

export const PATCH = (req: Request) => respond(async () => saveLayout(await readJson(req, 1_000_000)))
