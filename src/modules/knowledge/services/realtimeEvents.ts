export type RealtimeTableChangeEvent = {
  table?: string
  operation?: string
  id?: string
  version?: string | number | null
  record_date?: string | null
}

/** A private Broadcast topic is unique to one authenticated user. */
export function getPrivateRealtimeTopic(userId: string): string {
  return 'user:' + userId
}

/**
 * Supabase Broadcast callbacks may provide a payload envelope or the event body
 * directly. Ignore malformed events without changing the caller's routing rules.
 */
export function parseRealtimeTableChangeEvent(message: unknown): RealtimeTableChangeEvent | null {
  if (!message || typeof message !== 'object') return null
  const envelope = message as { payload?: unknown }
  const payload = envelope.payload ?? message
  if (!payload || typeof payload !== 'object') return null

  const event = payload as RealtimeTableChangeEvent
  if (!event.table || !event.operation) return null
  return event
}
