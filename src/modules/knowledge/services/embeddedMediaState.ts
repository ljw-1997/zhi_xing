export type EmbeddedMediaPathTracking = {
  uncommittedPaths: Set<string>
  pendingRemovalPaths: Set<string>
}

/**
 * Collects Storage object paths referenced by embedded media nodes in a
 * Tiptap document. Unknown node shapes and unrelated strings are ignored.
 */
export function collectEmbeddedMediaPaths(value: unknown, paths = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectEmbeddedMediaPaths(item, paths)
    return paths
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (
      (record.type === 'embeddedImage' || record.type === 'embeddedAttachment') &&
      record.attrs && typeof record.attrs === 'object'
    ) {
      const path = (record.attrs as Record<string, unknown>).path
      if (typeof path === 'string' && path.length > 0) paths.add(path)
    }
    for (const item of Object.values(record)) collectEmbeddedMediaPaths(item, paths)
  }
  return paths
}

/**
 * Reconciles paths after a document save succeeds.
 *
 * Removed persisted media and uncommitted uploads no longer referenced by the
 * saved document are queued for Storage cleanup. Paths still referenced by the
 * saved document are removed from the cleanup queue. Paths belonging to other
 * documents are left untouched.
 */
export function stageDocumentMediaCleanup({
  userId,
  documentId,
  previousContent,
  nextContent,
  tracking,
}: {
  userId: string
  documentId: string
  previousContent: unknown
  nextContent: unknown
  tracking: EmbeddedMediaPathTracking
}): string[] {
  const nextMediaPaths = collectEmbeddedMediaPaths(nextContent)
  const mediaPrefix = userId + '/' + documentId + '/embedded-media/'

  for (const path of collectEmbeddedMediaPaths(previousContent)) {
    if (!nextMediaPaths.has(path)) tracking.pendingRemovalPaths.add(path)
  }

  for (const path of [...tracking.uncommittedPaths]) {
    if (!path.startsWith(mediaPrefix)) continue
    if (nextMediaPaths.has(path)) tracking.pendingRemovalPaths.delete(path)
    else tracking.pendingRemovalPaths.add(path)
    tracking.uncommittedPaths.delete(path)
  }

  for (const path of nextMediaPaths) tracking.pendingRemovalPaths.delete(path)

  return [...tracking.pendingRemovalPaths].filter((path) => path.startsWith(mediaPrefix))
}

/** Removes successfully deleted objects from the pending-cleanup journal. */
export function completeEmbeddedMediaCleanup(
  paths: Iterable<string>,
  pendingRemovalPaths: Set<string>,
): void {
  for (const path of paths) pendingRemovalPaths.delete(path)
}

/**
 * Forgets local path tracking after its owning document has been deleted.
 * Remote Storage cleanup is handled separately by the attachment service.
 */
export function forgetDocumentMediaTracking(
  userId: string,
  documentIds: Iterable<string>,
  tracking: EmbeddedMediaPathTracking,
): void {
  for (const documentId of documentIds) {
    const mediaPrefix = userId + '/' + documentId + '/embedded-media/'
    for (const path of [...tracking.uncommittedPaths]) {
      if (path.startsWith(mediaPrefix)) tracking.uncommittedPaths.delete(path)
    }
    for (const path of [...tracking.pendingRemovalPaths]) {
      if (path.startsWith(mediaPrefix)) tracking.pendingRemovalPaths.delete(path)
    }
  }
}
