'use client'

import { useEffect, useRef, useState } from 'react'
import type { Tree } from '@/lib/tree'
import { TITLE_MAX } from '@/lib/types'
import { ClusterOptions } from './ClusterOptions'

type Props = { tree: Tree; parent: string; onAdd: (title: string, parentId: string | null) => void; onClose: () => void }

export function AddDialog({ tree, parent, onAdd, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [title, setTitle] = useState('')
  const [parentId, setParentId] = useState(parent)
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="add-heading">
      <form onSubmit={e => { e.preventDefault(); if (title.trim()) onAdd(title.trim(), parentId || null) }}>
        <h2 id="add-heading">Add a topic</h2>
        <label>Title
          <input autoFocus required maxLength={TITLE_MAX} autoComplete="off" value={title} onChange={e => setTitle(e.target.value)} />
        </label>
        <label>Cluster
          <select value={parentId} onChange={e => setParentId(e.target.value)}>
            <ClusterOptions tree={tree} include={parent} />
            <option value="">Top level (new cluster)</option>
          </select>
        </label>
        <div className="row">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="go">Add topic</button>
        </div>
      </form>
    </dialog>
  )
}
