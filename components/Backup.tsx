'use client'

import { useRef, useState } from 'react'
import type { MapData } from '@/lib/types'

type Props = { data: MapData; onRestored: (data: MapData) => void; onError: (message: string) => void }

export function Backup({ data, onRestored, onError }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const download = () => {
    const now = new Date()
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `topic-map-${date}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  const restore = async (picked: File) => {
    setBusy(true)
    try {
      const res = await fetch('/api/restore', { method: 'POST', body: await picked.text() })
      const body = await res.json()
      if (res.ok) onRestored(body as MapData)
      else onError(body.error)
    } catch {
      onError('The backup could not be restored. Check your connection and try again.')
    }
    setBusy(false)
  }

  return (
    <section className="backup">
      <h2>Backup</h2>
      <p>Restoring puts back everything in the file. Topics added since then stay.</p>
      <div className="row">
        <button onClick={download}>Download backup</button>
        <button disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Restoring…' : 'Restore a backup'}</button>
      </div>
      <input
        ref={file} hidden type="file" accept=".json,application/json" aria-label="Backup file"
        onChange={e => {
          const picked = e.target.files?.[0]
          e.target.value = ''
          if (picked) void restore(picked)
        }}
      />
    </section>
  )
}
