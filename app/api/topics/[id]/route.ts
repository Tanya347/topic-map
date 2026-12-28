import { deleteTopic, updateTopic } from '@/lib/data'
import { readJson, respond } from '@/lib/http'

type Context = { params: Promise<{ id: string }> }

export const PATCH = (req: Request, { params }: Context) =>
  respond(async () => updateTopic((await params).id, await readJson(req)))
export const DELETE = (_req: Request, { params }: Context) =>
  respond(async () => deleteTopic((await params).id))
