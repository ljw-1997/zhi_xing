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
