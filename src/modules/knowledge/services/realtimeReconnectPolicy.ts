export type RealtimeSubscriptionStatus =
  | 'SUBSCRIBED'
  | 'TIMED_OUT'
  | 'CLOSED'
  | 'CHANNEL_ERROR'
  | string

/**
 * The first successful subscription establishes the channel. Later successful
 * subscriptions indicate a reconnect and require a data reconciliation pass.
 */
export function shouldReconcileAfterRealtimeSubscription(
  status: RealtimeSubscriptionStatus,
  hasSubscribedBefore: boolean,
): boolean {
  return status === 'SUBSCRIBED' && hasSubscribedBefore
}

/** Keep a dirty local snapshot and surface a conflict when its cloud base moved. */
export function hasReconnectVersionConflict(
  hasLocalChanges: boolean,
  baseVersion: number,
  remoteVersion: number | null,
): boolean {
  return hasLocalChanges && (remoteVersion === null || remoteVersion !== baseVersion)
}
