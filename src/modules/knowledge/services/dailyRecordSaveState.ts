export function isDailyRecordSelectedDate(selectedDate: string, recordDate: string): boolean {
  return selectedDate === recordDate
}

export function isDailyRecordEditorSnapshotCurrent(
  selectedDate: string,
  currentContent: string,
  recordDate: string,
  savedContent: string,
): boolean {
  return isDailyRecordSelectedDate(selectedDate, recordDate) && currentContent === savedContent
}

export async function persistDailyDraftBeforeAwaitingSave(
  persistDraft: () => Promise<void>,
  pendingSave: Promise<unknown>,
): Promise<void> {
  await persistDraft()
  await pendingSave
}
