import type { Metadata, Viewport } from 'next'
import { Nunito } from 'next/font/google'
import './globals.css'

const nunito = Nunito({ subsets: ['latin'], display: 'swap' })

export const metadata: Metadata = {
  title: 'Topic map',
  description: 'Everything I am learning, and what comes next',
  appleWebApp: { capable: true, title: 'Topic map', statusBarStyle: 'default' },
  robots: { index: false, follow: false }, // there is no login, so stay out of search results
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#fdf3f9' }

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={nunito.className}>{children}</body>
    </html>
  )
}
