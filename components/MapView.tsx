'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createMap, type MapEngine, type MapEvents } from '@/lib/map/engine'
import { arrange } from '@/lib/map/layout'
import type { Tree } from '@/lib/tree'
import { STATUSES, STATUS_LABEL, type MapData, type Point } from '@/lib/types'
import { Dot } from './Dot'

type Props = Omit<MapEvents, 'onCrumbs'> & {
  data: MapData
  tree: Tree
  active: boolean
  selected: string | null
  linking: string | null
  canUndo: boolean
  onUndo: () => void
  onLayout: (at: Record<string, Point>) => void
  engineRef: React.RefObject<MapEngine | null>
}

export function MapView({ data, tree, active, selected, linking, canUndo, onUndo, onLayout, engineRef, ...events }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const latest = useRef({ ...events, onLayout })
  useEffect(() => { latest.current = { ...events, onLayout } })
  const [crumbs, setCrumbs] = useState<string[]>([])
  const layout = useMemo(() => arrange(data.topics, tree), [data.topics, tree])

  useEffect(() => {
    const engine = createMap(canvas.current!, {
      onSelect: id => latest.current.onSelect(id),
      onMove: (...a) => latest.current.onMove(...a),
      onLink: (...a) => latest.current.onLink(...a),
      onAdd: (...a) => latest.current.onAdd(...a),
      onCrumbs: setCrumbs,
    })
    engineRef.current = engine
    Object.assign(canvas.current!, { engine }) // lets the browser test find topics on the canvas
    return () => {
      engine.destroy()
      engineRef.current = null
    }
  }, [engineRef])

  useEffect(() => engineRef.current?.setData(layout, data.links), [engineRef, layout, data.links])
  useEffect(() => engineRef.current?.setView({ selected, linking, active }), [engineRef, selected, linking, active])

  // Save places the layout chose, once for each change of structure, so the map looks the same on every device
  const structure = useMemo(() => data.topics.map(t => `${t.id}:${t.parentId}:${t.x === null}`).join(), [data.topics])
  const saved = useRef('')
  useEffect(() => {
    if (saved.current === structure) return
    saved.current = structure
    if (Object.keys(layout.moved).length) latest.current.onLayout(layout.moved)
  }, [structure, layout])

  const engine = () => engineRef.current
  return (
    <section className="map" hidden={!active} aria-label="Map">
      <canvas ref={canvas} role="img" aria-label="Map of your topics. The Topics tab lists the same topics as buttons." />
      {crumbs.length > 0 && (
        <div className="crumbs">
          <button onClick={() => engine()?.home()}>Everything</button>
          {crumbs.map(id => <button key={id} onClick={() => engine()?.focus(id)}>{tree.byId.get(id)?.title}</button>)}
        </div>
      )}
      <div className={crumbs.length ? 'key inside-cluster' : 'key'}>
        {STATUSES.map(s => <span key={s}><Dot status={s} />{STATUS_LABEL[s]}</span>)}
      </div>
      <div className="tools">
        <button className="zoom" aria-label="Zoom in" onClick={() => engine()?.zoomBy(1.6)}>+</button>
        <button className="zoom" aria-label="Zoom out" onClick={() => engine()?.zoomBy(1 / 1.6)}>−</button>
        <button className="fit" aria-label="Show everything" onClick={() => engine()?.home()}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" /></svg>
        </button>
        {canUndo && <button onClick={onUndo}>Undo</button>}
      </div>
    </section>
  )
}
