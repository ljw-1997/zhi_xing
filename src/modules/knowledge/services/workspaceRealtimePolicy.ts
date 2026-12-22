export type WorkspaceRealtimeDocumentAction =
  | 'ignore'
  | 'conflict'
  | 'refresh-list'
  | 'refresh-document'

export function getWorkspaceRealtimeDocumentAction(input: {
  isActiveDocument: boolean
  isSavingDocument: boolean
  isDelete: boolean
  eventVersion: number
  activeVersion: number
  hasActiveChanges: boolean
}): WorkspaceRealtimeDocumentAction {
  if (input.isActiveDocument && input.isSavingDocument && !input.isDelete) {
    return 'ignore'
  }

  if (
    input.isActiveDocument &&
    !input.isDelete &&
    Number.isFinite(input.eventVersion) &&
    input.eventVersion <= input.activeVersion
  ) {
    return 'ignore'
  }

  if (input.isActiveDocument && input.hasActiveChanges) {
    return 'conflict'
  }

  return input.isDelete ? 'refresh-list' : 'refresh-document'
}
