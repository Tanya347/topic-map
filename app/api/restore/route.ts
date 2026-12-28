import { restore } from '@/lib/data'
import { readJson, respond } from '@/lib/http'

// Vercel refuses request bodies over 4.5 MB
export const POST = (req: Request) => respond(async () => restore(await readJson(req, 4_000_000)))
