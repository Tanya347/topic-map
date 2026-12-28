'use client'

import { useState } from 'react'
import type { Tree } from '@/lib/tree'
import { INBOX, NOTE_MAX, STATUSES, STATUS_LABEL, LABEL_MAX, TITLE_MAX, type Link, type Topic, type TopicPatch } from '@/lib/types'
import { ClusterOptions } from './ClusterOptions'
import { linksIn } from './NoteText'
import { Dot } from './Dot'

const TYPING_DELAY = 500

type Props = {
  topic: Topic
  tree: Tree
  links: Link[]
  onChange: (patch: TopicPatch, delay?: number) => void
  onOpen: (id: string) => void
  onClose: () => void
  onAddInside: () => void
  onDelete: () => void
  onLink: () => void
  onLabel: (linkId: string, label: string, delay: number) => void
  onUnlink: (link: Link) => void
  onShowOnMap?: () => void
}

export function Panel({ topic, tree, links, onChange, onOpen, onClose, onAddInside, onDelete, onLink, onLabel, onUnlink, onShowOnMap }: Props) {
  // While the title is being edited it may be empty, which is never saved
  const [title, setTitle] = useState<string | null>(null)
  const inbox = topic.id === INBOX
  const inside = tree.children(topic.id)
  const linked = links.flatMap(link => {
    const other = tree.byId.get(link.from === topic.id ? link.to : link.to === topic.id ? link.from : '')
    return other ? [{ link, other }] : []
  })

  return (
    <aside aria-label="Topic details">
      <div className="top"><p>{tree.path(topic)}</p><button onClick={onClose}>Close</button></div>
      <label>Title
        <input
          className="title" value={title ?? topic.title} maxLength={TITLE_MAX} readOnly={inbox}
          onChange={e => {
            setTitle(e.target.value)
            const clean = e.target.value.trim()
            if (clean && clean !== topic.title) onChange({ title: clean }, TYPING_DELAY)
          }}
          onBlur={() => setTitle(null)}
        />
      </label>
      {!tree.isCluster(topic) && (
        <div role="group" aria-label="Status" className="statuses">
          {STATUSES.map(s => (
            <button key={s} aria-pressed={topic.status === s} onClick={() => topic.status !== s && onChange({ status: s })}>{STATUS_LABEL[s]}</button>
          ))}
        </div>
      )}
      <label>Note
        <textarea value={topic.note} maxLength={NOTE_MAX} placeholder="A short description or a link" onChange={e => onChange({ note: e.target.value }, TYPING_DELAY)} />
      </label>
      {linksIn(topic.note).map(url => <a key={url} href={url} target="_blank" rel="noopener noreferrer">{url}</a>)}
      <div className="linked">
        <span>Linked topics</span>
        {linked.map(({ link, other }) => (
          <div key={link.id}>
            <button onClick={() => onOpen(other.id)}>{other.title}</button>
            <button aria-label={`Remove link to ${other.title}`} onClick={() => onUnlink(link)}>×</button>
            <input
              value={link.label} maxLength={LABEL_MAX} placeholder="How are they related?" aria-label={`How ${other.title} is related`}
              onChange={e => onLabel(link.id, e.target.value, TYPING_DELAY)}
            />
          </div>
        ))}
        <button onClick={onLink}>Link to another topic</button>
      </div>
      {!inbox && (
        <label>Cluster
          <select value={topic.parentId ?? ''} onChange={e => onChange({ parentId: e.target.value || null, x: null, y: null })}>
            <option value="">Top level</option>
            <ClusterOptions tree={tree} include={topic.parentId} exclude={topic.id} />
          </select>
        </label>
      )}
      {inside.length > 0 && (
        <div className="inside">
          <span>Inside this cluster</span>
          {inside.map(t => (
            <button key={t.id} onClick={() => onOpen(t.id)}>{!tree.isCluster(t) && <Dot status={t.status} />}{t.title}</button>
          ))}
        </div>
      )}
      <button onClick={onAddInside}>Add topic inside</button>
      {onShowOnMap && <button onClick={onShowOnMap}>Show on map</button>}
      {!inbox && <button className="del" onClick={onDelete}>Delete topic</button>}
    </aside>
  )
}
