import { loadMap } from '@/lib/data'
import { respond } from '@/lib/http'

export const dynamic = 'force-dynamic'
export const GET = () => respond(loadMap)
