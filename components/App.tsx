'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { MapEngine } from '@/lib/map/engine'
import type { Op } from '@/lib/ops'
import { createStore } from '@/lib/store'
import { buildTree } from '@/lib/tree'
import { INBOX, STATUS_LABEL, type MapData, type Point, type Status, type Topic } from '@/lib/types'
import { AddDialog } from './AddDialog'
import { Backup } from './Backup'
import { LinkDialog } from './LinkDialog'
import { MapView } from './MapView'
import { Panel } from './Panel'
import { StatusTab } from './StatusTab'
import { TopicList } from './TopicList'

const TABS = [
  ['map', 'Map'],
  ['topics', 'Topics'],
  ['exploring', 'Exploring'],
  ['revise', 'Revise'],
] as const
type Tab = (typeof TABS)[number][0]
type Toast = { text: string; undo: boolean }

export default function App({ initial }: { initial: MapData | null }) {
  const [store] = useState(() => createStore(initial))
  const { data, sync, error, canUndo } = useSyncExternalStore(store.subscribe, store.get, store.get)
  const topics = data?.topics
  const tree = useMemo(() => buildTree(topics ?? []), [topics])
  const engine = useRef<MapEngine>(null)

  const [tab, setTab] = useState<Tab>('map')
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState<{ parent: string; at: Point | null } | null>(null)
  const [choosingLink, setChoosingLink] = useState(false)
  const [linking, setLinking] = useState<string | null>(null) // the topic waiting for a tap on the map
  const [toast, setToast] = useState<Toast | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const say = useCallback((next: Toast | null) => {
    clearTimeout(toastTimer.current)
    setToast(next)
    if (next) toastTimer.current = setTimeout(() => setToast(null), 5000)
  }, [])

  /** Every change goes through here. A new change always replaces the old message, so its Undo stays true. */
  const act = useCallback((ops: Op[], message?: string, delay = 0) => {
    store.act(ops, { delay })
    say(message ? { text: message, undo: true } : null)
  }, [store, say])

  const undo = useCallback(() => {
    store.undo()
    say(null)
  }, [store, say])

  useEffect(() => {
    void store.start()
    // Coming back to the app picks up changes made on another device
    const visible = () => void (document.visibilityState === 'visible' ? store.sync() : store.flush())
    const online = () => void store.sync()
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('focus', visible)
    window.addEventListener('online', online)
    return () => {
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('focus', visible)
      window.removeEventListener('online', online)
    }
  }, [store])

  const startAdding = useCallback(() => {
    setAdding({ parent: (tab === 'map' && engine.current?.here()) || INBOX, at: null })
  }, [tab])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('dialog')) return
      if (e.key === 'Escape') {
        setLinking(null)
        setOpenId(null)
      }
      if ((e.target as HTMLElement).closest('input, textarea, select') || e.altKey) return
      const command = e.metaKey || e.ctrlKey
      if (e.key === 'n' && !command) {
        e.preventDefault()
        startAdding()
      }
      if (e.key === 'z' && command && !e.shiftKey) {
        e.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [startAdding, undo])

  const setStatus = (t: Topic, status: Status) => {
    if (t.status !== status) act([{ kind: 'topic.patch', id: t.id, patch: { status } }], `${t.title}: ${STATUS_LABEL[status].toLowerCase()}`)
  }

  const move = (id: string, parentId: string | null, at: Point | null) => {
    const t = tree.byId.get(id)
    if (!t) return
    const place = at ?? { x: null, y: null }
    if (id === INBOX || tree.parent(id) === parentId) {
      // Dropped where it already lives: only its place changes
      if (at) act([{ kind: 'topic.patch', id, patch: place }])
      return
    }
    act([{ kind: 'topic.patch', id, patch: { parentId, ...place } }],
      parentId ? `Moved to ${tree.byId.get(parentId)?.title}` : 'Moved to the top level')
  }

  const link = (from: string, to: string) => {
    setLinking(null)
    if (from === to) return
    if (data?.links.some(l => (l.from === from && l.to === to) || (l.from === to && l.to === from))) {
      say({ text: 'Those topics are already linked', undo: false })
      return
    }
    act([{ kind: 'link.create', link: { id: crypto.randomUUID(), from, to, label: '' } }],
      `Linked ${tree.byId.get(from)?.title} and ${tree.byId.get(to)?.title}`)
  }

  const show = (next: Tab) => {
    setTab(next)
    setOpenId(null)
    setLinking(null)
  }

  const open = openId ? tree.byId.get(openId) : undefined
  const count = (s: Status) => (topics ?? []).filter(t => t.status === s && !tree.isCluster(t)).length

  return (
    <>
      {data && (
        <MapView
          data={data} tree={tree} active={tab === 'map'} selected={open?.id ?? null} linking={linking} engineRef={engine}
          canUndo={canUndo} onUndo={undo}
          onSelect={setOpenId} onMove={move} onLink={link}
          onAdd={(parent, at) => setAdding({ parent: parent ?? INBOX, at })}
          onLayout={at => store.act([{ kind: 'layout', at }], { undoable: false })}
        />
      )}
      <nav aria-label="Views">
        {TABS.map(([id, label]) => {
          const n = id === 'exploring' || id === 'revise' ? count(id) : 0
          return (
            <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => show(id)}>
              {label}
              {n > 0 && <span className={`count ${id}`}>{n > 99 ? '99+' : n}</span>}
            </button>
          )
        })}
      </nav>

      {sync === 'offline' && <p className="sync" role="status">Can’t reach the database. Your changes are kept on this device and will be sent when it’s back.</p>}
      {(tab !== 'map' || !data) && (
        <main>
          {!data ? <p>Loading your topics…</p>
            : tab === 'topics' ? (
              <>
                <TopicList topics={data.topics} tree={tree} onOpen={setOpenId} />
                <Backup
                  data={data} onError={store.fail}
                  onRestored={restored => { store.replace(restored); say({ text: 'Backup restored', undo: false }) }}
                />
              </>
            )
            : tab !== 'map' && <StatusTab key={tab} tab={tab} topics={data.topics} tree={tree} onOpen={setOpenId} onStatus={setStatus} />}
        </main>
      )}

      {data && !open && !linking && <button className="add" onClick={startAdding}>+ Add topic</button>}
      {data && open && (
        <Panel
          key={open.id} topic={open} tree={tree} links={data.links}
          onChange={(patch, delay) => act([{ kind: 'topic.patch', id: open.id, patch }], undefined, delay)}
          onOpen={id => { setOpenId(id); if (tab === 'map') setTimeout(() => engine.current?.focus(id)) }}
          onClose={() => setOpenId(null)}
          onAddInside={() => setAdding({ parent: open.id, at: null })}
          onDelete={() => { act([{ kind: 'topic.delete', id: open.id }], `Deleted ${open.title}`); setOpenId(null) }}
          onLink={() => setChoosingLink(true)}
          onLabel={(id, label, delay) => act([{ kind: 'link.patch', id, label }], undefined, delay)}
          onUnlink={l => act([{ kind: 'link.delete', id: l.id }], 'Link removed')}
          onShowOnMap={tab === 'map' ? undefined : () => { setTab('map'); setTimeout(() => engine.current?.focus(open.id), 50) }}
        />
      )}

      {adding && data && (
        <AddDialog
          tree={tree} parent={adding.parent} onClose={() => setAdding(null)}
          onAdd={(title, parentId) => {
            const place = parentId === adding.parent && adding.at ? adding.at : { x: null, y: null }
            act([{ kind: 'topic.create', topic: { id: crypto.randomUUID(), title, note: '', status: 'explore', parentId, ...place } }],
              `Added to ${parentId ? tree.byId.get(parentId)?.title : 'the top level'}`)
            setAdding(null)
          }}
        />
      )}
      {choosingLink && data && open && (
        <LinkDialog
          topic={open} data={data} tree={tree} onClose={() => setChoosingLink(false)}
          onPick={id => { link(open.id, id); setChoosingLink(false) }}
          onPickOnMap={() => { setChoosingLink(false); setTab('map'); setOpenId(null); setLinking(open.id); say(null) }}
        />
      )}
      {linking && (
        <div className="linking" role="status">
          <span>Tap a topic to link to {tree.byId.get(linking)?.title}</span>
          <button onClick={() => setLinking(null)}>Cancel</button>
        </div>
      )}
      {(error || toast) && (
        <div className="toast" role="status">
          <span>{error ?? toast?.text}</span>
          {error ? <button onClick={store.clearError}>Close</button> : toast?.undo && <button onClick={undo}>Undo</button>}
        </div>
      )}
    </>
  )
}
