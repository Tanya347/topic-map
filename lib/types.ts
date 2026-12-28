export const STATUSES = ['explore', 'exploring', 'revise', 'explored'] as const
export type Status = (typeof STATUSES)[number]

export const STATUS_LABEL: Record<Status, string> = {
  explore: 'To explore',
  exploring: 'Exploring',
  revise: 'Revise',
  explored: 'Explored',
}

export const INBOX = 'inbox'
export const TITLE_MAX = 120
export const NOTE_MAX = 5000
export const LABEL_MAX = 80

export type Point = { x: number; y: number }

/** A cluster is simply a topic that other topics have as their parent. */
export type Topic = {
  id: string
  title: string
  note: string
  status: Status
  parentId: string | null
  /** Place on the map, measured from the centre of its cluster. Null until the map has placed it. */
  x: number | null
  y: number | null
}
export type TopicPatch = Partial<Omit<Topic, 'id'>>

export type Link = { id: string; from: string; to: string; label: string }
export type MapData = { topics: Topic[]; links: Link[] }
