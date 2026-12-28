'use client'

import { useEffect, useRef, useState } from 'react'
import type { Tree } from '@/lib/tree'
import type { MapData, Topic } from '@/lib/types'

type Props = { topic: Topic; data: MapData; tree: Tree; onPick: (id: string) => void; onPickOnMap: () => void; onClose: () => void }

const SHOWN = 30

export function LinkDialog({ topic, data, tree, onPick, onPickOnMap, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])

  const taken = new Set([topic.id, ...data.links.flatMap(l => (l.from === topic.id ? [l.to] : l.to === topic.id ? [l.from] : []))])
  const q = query.trim().toLowerCase()
  const found = data.topics
    .filter(t => !taken.has(t.id) && t.title.toLowerCase().includes(q))
    .sort((a, b) => a.title.localeCompare(b.title))

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="link-heading">
      <h2 id="link-heading">Link {topic.title} to…</h2>
      <input autoFocus type="search" placeholder="Search topics" aria-label="Search topics" value={query} onChange={e => setQuery(e.target.value)} />
      <div className="picks">
        {found.slice(0, SHOWN).map(t => (
          <button key={t.id} className="item" onClick={() => onPick(t.id)}><span><b>{t.title}</b><small>{tree.path(t)}</small></span></button>
        ))}
        {found.length === 0 && <p>No other topics match.</p>}
        {found.length > SHOWN && <p>{found.length - SHOWN} more. Search to find them.</p>}
      </div>
      <div className="row">
        <button onClick={onClose}>Cancel</button>
        <button onClick={onPickOnMap}>Pick on the map</button>
      </div>
    </dialog>
  )
}
