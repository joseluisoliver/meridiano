const DAY_MS = 86_400_000

export function dayNumber(value: string | null | undefined): number | undefined {
  if (!value) return undefined

  const date = value.slice(0, 10)
  const timestamp = Date.parse(date + 'T00:00:00.000Z')
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date) {
    return undefined
  }

  return timestamp / DAY_MS
}

export function todayNumber(now = new Date()): number {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS
}

export function mondayOf(day: number): number {
  return day - (dateFromDay(day).getUTCDay() + 6) % 7
}

export function dateFromDay(day: number): Date {
  return new Date(day * DAY_MS)
}

export function issueWindow(startDate: string | null, dueDate: string | null) {
  const start = dayNumber(startDate)
  const due = dayNumber(dueDate)
  const first = start ?? due
  const last = due ?? start

  if (first === undefined || last === undefined) return undefined

  return { start: Math.min(first, last), end: Math.max(first, last) }
}

type DatedHours = { date: string; hours: number }
type DateWindow = { start: number; end: number }

export function weeklyHours(
  logged: DatedHours[],
  scheduled: DatedHours[],
  weeks: number,
  today: number,
) {
  const currentMonday = mondayOf(today)
  const start = currentMonday - (weeks - 1) * 7
  const result = Array.from({ length: weeks }, (_, index) => ({
    start: start + index * 7,
    actual: 0,
    planned: 0,
  }))

  for (const [series, records] of [['actual', logged], ['planned', scheduled]] as const) {
    for (const record of records) {
      const day = dayNumber(record.date)
      if (day === undefined) continue

      const week = result[Math.floor((day - start) / 7)]
      if (week) week[series] += Number(record.hours)
    }
  }

  return result
}

export function ganttRange(
  windows: DateWindow[],
  today: number,
  windowLimit: number,
  requestedStart: number | null,
) {
  const earliest = windows.reduce((day, window) => Math.min(day, window.start), windows[0]?.start ?? today)
  const latest = windows.reduce((day, window) => Math.max(day, window.end), windows[0]?.end ?? today)
  const projectStart = mondayOf(earliest) - 7
  const projectEnd = Math.max(projectStart + 27, mondayOf(latest) + 13)
  const days = Math.min(projectEnd - projectStart + 1, windowLimit)
  const latestStart = projectEnd - days + 1
  const origin = Math.min(latestStart, Math.max(projectStart, requestedStart ?? projectStart))

  return { projectStart, projectEnd, days, latestStart, origin, lastDay: origin + days - 1 }
}
