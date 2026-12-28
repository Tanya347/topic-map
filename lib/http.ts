import 'server-only'
import { RequestError } from './parse.ts'

export async function readJson(req: Request, maxLength = 50_000): Promise<unknown> {
  const text = await req.text()
  if (text.length > maxLength) throw new RequestError(413, 'That is too large to save')
  try {
    return JSON.parse(text)
  } catch {
    throw new RequestError(400, 'Could not read the request')
  }
}

export async function respond(work: () => Promise<unknown>): Promise<Response> {
  const headers = { 'Cache-Control': 'no-store' }
  try {
    return Response.json((await work()) ?? {}, { headers })
  } catch (err) {
    if (err instanceof RequestError) return Response.json({ error: err.message }, { status: err.status, headers })
    console.error(err)
    return Response.json({ error: 'The database could not be reached' }, { status: 503, headers })
  }
}
