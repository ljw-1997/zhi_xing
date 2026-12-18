export type StatusbarGroupShares = [number, number, number, number]

export const DEFAULT_STATUSBAR_GROUP_SHARES: StatusbarGroupShares = [15, 29, 27, 29]

/** Validate and normalize the four resizable status-bar group weights. */
export function normalizeStatusbarGroupShares(value: unknown): StatusbarGroupShares {
  if (!Array.isArray(value) || value.length !== 4 ||
    value.some((item) => typeof item !== 'number' || !Number.isFinite(item) || item <= 0)) {
    return [...DEFAULT_STATUSBAR_GROUP_SHARES]
  }

  const weights = value.map((item) => Math.min(95, Math.max(2, item as number)))
  const total = weights.reduce((sum, item) => sum + item, 0)
  return weights.map((item) => item / total * 100) as StatusbarGroupShares
}

/**
 * Resize two adjacent groups while keeping their combined weight unchanged.
 * Pixel constraints prevent either group from collapsing while dragging.
 */
export function resizeStatusbarGroupPair(
  shares: StatusbarGroupShares,
  dividerIndex: 0 | 1 | 2,
  leadingWidth: number,
  trailingWidth: number,
  deltaPx: number,
  minLeadingWidth: number,
  minTrailingWidth: number,
): StatusbarGroupShares {
  const pairWidth = leadingWidth + trailingWidth
  if (!Number.isFinite(pairWidth) || pairWidth <= 0 || !Number.isFinite(deltaPx)) return [...shares]

  const lowerBound = Math.max(0, minLeadingWidth)
  const upperBound = pairWidth - Math.max(0, minTrailingWidth)
  if (upperBound < lowerBound) return [...shares]

  const nextLeadingWidth = Math.min(upperBound, Math.max(lowerBound, leadingWidth + deltaPx))
  const pairWeight = shares[dividerIndex] + shares[dividerIndex + 1]
  const nextLeadingWeight = pairWeight * nextLeadingWidth / pairWidth
  const next = [...shares] as StatusbarGroupShares
  next[dividerIndex] = nextLeadingWeight
  next[dividerIndex + 1] = pairWeight - nextLeadingWeight
  return next
}


export type StatusbarTagDisplay = {
  visibleCount: number
  remainingCount: number
  canExpand: boolean
}

/** Keep two complete tags visible in the compact status bar. */
export function getStatusbarTagDisplay(tagCount: number, expanded: boolean): StatusbarTagDisplay {
  const normalizedCount = Number.isFinite(tagCount) ? Math.max(0, Math.floor(tagCount)) : 0
  return {
    visibleCount: expanded ? normalizedCount : Math.min(2, normalizedCount),
    remainingCount: Math.max(0, normalizedCount - 2),
    canExpand: normalizedCount > 2,
  }
}
