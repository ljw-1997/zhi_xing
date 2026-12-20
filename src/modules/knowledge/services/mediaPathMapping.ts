export function rewriteMediaPaths<T>(value: T, map: Map<string, string>, mode: 'to-local' | 'to-archive', workspaceId: string): T {
  if (Array.isArray(value)) return value.map((item) => rewriteMediaPaths(item, map, mode, workspaceId)) as T
  if (!value || typeof value !== 'object') return value
  const output: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'path' && typeof entry === 'string') {
      if (mode === 'to-local') {
        const relativePath = entry.startsWith(workspaceId + '/') ? entry.slice(workspaceId.length + 1) : entry
        const attachmentId = map.get(relativePath)
        output[key] = attachmentId ? 'local:' + attachmentId : entry
      } else if (entry.startsWith('local:')) {
        output[key] = map.get(entry.slice(6)) ?? entry
      } else output[key] = entry
    } else {
      output[key] = rewriteMediaPaths(entry, map, mode, workspaceId)
    }
  }
  return output as T
}
