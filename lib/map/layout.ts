import { STATUSES, type Point, type Status, type Topic } from '../types.ts'
import type { Tree } from '../tree.ts'

export type MapNode = {
  id: string
  topic: Topic
  cluster: boolean
  parent: MapNode | null
  kids: MapNode[]
  tint: number
  /** Centre, measured from the parent's centre */
  x: number
  y: number
  r: number
  /** Centre on the whole map */
  ax: number
  ay: number
  /** Plain topics anywhere inside, by status */
  counts: Record<Status, number>
  total: number
}
export type Layout = {
  nodes: Map<string, MapNode>
  roots: MapNode[]
  /** Places that differ from the saved ones */
  moved: Record<string, Point>
}

const LEAF = 54 // room for a topic and its label
const EMPTY_CLUSTER = 90
const PAD = 16

/** Pushes overlapping circles apart. */
function separate(nodes: MapNode[], gap: number) {
  for (let round = 0; round < 300; round++) {
    let moved = false
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j]
        const need = a.r + b.r + gap
        let dx = b.x - a.x, dy = b.y - a.y
        if (Math.abs(dx) >= need || Math.abs(dy) >= need) continue
        let d = Math.hypot(dx, dy)
        if (d >= need - 1) continue
        if (d < 0.01) {
          dx = Math.cos(i + j)
          dy = Math.sin(i + j)
          d = 1
        }
        const push = (need - Math.hypot(b.x - a.x, b.y - a.y)) / 2 + 0.25
        a.x -= (dx / d) * push
        a.y -= (dy / d) * push
        b.x += (dx / d) * push
        b.y += (dy / d) * push
        moved = true
      }
    }
    if (!moved) break
  }
}

/** Puts each new circle in the free spot nearest the middle, largest first. */
function fitIn(fresh: MapNode[], placed: MapNode[], gap: number) {
  const middle = {
    x: placed.reduce((sum, n) => sum + n.x, 0) / (placed.length || 1),
    y: placed.reduce((sum, n) => sum + n.y, 0) / (placed.length || 1),
  }
  // Spots only fill up, so circles of the same size continue where the last one stopped
  const tried = new Map<number, number>()
  for (const n of fresh.sort((a, b) => b.r - a.r)) {
    for (let i = tried.get(n.r) ?? 0; ; i++) {
      const far = n.r * 0.5 * Math.sqrt(i)
      n.x = middle.x + Math.cos(i * 2.4) * far
      n.y = middle.y + Math.sin(i * 2.4) * far
      if (placed.some(p => Math.hypot(p.x - n.x, p.y - n.y) < p.r + n.r + gap)) continue
      tried.set(n.r, i)
      break
    }
    placed.push(n)
  }
}

/** Gives every topic a place: new ones are fitted in, and overlapping ones are nudged apart. */
export function arrange(topics: Topic[], tree: Tree): Layout {
  const nodes = new Map<string, MapNode>()
  const roots: MapNode[] = []
  for (const topic of topics) {
    nodes.set(topic.id, {
      id: topic.id, topic, cluster: tree.isCluster(topic), parent: null, kids: [], tint: tree.tint(topic.id),
      x: 0, y: 0, r: LEAF, ax: 0, ay: 0, counts: { explore: 0, exploring: 0, revise: 0, explored: 0 }, total: 0,
    })
  }
  for (const node of nodes.values()) {
    const p = tree.parent(node.id)
    node.parent = p === null ? null : nodes.get(p)!
    ;(node.parent?.kids ?? roots).push(node)
  }

  const shifts = new Map<string, Point>()
  const settle = (group: MapNode[], owner: MapNode | null) => {
    for (const n of group) if (n.cluster) settle(n.kids, n)
    const gap = owner ? 8 : 36
    const placed: MapNode[] = []
    for (const n of group) {
      const { x, y } = n.topic
      if (x === null || y === null) continue
      // A cluster whose middle changed moves by the same amount, so its topics stay where they were
      const shift = shifts.get(n.id) ?? { x: 0, y: 0 }
      n.x = x + shift.x
      n.y = y + shift.y
      placed.push(n)
    }
    if (placed.length < group.length) fitIn(group.filter(n => !placed.includes(n)), placed, gap)
    separate(group, gap)
    if (!owner) return
    if (group.length) {
      // Keep the cluster's centre in the middle of what it holds
      const middle = (axis: 'x' | 'y') => (Math.min(...group.map(n => n[axis] - n.r)) + Math.max(...group.map(n => n[axis] + n.r))) / 2
      const shift = { x: middle('x'), y: middle('y') }
      if (Math.hypot(shift.x, shift.y) > 1) {
        for (const n of group) {
          n.x -= shift.x
          n.y -= shift.y
        }
        shifts.set(owner.id, shift)
      }
    }
    owner.r = group.length ? Math.max(...group.map(n => Math.hypot(n.x, n.y) + n.r + (n.cluster ? 14 : 0))) + PAD : EMPTY_CLUSTER
    for (const n of group) {
      if (n.cluster) for (const s of STATUSES) owner.counts[s] += n.counts[s]
      else owner.counts[n.topic.status]++
      owner.total += n.cluster ? n.total : 1
    }
  }
  settle(roots, null)

  const moved: Layout['moved'] = {}
  const place = (n: MapNode, x: number, y: number) => {
    n.ax = x + n.x
    n.ay = y + n.y
    if (n.topic.x === null || n.topic.y === null || Math.hypot(n.x - n.topic.x, n.y - n.topic.y) > 0.5) moved[n.id] = { x: n.x, y: n.y }
    for (const k of n.kids) place(k, n.ax, n.ay)
  }
  for (const n of roots) place(n, 0, 0)
  return { nodes, roots, moved }
}
