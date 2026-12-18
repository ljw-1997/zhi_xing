export type NoteTagDisplay = {
  visibleCount: number
  remainingCount: number
  canExpand: boolean
}

/** Show the first two complete tags by default; expansion reveals the full list. */
export function getNoteTagDisplay(tagCount: number, expanded: boolean): NoteTagDisplay {
  const count = Number.isFinite(tagCount) ? Math.max(0, Math.floor(tagCount)) : 0
  return {
    visibleCount: expanded ? count : Math.min(2, count),
    remainingCount: Math.max(0, count - 2),
    canExpand: count > 2,
  }
}
