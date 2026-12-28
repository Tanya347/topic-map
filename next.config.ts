import type { NextConfig } from 'next'
import path from 'node:path'

const config: NextConfig = {
  serverExternalPackages: ['mongodb'],
  turbopack: { root: path.resolve('.') },
}
export default config
