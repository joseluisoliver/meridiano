import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dayNumber, ganttRange, issueWindow, mondayOf, weeklyHours } from '../src/views/reportingData.ts'

const december8 = dayNumber('2026-12-08')!

test('project dates stay on their calendar day and impossible dates are rejected', () => {
  assert.equal(dayNumber('2026-12-08T23:30:00-05:00'), december8)
  assert.equal(dayNumber('2026-02-29'), undefined)
  assert.equal(dayNumber('2028-02-29T00:00:00Z'), dayNumber('2028-02-29'))
  assert.equal(mondayOf(december8), dayNumber('2026-12-07'))
})

test('an activity with one date remains visible for one day', () => {
  assert.deepEqual(issueWindow(null, '2026-12-08'), { start: december8, end: december8 })
  assert.deepEqual(issueWindow('2026-12-08', null), { start: december8, end: december8 })
  assert.equal(issueWindow(null, null), undefined)
})

test('weekly chart adds estimated and reported hours independently on Monday boundaries', () => {
  const logged = [
    { date: '2026-11-15', hours: 30 },
    { date: '2026-11-16', hours: 2 },
    { date: '2026-12-06', hours: 4 },
    { date: '2026-12-07', hours: 1.5 },
    { date: '2026-12-08', hours: 0.25 },
    { date: '2026-12-14', hours: 20 },
  ]
  const planned = [
    { date: '2026-12-07', hours: 5.5 },
    { date: '2026-12-13', hours: 4.5 },
    { date: '2026-12-14', hours: 10 },
  ]
  const weeks = weeklyHours(logged, planned, 4, december8)
  assert.deepEqual(weeks.map(({ actual, planned }) => [actual, planned]), [[2, 0], [0, 0], [4, 0], [1.75, 10]])
})

test('Gantt preserves the full date horizon with a bounded visible window', () => {
  const start = dayNumber('2020-01-01')!
  const end = dayNumber('2090-12-31')!
  const range = ganttRange([{ start, end }], december8, 84, end)
  assert.ok(range.projectStart < start && range.projectEnd > end)
  assert.equal(range.lastDay, range.projectEnd)
  assert.equal(range.lastDay - range.origin + 1, 84)
  assert.equal(ganttRange([{ start, end }], december8, 182, start - 500).origin, range.projectStart)
})

test('Gantt gives unplanned projects a valid four-week scale around today', () => {
  const range = ganttRange([], december8, 182, null)
  assert.equal(range.days, 28)
  assert.ok(range.origin < december8 && range.lastDay > december8)
})
