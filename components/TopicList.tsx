'use client'

import { useState } from 'react'
import type { Tree } from '@/lib/tree'
import { STATUSES, STATUS_LABEL, type Status, type Topic } from '@/lib/types'
import { Dot } from './Dot'

type Props = { topics: Topic[]; tree: Tree; onOpen: (id: string) => void }

export function TopicList({ topics, tree, onOpen }: Props) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Status | 'all'>('all')
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())

  const q = query.trim().toLowerCase()
  const flat = q !== '' || filter !== 'all'
  const matches = topics
    .filter(t => (filter === 'all' || (!tree.isCluster(t) && t.status === filter)) && `${t.title} ${t.note}`.toLowerCase().includes(q))
    .sort((a, b) => a.title.localeCompare(b.title))

  const toggle = (id: string) => setClosed(old => {
    const next = new Set(old)
    if (!next.delete(id)) next.add(id)
    return next
  })

  const branch = (parent: string | null) => (
    <ul>
      {tree.children(parent).map(t => {
        const cluster = tree.isCluster(t)
        const isOpen = !closed.has(t.id)
        const n = tree.children(t.id).length
        return (
          <li key={t.id} className={parent === null ? `top tint${tree.tint(t.id)}` : undefined}>
            <div className="line">
              {cluster && (
                <button className="fold" aria-expanded={isOpen} aria-label={`${isOpen ? 'Close' : 'Open'} ${t.title}`} onClick={() => toggle(t.id)}>
                  <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.500 6 7.500 9 4.500" /></svg>
                </button>
              )}
              <button className="topic" onClick={() => onOpen(t.id)}>
                {!cluster && <Dot status={t.status} />}
                <span className={cluster ? 'cluster' : undefined}>{t.title}</span>
                {cluster && <small>{n}</small>}
              </button>
            </div>
            {cluster && isOpen && n > 0 && branch(t.id)}
          </li>
        )
      })}
    </ul>
  )

  return (
    <>
      <h1>Topics</h1>
      <input type="search" placeholder="Search titles and notes" aria-label="Search titles and notes" value={query} onChange={e => setQuery(e.target.value)} />
      <div className="chips">
        {(['all', ...STATUSES] as const).map(s => (
          <button key={s} aria-pressed={filter === s} onClick={() => setFilter(s)}>{s === 'all' ? 'All' : STATUS_LABEL[s]}</button>
        ))}
      </div>
      {!flat ? <div className="tree">{branch(null)}</div>
        : matches.length === 0 ? <p>No topics match. Try another search or filter.</p>
        : matches.map(t => (
          <button key={t.id} className="item" onClick={() => onOpen(t.id)}>
            {!tree.isCluster(t) && <Dot status={t.status} />}
            <span><b>{t.title}</b><small>{tree.path(t)}</small></span>
          </button>
        ))}
      {!flat && topics.length === 1 && <p>Nothing here yet. Add the first thing you want to learn about.</p>}
    </>
  )
}
