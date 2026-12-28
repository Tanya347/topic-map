import App from '@/components/App'
import { loadMap } from '@/lib/data'

export const dynamic = 'force-dynamic'

export default async function Page() {
  // On failure the page still opens, and the browser keeps retrying
  const data = await loadMap().catch(err => {
    console.error(err)
    return null
  })
  return <App initial={data} />
}
