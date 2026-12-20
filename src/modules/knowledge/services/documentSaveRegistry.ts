/**
 * Starts at most one save operation per document at a time.
 *
 * The exact registered promise is returned to concurrent callers. Cleanup is
 * identity-checked so an older task can never remove a newer registry entry.
 */
export function runDocumentSaveOnce(
  registry: Map<string, Promise<boolean>>,
  documentId: string,
  createSave: () => Promise<boolean>,
): Promise<boolean> {
  const existing = registry.get(documentId)
  if (existing) return existing

  let savePromise: Promise<boolean>
  try {
    savePromise = Promise.resolve(createSave())
  } catch (error) {
    savePromise = Promise.reject(error)
  }

  let trackedPromise: Promise<boolean>
  trackedPromise = savePromise.finally(() => {
    if (registry.get(documentId) === trackedPromise) {
      registry.delete(documentId)
    }
  })
  registry.set(documentId, trackedPromise)
  return trackedPromise
}
