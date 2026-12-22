export type EmbeddedMediaMetadata = {
  name?: string
  size?: number
  contentType?: string
  nodeType?: 'embeddedImage' | 'embeddedAttachment'
}

/** Collects metadata persisted in the Tiptap nodes for embedded media paths. */
export function collectEmbeddedMediaMetadata(
  value: unknown,
  result = new Map<string, EmbeddedMediaMetadata>(),
): Map<string, EmbeddedMediaMetadata> {
  if (Array.isArray(value)) {
    for (const child of value) collectEmbeddedMediaMetadata(child, result)
    return result
  }
  if (!value || typeof value !== 'object') return result

  const record = value as Record<string, unknown>
  if (record.type === 'embeddedImage' || record.type === 'embeddedAttachment') {
    const attrs = record.attrs
    if (attrs && typeof attrs === 'object') {
      const media = attrs as Record<string, unknown>
      if (typeof media.path === 'string' && media.path) {
        result.set(media.path, {
          name: typeof media.name === 'string' ? media.name : undefined,
          size: typeof media.size === 'number' && Number.isFinite(media.size) && media.size > 0
            ? media.size
            : undefined,
          contentType: typeof media.mimeType === 'string' ? media.mimeType : undefined,
          nodeType: record.type,
        })
      }
    }
  }
  for (const child of Object.values(record)) collectEmbeddedMediaMetadata(child, result)
  return result
}
