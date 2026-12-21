export type DocumentDraftSnapshot = {
  title: string
  contentJson: unknown
  tags?: readonly string[]
}

export type CloudDocumentBaseline = {
  title: string
  version: number
  tags?: readonly string[]
}

export type CloudDocumentContentBaseline = {
  version: number
  contentJson: unknown
}

/** Stable JSON serialization for comparing editor snapshots independent of object key order. */
export function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? String(value)
  if (Array.isArray(value)) return '[' + value.map(stableSerialize).join(',') + ']'
  const record = value as Record<string, unknown>
  return '{' + Object.keys(record).sort()
    .map((key) => JSON.stringify(key) + ':' + stableSerialize(record[key]))
    .join(',') + '}'
}

/** Whether the visible editor snapshot differs from its last cloud baseline. */
export function hasUnsavedDocumentChanges(
  draft: DocumentDraftSnapshot,
  baseline: DocumentDraftSnapshot,
): boolean {
  return draft.title.trim() !== baseline.title ||
    stableSerialize(draft.contentJson) !== stableSerialize(baseline.contentJson) ||
    stableSerialize(draft.tags ?? []) !== stableSerialize(baseline.tags ?? [])
}

/**
 * Matches the exact persisted local draft snapshot against the cloud document.
 * JSON.stringify is intentional here to preserve the existing recovery cleanup
 * semantics: only a byte-for-byte equivalent JSON shape is considered identical.
 */
export function isOfflineDraftSameAsCloud(
  localDraft: DocumentDraftSnapshot,
  cloudDocument: DocumentDraftSnapshot,
): boolean {
  return localDraft.title === cloudDocument.title &&
    JSON.stringify(localDraft.contentJson) === JSON.stringify(cloudDocument.contentJson) &&
    JSON.stringify(localDraft.tags ?? []) === JSON.stringify(cloudDocument.tags ?? [])
}

/**
 * Whether an incoming remote document may replace the current editable draft.
 *
 * The active editor flag closes the small window where the user has typed but
 * React has not committed the corresponding draft state yet. Existing local
 * drafts are otherwise compared with the exact cloud baseline they were based
 * on; missing baselines are treated conservatively by the comparison helper.
 */
export function canAdoptRemoteDocumentDraft(
  localDraft: DocumentDraftSnapshot | null | undefined,
  sourceDocument: CloudDocumentBaseline | null | undefined,
  sourceContent: CloudDocumentContentBaseline | null | undefined,
  activeEditorHasChanges = false,
): boolean {
  if (activeEditorHasChanges) return false
  if (!localDraft) return true
  return !hasOfflineDraftChangedSinceBaseline(localDraft, sourceDocument, sourceContent)
}

/**
 * Detects whether a stored local draft has moved beyond the currently loaded
 * cloud-list/body baseline. Missing source data is treated conservatively as
 * changed so a local draft is never silently overwritten.
 */
export function hasOfflineDraftChangedSinceBaseline(
  localDraft: DocumentDraftSnapshot,
  sourceDocument: CloudDocumentBaseline | null | undefined,
  sourceContent: CloudDocumentContentBaseline | null | undefined,
): boolean {
  if (!sourceDocument || !sourceContent) return true

  return sourceContent.version !== sourceDocument.version ||
    localDraft.title !== sourceDocument.title ||
    stableSerialize(localDraft.contentJson) !== stableSerialize(sourceContent.contentJson) ||
    stableSerialize(localDraft.tags ?? []) !== stableSerialize(sourceDocument.tags ?? [])
}
