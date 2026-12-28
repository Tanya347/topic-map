import type { Tree } from '@/lib/tree'

/** Clusters as indented <option>s. `include` is listed even if it holds nothing yet. */
export function ClusterOptions({ tree, include, exclude }: { tree: Tree; include?: string | null; exclude?: string }) {
  const rows: { id: string; label: string }[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const t of tree.children(parent)) {
      if (t.id === exclude) continue
      // Every top-level topic can be filled, so a new cluster is usable straight away
      if (depth === 0 || tree.isCluster(t) || t.id === include) rows.push({ id: t.id, label: '\u2003'.repeat(depth) + t.title })
      walk(t.id, depth + 1)
    }
  }
  walk(null, 0)
  return rows.map(r => <option key={r.id} value={r.id}>{r.label}</option>)
}
