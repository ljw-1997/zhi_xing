export type DailyCalendarDay = {
  date: string
  day: number
  isCurrentMonth: boolean
}

export function getDateKey(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return year + '-' + month + '-' + day
}

export function parseDateKey(value: string): Date | null {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null
  // Date(year, ...) treats years 0–99 as 1900–1999; setFullYear avoids that offset.
  const date = new Date(0)
  date.setHours(0, 0, 0, 0)
  date.setFullYear(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null
  return date
}

export function isValidDateKey(value: unknown): value is string {
  return typeof value === 'string' && parseDateKey(value) !== null
}

export function getMonthKey(date: Date): string {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0')
}

export function getMonthStartKey(date: Date): string {
  return getMonthKey(date) + '-01'
}

export function shiftMonthDate(date: Date, monthOffset: number): Date {
  const firstOfTargetMonth = new Date(date.getFullYear(), date.getMonth() + monthOffset, 1)
  const lastDay = new Date(
    firstOfTargetMonth.getFullYear(),
    firstOfTargetMonth.getMonth() + 1,
    0,
  ).getDate()
  return new Date(
    firstOfTargetMonth.getFullYear(),
    firstOfTargetMonth.getMonth(),
    Math.min(date.getDate(), lastDay),
  )
}

export function buildCalendarDays(monthDate: Date): DailyCalendarDay[] {
  const firstOfMonth = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1)
  const gridStart = new Date(
    firstOfMonth.getFullYear(),
    firstOfMonth.getMonth(),
    1 - firstOfMonth.getDay(),
  )
  return Array.from({ length: 42 }, (_, index) => {
    const current = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index)
    return {
      date: getDateKey(current),
      day: current.getDate(),
      isCurrentMonth: current.getMonth() === firstOfMonth.getMonth(),
    }
  })
}

export function formatDailyDate(value: string): string {
  const date = parseDateKey(value)
  if (!date) return value
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(date)
}

export function formatMonthTitle(date: Date): string {
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' }).format(date)
}
