'use client'

import type { Tree } from '@/lib/tree'
import type { Status, Topic } from '@/lib/types'
import { Dot } from './Dot'
import { NoteText } from './NoteText'

const TEXT = {
  exploring: { title: 'Currently exploring', empty: 'You aren’t exploring anything right now. Start a topic from below, or from Revise.' },
  revise: { title: 'To revise', empty: 'Nothing to revise. Mark a topic “Revise” and it will show up here.' },
}

type Props = {
  tab: 'exploring' | 'revise'
  topics: Topic[]
  tree: Tree
  onOpen: (id: string) => void
  onStatus: (t: Topic, s: Status) => void
}

export function StatusTab({ tab, topics, tree, onOpen, onStatus }: Props) {
  const plain = topics.filter(t => !tree.isCluster(t))
  const shown = plain.filter(t => t.status === tab)
  const next = tab === 'exploring' ? plain.filter(t => t.status === 'explore').slice(0, 5) : []

  return (
    <>
      <h1>{TEXT[tab].title}</h1>
      {shown.length === 0 && <p>{TEXT[tab].empty}</p>}
      {shown.map(t => (
        <article key={t.id}>
          <button className="open" onClick={() => onOpen(t.id)}><b>{t.title}</b><small>{tree.path(t)}</small></button>
          {t.note && <NoteText text={t.note} />}
          <div className="row">
            {tab === 'exploring' ? (
              <>
                <button onClick={() => onStatus(t, 'revise')}>Revise later</button>
                <button className="go" onClick={() => onStatus(t, 'explored')}>Explored</button>
              </>
            ) : <button className="go" onClick={() => onStatus(t, 'exploring')}>Move to exploring</button>}
          </div>
        </article>
      ))}
      {next.length > 0 && <h2>Up next</h2>}
      {next.map(t => (
        <div className="next" key={t.id}>
          <button className="item" onClick={() => onOpen(t.id)}><Dot status={t.status} /><span><b>{t.title}</b><small>{tree.path(t)}</small></span></button>
          <button aria-label={`Start ${t.title}`} onClick={() => onStatus(t, 'exploring')}>Start</button>
        </div>
      ))}
    </>
  )
}
