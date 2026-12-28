import type { Link, Point } from '../types.ts'
import type { Layout, MapNode } from './layout.ts'

const INK = '#4a3558'
const FILL = { explore: '#ffffff', exploring: '#7cc0f7', revise: '#ff93a8', explored: '#6fd6a5' }
const TINTS = ['#dccffa', '#c6e4fc', '#ffe9a8', '#ffcfdd', '#c9efd9', '#ffd9c2']
const RIM = '#dccbe8'
const LINE = '#b79fcb'
const MIN_ZOOM = 0.01
const MAX_ZOOM = 7
const TAP = 24 // smallest comfortable touch radius, in pixels
const HOLD_MS = 320
const SMALL_SCREEN = 700

export type MapEvents = {
  onSelect: (id: string | null) => void
  /** `at` is measured from the new cluster's centre. Null lets the layout choose. */
  onMove: (id: string, parentId: string | null, at: Point | null) => void
  onLink: (from: string, to: string) => void
  onAdd: (parentId: string | null, at: Point | null) => void
  onCrumbs: (ids: string[]) => void
}
export type MapView = { selected: string | null; linking: string | null; active: boolean }

type Hit = { node: MapNode; zone: 'node' | 'title' | 'body' }
type Drag = { id: string; x: number; y: number; link: boolean; target: string | null }
type Camera = { x: number; y: number; k: number }
/** Where a node is drawn right now, which trails its real place during an animation */
type Shown = { x: number; y: number; r: number }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const TURN = Math.PI * 2

export function createMap(canvas: HTMLCanvasElement, events: MapEvents) {
  const cx = canvas.getContext('2d')!
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const family = getComputedStyle(canvas).fontFamily
  const abort = new AbortController()

  let W = 0, H = 0
  let layout: Layout = { nodes: new Map(), roots: [], moved: {} }
  let links: Link[] = []
  let view: MapView = { selected: null, linking: null, active: false }
  let cam: Camera = { x: 0, y: 0, k: 0.5 }
  let flight: { from: Camera; to: Camera; start: number } | null = null
  let drag: Drag | null = null
  let hover: string | null = null
  let dirty = true
  let steered = false // until the person moves the map, it keeps everything in view
  let pushedUp = false // whether the camera made room for the details sheet on a phone
  let crumbs = ''
  let frame = 0
  let shown = new Map<string, Shown>()
  let glide: { from: Map<string, Shown>; start: number } | null = null
  const pops = new Map<string, number>()
  let blinkAt = performance.now() + 2500
  let labels: { node: MapNode; x: number; y: number; alpha: number }[] = []
  const titles = new Map<string, [number, number, number, number]>()
  const wrapped = new Map<string, { lines: string[]; width: number }>()

  // ---- camera

  const small = () => W <= SMALL_SCREEN
  const at = (n: MapNode): Shown => shown.get(n.id) ?? { x: n.ax, y: n.ay, r: n.r }
  const sx = (x: number) => (x - cam.x) * cam.k + W / 2
  const sy = (y: number) => (y - cam.y) * cam.k + H / 2
  const wx = (x: number) => (x - W / 2) / cam.k + cam.x
  const wy = (y: number) => (y - H / 2) / cam.k + cam.y
  /** 0 while a cluster is a closed bubble, 1 once it is big enough on screen to show its topics */
  const openness = (n: MapNode) => {
    if (!n.cluster) return 0
    const size = clamp(Math.min(W, H) * 0.34, 95, 240)
    const v = clamp((at(n).r * cam.k - size * 0.88) / (size * 0.24), 0, 1)
    return v * v * (3 - 2 * v)
  }

  function fly(x: number, y: number, k: number, instant = false) {
    const to = { x, y, k: clamp(k, MIN_ZOOM, MAX_ZOOM) }
    if (instant || calm.matches || !view.active) {
      cam = to
      flight = null
    } else flight = { from: { ...cam }, to, start: performance.now() }
    dirty = true
  }

  function home(instant = false) {
    const { roots } = layout
    if (!roots.length || !W) return
    const left = Math.min(...roots.map(n => n.ax - n.r)), right = Math.max(...roots.map(n => n.ax + n.r))
    const top = Math.min(...roots.map(n => n.ay - n.r)), bottom = Math.max(...roots.map(n => n.ay + n.r))
    const edge = small() ? { top: 118, bottom: 140 } : { top: 76, bottom: 40 }
    const k = Math.min((W - 24) / (right - left), (H - edge.top - edge.bottom) / (bottom - top), 1.2)
    fly((left + right) / 2, (top + bottom) / 2 + (edge.bottom - edge.top) / 2 / k, k, instant)
  }

  /** Centres a node, leaving room for the details panel if it is open. */
  function aim(n: MapNode, k = cam.k) {
    const panel = view.selected !== null
    pushedUp = panel && small()
    fly(n.ax + (panel && !small() ? 185 / k : 0), n.ay + (pushedUp ? (H * 0.3) / k : 0), k)
  }

  function focus(id: string) {
    const n = layout.nodes.get(id)
    if (!n) return
    steered = true
    const fit = (r: number) => Math.min(W * 0.47, (H - 190) * 0.5) / r
    aim(n, n.cluster ? fit(n.r) : Math.max(cam.k, fit(n.parent?.r ?? 200)))
  }

  function zoomAt(x: number, y: number, factor: number) {
    flight = null
    steered = true
    const px = wx(x), py = wy(y)
    cam.k = clamp(cam.k * factor, MIN_ZOOM, MAX_ZOOM)
    cam.x = px - (x - W / 2) / cam.k
    cam.y = py - (y - H / 2) / cam.k
    dirty = true
  }

  /** The innermost open cluster in the middle of the screen */
  function here(): MapNode | null {
    let found: MapNode | null = null
    for (let list = layout.roots; ; ) {
      const next = list.find(n => openness(n) > 0.5 && Math.hypot(at(n).x - cam.x, at(n).y - cam.y) < at(n).r)
      if (!next) return found
      found = next
      list = next.kids
    }
  }

  // ---- drawing

  const font = (size: number, weight = 600) => { cx.font = `${weight} ${size}px ${family}` }
  const circle = (x: number, y: number, r: number) => {
    cx.beginPath()
    cx.arc(x, y, Math.max(0, r), 0, TURN)
  }

  /** Splits text into at most two lines. Results are remembered, since measuring is slow. */
  function wrap(text: string, max: number) {
    const key = `${cx.font}|${Math.round(max)}|${text}`
    let out = wrapped.get(key)
    if (!out) {
      const cut = (line: string) => {
        if (cx.measureText(line).width <= max) return line
        while (line.length > 1 && cx.measureText(line + '…').width > max) line = line.slice(0, -1)
        return line.trimEnd() + '…'
      }
      const lines = ['']
      for (const word of text.split(' ')) {
        const longer = lines.at(-1) ? `${lines.at(-1)} ${word}` : word
        if (lines.at(-1) && lines.length < 2 && cx.measureText(longer).width > max) lines.push(word)
        else lines[lines.length - 1] = longer
      }
      const fitted = lines.map(cut)
      out = { lines: fitted, width: Math.max(...fitted.map(l => cx.measureText(l).width)) }
      if (wrapped.size > 4000) wrapped.clear()
      wrapped.set(key, out)
    }
    return out
  }

  const dotRadius = () => clamp(15 * cam.k, 5, 20)

  function drawDot(status: keyof typeof FILL, x: number, y: number, r: number) {
    circle(x, y, r)
    cx.fillStyle = FILL[status]
    cx.fill()
    if (status === 'explore') {
      cx.lineWidth = 2.5
      cx.strokeStyle = '#a08bb3'
      cx.stroke()
      return
    }
    if (r < 8) return
    cx.strokeStyle = cx.fillStyle = INK
    cx.lineWidth = Math.max(1.6, r * 0.16)
    cx.lineCap = 'round'
    if (status === 'exploring') {
      for (const i of [-1, 0, 1]) {
        circle(x + i * r * 0.42, y, r * 0.13)
        cx.fill()
      }
      return
    }
    cx.beginPath()
    if (status === 'explored') {
      cx.moveTo(x - r * 0.4, y)
      cx.lineTo(x - r * 0.08, y + r * 0.34)
      cx.lineTo(x + r * 0.44, y - r * 0.32)
      cx.stroke()
      return
    }
    cx.arc(x, y, r * 0.45, 0.5, 5.1)
    cx.stroke()
    cx.beginPath()
    cx.moveTo(x + r * 0.52, y - r * 0.26)
    cx.lineTo(x + r * 0.02, y - r * 0.12)
    cx.lineTo(x + r * 0.3, y - r * 0.74)
    cx.fill()
  }

  function drawFace(x: number, y: number, s: number, surprised: boolean, blinking: boolean) {
    const alpha = cx.globalAlpha
    cx.fillStyle = cx.strokeStyle = INK
    cx.lineWidth = Math.max(1.5, s * 0.15)
    cx.lineCap = 'round'
    for (const side of [-1, 1]) {
      if (blinking) {
        cx.beginPath()
        cx.moveTo(x + side * s - s * 0.2, y)
        cx.lineTo(x + side * s + s * 0.2, y)
        cx.stroke()
      } else {
        circle(x + side * s, y, s * 0.19)
        cx.fill()
      }
    }
    cx.beginPath()
    if (surprised) cx.arc(x, y + s * 0.55, s * 0.22, 0, TURN)
    else cx.arc(x, y + s * 0.2, s * 0.45, 0.35, Math.PI - 0.35)
    cx.stroke()
    cx.fillStyle = '#ff93a8'
    cx.globalAlpha = alpha * 0.6
    for (const side of [-1, 1]) {
      cx.beginPath()
      cx.ellipse(x + side * s * 1.6, y + s * 0.5, s * 0.36, s * 0.22, 0, 0, TURN)
      cx.fill()
    }
    cx.globalAlpha = alpha
  }

  const ring = (x: number, y: number, r: number, width: number) => {
    circle(x, y, r)
    cx.lineWidth = width
    cx.strokeStyle = INK
    cx.stroke()
  }
  const marked = (n: MapNode) => n.id === view.selected || n.id === view.linking

  function drawNode(n: MapNode, alpha: number, now: number) {
    const p = at(n), x = sx(p.x), y = sy(p.y), r = p.r * cam.k
    if (alpha < 0.02 || x + r < -80 || x - r > W + 80 || y + r < -60 || y - r > H + 60) return
    if (drag && !drag.link && drag.id === n.id) alpha *= 0.3
    cx.globalAlpha = alpha

    if (!n.cluster) {
      const born = pops.get(n.id)
      const t = born === undefined ? 1 : (now - born) / 450
      const bounce = t >= 1 ? 1 : 1 + Math.sin(t * Math.PI) * 0.6
      const d = dotRadius()
      drawDot(n.topic.status, x, y, d * bounce)
      if (marked(n)) ring(x, y, d + 7, 2)
      labels.push({ node: n, x, y: y + d + (marked(n) ? 22 : 16), alpha })
      if (hover === n.id && !drag) { // drag from this handle to link
        circle(x + d + 13, y, 7)
        cx.fillStyle = INK
        cx.fill()
        cx.strokeStyle = '#fff'
        cx.lineWidth = 2
        cx.beginPath()
        cx.moveTo(x + d + 10, y)
        cx.lineTo(x + d + 16, y)
        cx.moveTo(x + d + 13, y - 3)
        cx.lineTo(x + d + 13, y + 3)
        cx.stroke()
      }
      return
    }

    const open = openness(n)
    circle(x, y, r)
    cx.globalAlpha = alpha * (1 - 0.62 * open)
    cx.fillStyle = TINTS[n.tint]
    cx.fill()
    cx.globalAlpha = alpha
    cx.lineCap = 'butt'
    cx.lineWidth = open > 0.5 ? 2 : clamp(r * 0.08, 2, 5)
    circle(x, y, r)
    cx.strokeStyle = RIM
    cx.stroke()
    let from = -Math.PI / 2
    for (const s of ['explored', 'revise', 'exploring'] as const) {
      const to = from + (n.counts[s] / (n.total || 1)) * TURN
      if (to > from) {
        cx.beginPath()
        cx.arc(x, y, r, from, to)
        cx.strokeStyle = FILL[s]
        cx.stroke()
      }
      from = to
    }
    if (marked(n)) ring(x, y, r + 7, 2)

    if (open < 0.4) {
      cx.globalAlpha = alpha * (1 - open * 2.5)
      cx.textAlign = 'center'
      cx.fillStyle = INK
      if (r < 40) {
        font(13)
        if (r > 11) cx.fillText(String(n.total), x, y + 5)
        if (r > 16) labels.push({ node: n, x, y: y + r + 16, alpha: cx.globalAlpha })
      } else {
        const size = clamp(r * 0.2, 14, 24)
        if (r > 48) drawFace(x, y - r * 0.5, r * 0.13, n.counts.revise > 0, now > blinkAt)
        font(size, 700)
        cx.fillStyle = INK
        const { lines } = wrap(n.topic.title, r * 1.6)
        lines.forEach((l, i) => cx.fillText(l, x, y + (i - (lines.length - 1) / 2) * size * 1.12))
        font(14, 500)
        cx.fillStyle = '#6b567c'
        cx.fillText(`${n.total} ${n.total === 1 ? 'topic' : 'topics'}`, x, y + lines.length * size * 0.56 + 17)
      }
    }
    if (open > 0) {
      const inner = alpha * Math.max(0, (open - 0.35) / 0.65)
      for (const k of n.kids) drawNode(k, inner, now)
      if (open > 0.5) {
        cx.globalAlpha = alpha * open
        font(15, 700)
        const { lines: [title], width } = wrap(n.topic.title.replaceAll(' ', '\u00a0'), Math.max(80, r * 1.6))
        const w = width + 24
        cx.beginPath()
        cx.roundRect(x - w / 2, y - r - 15, w, 30, 15)
        cx.fillStyle = TINTS[n.tint]
        cx.fill()
        cx.strokeStyle = RIM
        cx.lineWidth = 1
        cx.stroke()
        cx.fillStyle = INK
        cx.textAlign = 'center'
        cx.fillText(title, x, y - r + 5)
        titles.set(n.id, [x - w / 2, y - r - 22, w, 44])
      }
    }
  }

  /** What stands in for a topic on screen: itself, or the closed bubble that holds it */
  function standIn(id: string): MapNode | null {
    const chain: MapNode[] = []
    for (let n = layout.nodes.get(id) ?? null; n; n = n.parent) chain.unshift(n)
    return chain.find(n => n.cluster && openness(n) < 0.5) ?? chain.at(-1) ?? null
  }
  const holds = (a: MapNode, b: MapNode | null) => {
    for (; b; b = b.parent) if (a === b) return true
    return false
  }

  function drawLinks() {
    const lines = new Map<string, { a: MapNode; b: MapNode; count: number; on: boolean; label: string }>()
    for (const l of links) {
      const a = standIn(l.from), b = standIn(l.to)
      if (!a || !b || holds(a, b) || holds(b, a)) continue
      const key = a.id < b.id ? `${a.id} ${b.id}` : `${b.id} ${a.id}`
      const line = lines.get(key) ?? { a, b, count: 0, on: false, label: '' }
      line.count++
      if (view.selected && (l.from === view.selected || l.to === view.selected)) {
        line.on = true
        line.label = l.label
      }
      lines.set(key, line)
    }
    const edge = (n: MapNode) => (n.cluster ? at(n).r * cam.k : dotRadius() + 3)
    for (const { a, b, count, on, label } of lines.values()) {
      let x1 = sx(at(a).x), y1 = sy(at(a).y), x2 = sx(at(b).x), y2 = sy(at(b).y)
      if (Math.max(x1, x2) < 0 || Math.min(x1, x2) > W || Math.max(y1, y2) < 0 || Math.min(y1, y2) > H) continue
      const d = Math.hypot(x2 - x1, y2 - y1) || 1
      if (d < edge(a) + edge(b)) continue
      const ux = (x2 - x1) / d, uy = (y2 - y1) / d
      x1 += ux * edge(a)
      y1 += uy * edge(a)
      x2 -= ux * edge(b)
      y2 -= uy * edge(b)
      const mx = (x1 + x2) / 2 - uy * d * 0.08, my = (y1 + y2) / 2 + ux * d * 0.08
      cx.globalAlpha = on ? 1 : view.selected ? 0.35 : 0.75
      cx.strokeStyle = on ? INK : LINE
      cx.lineWidth = (on ? 2.5 : 1.4) + Math.min(2, (count - 1) * 0.5)
      cx.beginPath()
      cx.moveTo(x1, y1)
      cx.quadraticCurveTo(mx, my, x2, y2)
      cx.stroke()
      if (on && label) {
        font(14)
        const { lines: [text], width } = wrap(label.replaceAll(' ', '\u00a0'), 180)
        const lx = (x1 + x2) / 4 + mx / 2, ly = (y1 + y2) / 4 + my / 2
        cx.beginPath()
        cx.roundRect(lx - width / 2 - 8, ly - 12, width + 16, 24, 12)
        cx.fillStyle = '#fff'
        cx.fill()
        cx.fillStyle = INK
        cx.textAlign = 'center'
        cx.fillText(text, lx, ly + 5)
      }
    }
    cx.globalAlpha = 1
  }

  function drawLabels() {
    const used: [number, number, number, number][] = []
    font(14)
    cx.textAlign = 'center'
    cx.lineJoin = 'round'
    cx.lineWidth = 4
    cx.strokeStyle = '#fff8fc'
    cx.fillStyle = INK
    labels.sort((a, b) => Number(marked(b.node)) - Number(marked(a.node)))
    for (const l of labels) {
      if (l.x < -60 || l.x > W + 60 || l.y < -20 || l.y > H + 20) continue
      const { lines, width } = wrap(l.node.topic.title, 120)
      const x = l.x - width / 2 - 2, y = l.y - 12, w = width + 4, h = lines.length * 16
      if (used.some(u => x < u[0] + u[2] && x + w > u[0] && y < u[1] + u[3] && y + h > u[1])) continue // zoom in to see it
      used.push([x, y, w, h])
      cx.globalAlpha = l.alpha
      lines.forEach((t, i) => {
        cx.strokeText(t, l.x, l.y + i * 16)
        cx.fillText(t, l.x, l.y + i * 16)
      })
    }
    cx.globalAlpha = 1
  }

  function drawDrag() {
    const n = drag && layout.nodes.get(drag.id)
    if (!drag || !n) return
    const target = drag.target ? layout.nodes.get(drag.target) : undefined
    if (target) ring(sx(at(target).x), sy(at(target).y), target.cluster ? at(target).r * cam.k : dotRadius() + 12, 4)
    if (drag.link) {
      cx.beginPath()
      cx.moveTo(sx(at(n).x), sy(at(n).y))
      cx.lineTo(drag.x, drag.y)
      cx.setLineDash([6, 5])
      cx.lineWidth = 2.5
      cx.strokeStyle = INK
      cx.stroke()
      cx.setLineDash([])
    } else {
      circle(drag.x, drag.y, n.cluster ? Math.min(60, at(n).r * cam.k) : dotRadius() + 3)
      cx.fillStyle = n.cluster ? TINTS[n.tint] : FILL[n.topic.status]
      cx.fill()
      cx.lineWidth = 2.5
      cx.strokeStyle = INK
      cx.stroke()
    }
    const message = drag.link ? (target ? `Link to ${target.topic.title}` : 'Drop on a topic to link')
      : !target ? (n.parent ? 'Move to the top level' : 'Move here')
      : target === n.parent ? `Keep in ${target.topic.title}` : `Move into ${target.topic.title}`
    font(15, 700)
    const { lines: [text], width } = wrap(message.replaceAll(' ', '\u00a0'), W - 48)
    const w = width + 24, x = clamp(drag.x, w / 2 + 8, W - w / 2 - 8), y = Math.max(30, drag.y - 52)
    cx.beginPath()
    cx.roundRect(x - w / 2, y - 17, w, 34, 17)
    cx.fillStyle = INK
    cx.fill()
    cx.fillStyle = '#fff'
    cx.textAlign = 'center'
    cx.fillText(text, x, y + 5)
  }

  function paint(now: number) {
    const dpr = canvas.width / W
    cx.setTransform(dpr, 0, 0, dpr, 0, 0)
    cx.clearRect(0, 0, W, H)
    titles.clear()
    labels = []
    for (const n of layout.roots) drawNode(n, 1, now)
    drawLinks()
    drawLabels()
    drawDrag()
    const trail: string[] = []
    for (let n = here(); n; n = n.parent) trail.unshift(n.id)
    if (trail.join() !== crumbs) {
      crumbs = trail.join()
      events.onCrumbs(trail)
    }
  }

  function tick(now: number) {
    frame = requestAnimationFrame(tick)
    if (!view.active || !W) return
    if (flight) {
      const { from, to } = flight
      const t = clamp((now - flight.start) / 420, 0, 1), ease = 1 - (1 - t) ** 3
      cam.k = from.k * (to.k / from.k) ** ease
      // Moving in step with the zoom keeps the target from swinging around
      const f = Math.abs(to.k - from.k) < 1e-6 ? ease : (1 / from.k - 1 / cam.k) / (1 / from.k - 1 / to.k)
      cam.x = from.x + (to.x - from.x) * f
      cam.y = from.y + (to.y - from.y) * f
      if (t === 1) {
        cam = { ...to }
        flight = null
      }
      dirty = true
    }
    if (glide) {
      const t = clamp((now - glide.start) / 320, 0, 1), ease = 1 - (1 - t) ** 3
      shown = new Map()
      if (t < 1) {
        for (const n of layout.nodes.values()) {
          const o = glide.from.get(n.id)
          if (o) shown.set(n.id, { x: o.x + (n.ax - o.x) * ease, y: o.y + (n.ay - o.y) * ease, r: o.r + (n.r - o.r) * ease })
        }
      } else glide = null
      dirty = true
    }
    if (drag) { // dragging near an edge scrolls the map
      const step = 7 / cam.k, edge = 46
      const dx = drag.x < edge ? -step : drag.x > W - edge ? step : 0
      const dy = drag.y < edge ? -step : drag.y > H - edge ? step : 0
      if (dx || dy) {
        cam.x += dx
        cam.y += dy
        retarget()
        dirty = true
      }
    }
    for (const [id, born] of pops) {
      if (now - born > 450) pops.delete(id)
      dirty = true
    }
    if (!calm.matches && now > blinkAt) {
      dirty = true
      if (now > blinkAt + 140) blinkAt = now + 2500 + Math.random() * 3500
    }
    if (dirty) {
      dirty = false
      paint(now)
    }
  }

  // ---- finding what is under a finger

  function hit(x: number, y: number, dragging?: string): Hit | null {
    const search = (list: MapNode[]): Hit | null => {
      let nearest: MapNode | null = null
      // Dropping a topic inside another takes aim, so it rarely happens by accident
      let best = dragging ? dotRadius() + 3 : Math.max(TAP, dotRadius() + 4)
      for (const n of list) {
        if (n.cluster || n.id === dragging) continue
        const d = Math.hypot(x - sx(at(n).x), y - sy(at(n).y))
        if (d < best) {
          best = d
          nearest = n
        }
      }
      if (nearest) return { node: nearest, zone: 'node' }
      for (const n of list) {
        if (!n.cluster || n.id === dragging) continue
        const d = Math.hypot(x - sx(at(n).x), y - sy(at(n).y)), r = at(n).r * cam.k
        if (openness(n) > 0.5) {
          const t = titles.get(n.id)
          if (t && x > t[0] && x < t[0] + t[2] && y > t[1] && y < t[1] + t[3]) return { node: n, zone: 'title' }
          if (d < r) return search(n.kids) ?? { node: n, zone: 'body' }
        } else if (d < Math.max(r, dragging ? 0 : TAP)) return { node: n, zone: 'node' }
      }
      return null
    }
    return search(layout.roots)
  }

  function retarget() {
    if (!drag) return
    const h = hit(drag.x, drag.y, drag.id)
    const wrong = drag.link ? h?.zone === 'body' : drag.id === 'inbox' // the Inbox always stays at the top level
    drag.target = h && !wrong ? h.node.id : null
  }

  const overHandle = (x: number, y: number) => {
    const n = hover ? layout.nodes.get(hover) : undefined
    return !!n && !n.cluster && Math.hypot(x - sx(at(n).x) - dotRadius() - 13, y - sy(at(n).y)) < 11
  }

  // ---- pointer input

  const pointers = new Map<number, [number, number]>()
  let press: { x: number; y: number; hit: Hit | null; mouse: boolean; moved: boolean } | null = null
  let pinch: { d: number; x: number; y: number } | null = null
  let holdTimer: ReturnType<typeof setTimeout> | undefined
  const position = (e: MouseEvent): [number, number] => {
    const box = canvas.getBoundingClientRect()
    return [e.clientX - box.left, e.clientY - box.top]
  }
  const twoFingers = () => {
    const [a, b] = [...pointers.values()]
    return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }
  }

  function grab(id: string, x: number, y: number, link: boolean) {
    drag = { id, x, y, link, target: null }
    flight = null
    retarget()
    dirty = true
  }

  function onDown(e: PointerEvent) {
    if (e.button) return
    const [x, y] = position(e)
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, [x, y])
    clearTimeout(holdTimer)
    if (pointers.size === 2) {
      press = drag = null
      pinch = twoFingers()
      dirty = true
      return
    }
    if (pointers.size > 2) return
    flight = null
    steered = true
    const mouse = e.pointerType === 'mouse'
    if (mouse && !view.linking && overHandle(x, y)) return grab(hover!, x, y, true)
    const h = hit(x, y)
    press = { x, y, hit: h, mouse, moved: false }
    if (!mouse && h && h.zone !== 'body' && !view.linking) {
      holdTimer = setTimeout(() => {
        if (!press || press.moved) return
        press = null
        navigator.vibrate?.(15)
        grab(h.node.id, x, y, false)
      }, HOLD_MS)
    }
  }

  function onMove(e: PointerEvent) {
    const [x, y] = position(e)
    const last = pointers.get(e.pointerId)
    if (!last) {
      if (e.pointerType !== 'mouse') return
      if (overHandle(x, y)) {
        canvas.style.cursor = 'crosshair'
        return
      }
      const h = hit(x, y)
      const next = h?.zone === 'node' && !h.node.cluster ? h.node.id : null
      if (next !== hover) {
        hover = next
        dirty = true
      }
      canvas.style.cursor = h && h.zone !== 'body' ? 'pointer' : 'grab'
      return
    }
    pointers.set(e.pointerId, [x, y])
    if (pinch) {
      if (pointers.size !== 2) return
      const now = twoFingers()
      cam.x -= (now.x - pinch.x) / cam.k
      cam.y -= (now.y - pinch.y) / cam.k
      zoomAt(now.x, now.y, now.d / pinch.d)
      pinch = now
      return
    }
    if (drag) {
      drag.x = x
      drag.y = y
      retarget()
      dirty = true
      return
    }
    if (!press) return
    if (!press.moved) {
      if (Math.hypot(x - press.x, y - press.y) < (press.mouse ? 4 : 9)) return
      press.moved = true
      clearTimeout(holdTimer)
      if (press.mouse && press.hit && press.hit.zone !== 'body' && !view.linking) {
        const { id } = press.hit.node
        press = null
        return grab(id, x, y, false)
      }
    }
    cam.x -= (x - last[0]) / cam.k
    cam.y -= (y - last[1]) / cam.k
    dirty = true
  }

  function drop(d: Drag) {
    const target = d.target ? layout.nodes.get(d.target) : undefined
    if (d.link) {
      if (target) events.onLink(d.id, target.id)
      return
    }
    if (!layout.nodes.has(d.id)) return
    const x = wx(d.x), y = wy(d.y)
    const node = layout.nodes.get(d.id)!
    shown.set(d.id, { x, y, r: node.r }) // glide from where it was let go
    // A closed bubble or a plain topic has no visible inside, so the layout picks the place
    const free = !target || openness(target) > 0.5
    events.onMove(d.id, target?.id ?? null, free ? { x: x - (target?.ax ?? 0), y: y - (target?.ay ?? 0) } : null)
  }

  function onTap(h: Hit | null) {
    const closed = h?.node.cluster && h.zone === 'node'
    if (view.linking) {
      if (!h || h.zone === 'body' || h.node.id === view.linking) return
      if (closed) focus(h.node.id)
      else events.onLink(view.linking, h.node.id)
    } else if (!h || h.zone === 'body') events.onSelect(null)
    else if (closed) {
      events.onSelect(null)
      view = { ...view, selected: null }
      pushedUp = false
      focus(h.node.id)
    } else events.onSelect(h.node.id)
  }

  function onUp(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return
    clearTimeout(holdTimer)
    dirty = true
    if (pinch) {
      if (!pointers.size) pinch = null
      press = null
      return
    }
    if (drag) {
      const d = drag
      drag = null
      if (e.type === 'pointerup') drop(d)
      return
    }
    const p = press
    press = null
    if (p && !p.moved && e.type === 'pointerup') onTap(p.hit)
  }

  const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) =>
    canvas.addEventListener(type, fn, { signal: abort.signal, passive: false })
  on('pointerdown', onDown)
  on('pointermove', onMove)
  on('pointerup', onUp)
  on('pointercancel', onUp)
  on('contextmenu', e => e.preventDefault())
  on('wheel', e => {
    e.preventDefault()
    const [x, y] = position(e)
    const lines = e.deltaMode === 1 ? 16 : 1
    zoomAt(x, y, Math.exp(-clamp(e.deltaY * lines, -60, 60) * (e.ctrlKey ? 0.012 : 0.004)))
  })
  on('dblclick', e => {
    const [x, y] = position(e)
    const h = hit(x, y)
    if (h && h.zone !== 'body') return
    // An empty spot outside every cluster adds to the Inbox
    if (h) events.onAdd(h.node.id, { x: wx(x) - h.node.ax, y: wy(y) - h.node.ay })
    else events.onAdd(null, null)
  })

  const resize = new ResizeObserver(() => {
    if (!canvas.clientWidth) return // hidden behind another tab
    W = canvas.clientWidth
    H = canvas.clientHeight
    const dpr = Math.min(devicePixelRatio || 1, 2.5)
    canvas.width = Math.round(W * dpr)
    canvas.height = Math.round(H * dpr)
    dirty = true
    if (!steered) home(true)
  })
  resize.observe(canvas)
  void document.fonts?.ready.then(() => {
    wrapped.clear()
    dirty = true
  })
  frame = requestAnimationFrame(tick)

  return {
    setData(next: Layout, nextLinks: Link[]) {
      const now = performance.now()
      const first = !layout.nodes.size
      if (!calm.matches && layout.nodes.size) {
        const from = new Map<string, Shown>()
        let changed = false
        for (const n of next.nodes.values()) {
          const old = layout.nodes.get(n.id)
          if (!old || old.topic.status !== n.topic.status) pops.set(n.id, now)
          if (!old) continue
          const p = at(old)
          from.set(n.id, p)
          if (Math.hypot(p.x - n.ax, p.y - n.ay) > 0.5 || Math.abs(p.r - n.r) > 0.5) changed = true
        }
        glide = changed ? { from, start: now } : null
        shown = changed ? from : new Map()
      }
      layout = next
      links = nextLinks
      if (hover && !layout.nodes.has(hover)) hover = null
      if (drag && !layout.nodes.has(drag.id)) drag = null
      dirty = true
      if (!steered) home(first)
    },
    setView(next: MapView) {
      const old = view
      view = next
      dirty = true
      if (!next.active || old.selected === next.selected) return
      // On a phone the details sheet covers the lower half, so slide the topic up, and back afterwards
      const n = next.selected ? layout.nodes.get(next.selected) : undefined
      const target = flight?.to ?? cam
      if (!small()) {
        // On a wide screen, only move if the details panel would cover the topic
        const covered = n && !flight ? sx(n.ax) - (W - 420) : 0
        if (covered > 0) fly(cam.x + covered / cam.k, cam.y, cam.k)
        return
      }
      if (n) aim(n, target.k)
      else if (pushedUp) {
        pushedUp = false
        fly(target.x, target.y - (H * 0.3) / target.k, target.k)
      }
    },
    focus,
    home: () => {
      steered = false
      home()
    },
    zoomBy: (factor: number) => {
      steered = true
      fly(cam.x, cam.y, (flight?.to.k ?? cam.k) * factor)
    },
    here: () => here()?.id ?? null,
    /** For tests: where a topic is on screen */
    locate(id: string) {
      const n = layout.nodes.get(id)
      return n ? { x: sx(at(n).x), y: sy(at(n).y), r: at(n).r * cam.k, open: openness(n) > 0.5 } : null
    },
    destroy() {
      cancelAnimationFrame(frame)
      clearTimeout(holdTimer)
      resize.disconnect()
      abort.abort()
    },
  }
}
export type MapEngine = ReturnType<typeof createMap>
