import { ArrowUpRight } from 'lucide-react'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, CSSProperties } from 'react'
import { api } from '../api'
import type { Workspace } from '../types'
import { dateFromDay, dayNumber, ganttRange, issueWindow, mondayOf, todayNumber, weeklyHours } from './reportingData'
import './reporting.css'

type Issue = Workspace['issues'][number]
type HistoryEntry = Workspace['history'][number]
type Status = Issue['status']
type ExportFormat = 'json' | 'csv'

type ReportProps = {
  workspace: Workspace
  reload?: () => Promise<void>
  canEdit?: boolean
  onIssueOpen?: (id: number) => void
  onViewChange?: (view: 'board' | 'backlog') => void
}

const statusLabels: Record<Status, string> = {
  todo: 'Por hacer',
  in_progress: 'En progreso',
  review: 'En revisión',
  done: 'Hecho',
}

const statusColors: Record<Status, string> = {
  todo: 'var(--report-slate)',
  in_progress: 'var(--report-blue)',
  review: 'var(--report-amber)',
  done: 'var(--report-mint)',
}

const statuses = Object.keys(statusLabels) as Status[]

const numbers = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 })
const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 })
const shortDates = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const longDates = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const monthDates = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const timestampDates = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' })

const hours = (value: number) => numbers.format(value) + ' h'
const signedHours = (value: number) => (value > 0 ? '+' : '') + hours(value)
const percentage = (value: number) => numbers.format(value) + '%'
const shortDay = (day: number) => shortDates.format(dateFromDay(day))
const longDay = (day: number) => longDates.format(dateFromDay(day))

function StatusPill({ status }: { status: Status }) {
  return <span className="report-status" style={{ '--report-status-color': statusColors[status] } as CSSProperties}>
    <span aria-hidden="true" />{statusLabels[status]}
  </span>
}

function EffortChart({ workspace }: Pick<ReportProps, 'workspace'>) {
  const [period, setPeriod] = useState(8)
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null)
  const groupId = useId()
  const date = todayNumber()
  const planned = workspace.issues.flatMap(issue => issue.due_date
    ? [{ date: issue.due_date, hours: Number(issue.estimate_hours) }]
    : [])
  const points = weeklyHours(workspace.metrics.hours_by_day, planned, period, date)
  const maxHours = Math.max(4, ...points.flatMap(week => [week.actual, week.planned]))
  const step = Math.ceil(maxHours / 4)
  const chartMax = step * 4
  const highlighted = points.find(week => week.start === selectedWeek)
    ?? [...points].reverse().find(week => week.actual > 0 || week.planned > 0)
    ?? points[points.length - 1]

  return <section className="panel report-panel report-effort" aria-labelledby={groupId}>
    <div className="report-panel-head">
      <div>
        <h2 id={groupId}>Horas por semana</h2>
        <p>Horas registradas y estimaciones de tareas con vencimiento</p>
      </div>
      <div className="report-switch" role="group" aria-label="Periodo de horas">
        {[4, 8].map(weeks => <button
          key={weeks}
          type="button"
          aria-pressed={period === weeks}
          onClick={() => { setPeriod(weeks); setSelectedWeek(null) }}
        >Últimas {weeks} semanas</button>)}
      </div>
    </div>
    <div className="report-plot-wrapper">
      <div className="report-plot" style={{ '--report-points': points.length } as CSSProperties}>
        <div className="report-plot-scale" aria-hidden="true">
          {[4, 3, 2, 1, 0].map(level => <span key={level}>{numbers.format(step * level)}</span>)}
        </div>
        <div className="report-plot-grid" aria-hidden="true" />
        {points.map(week => <button
          key={week.start}
          className="report-plot-week"
          type="button"
          aria-label={shortDay(week.start) + ', ' + hours(week.actual) + ' registradas y ' + hours(week.planned) + ' estimadas'}
          aria-pressed={highlighted.start === week.start}
          onClick={() => setSelectedWeek(week.start)}
        >
          <span className="report-plot-bars" aria-hidden="true">
            <span className="report-plot-bar report-plot-planned" style={{ height: Math.max(week.planned ? 1 : 0, week.planned / chartMax * 100) + '%' }} />
            <span className="report-plot-bar report-plot-actual" style={{ height: Math.max(week.actual ? 1 : 0, week.actual / chartMax * 100) + '%' }} />
          </span>
          <span className="report-plot-tick" aria-hidden="true">{shortDay(week.start)}</span>
        </button>)}
      </div>
    </div>
    <div className="report-plot-foot">
      <div className="report-legend">
        <span><i className="report-key report-key-planned" />Estimadas</span>
        <span><i className="report-key report-key-actual" />Registradas</span>
      </div>
      <p className="report-chart-detail" aria-live="polite">
        {shortDay(highlighted.start)} – {shortDay(highlighted.start + 6)}
        <strong>{hours(highlighted.actual)} registradas</strong>
        <span>{hours(highlighted.planned)} estimadas</span>
      </p>
    </div>
  </section>
}

function StatusChart({ workspace, onIssueOpen, onViewChange }: ReportProps) {
  const [selectedStatus, setSelectedStatus] = useState<Status | null>(null)
  const groupId = useId()
  const counts = workspace.metrics.status_counts
  const count = statuses.reduce((total, status) => total + (counts[status] ?? 0), 0)
  const completed = count ? Math.round((counts.done ?? 0) / count * 100) : 0
  let offset = 0
  const gradient = statuses.flatMap(status => {
    const quantity = counts[status] ?? 0
    if (!quantity) return []
    const start = offset
    offset += quantity / count * 100
    return [statusColors[status] + ' ' + start + '% ' + offset + '%']
  })

  return <section className="panel report-panel" aria-labelledby={groupId}>
    <div className="report-panel-head">
      <div>
        <h2 id={groupId}>Estado del trabajo</h2>
        <p>Distribución por estado</p>
      </div>
      {onViewChange && <button className="report-link report-link-icon" type="button" onClick={() => onViewChange('board')}>Ver tablero <ArrowUpRight size={13} aria-hidden="true" /></button>}
    </div>
    <div className="report-status-chart">
      <div className="report-ring" style={{ background: gradient.length ? 'conic-gradient(' + gradient.join(', ') + ')' : 'var(--surface-soft)' }}>
        <div>
          <strong>{selectedStatus ? counts[selectedStatus] ?? 0 : completed + '%'}</strong>
          <span>{selectedStatus ? statusLabels[selectedStatus] : 'completado'}</span>
        </div>
      </div>
      <div className="report-status-legend" role="group" aria-label="Filtrar por estado">
        {statuses.map(status => <button
          type="button"
          key={status}
          aria-pressed={selectedStatus === status}
          onClick={() => setSelectedStatus(selectedStatus === status ? null : status)}
        >
          <StatusPill status={status} />
          <strong>{counts[status] ?? 0}</strong>
        </button>)}
      </div>
    </div>
    {selectedStatus && <ul className="report-filtered-issues">
      {workspace.issues.filter(issue => issue.status === selectedStatus).slice(0, 4).map(issue => <li key={issue.id}>
        <span className="report-issue-key">{issue.key}</span>
        {onIssueOpen
          ? <button className="report-link report-issue-title" type="button" onClick={() => onIssueOpen(issue.id)}>{issue.title}</button>
          : <span className="report-issue-title">{issue.title}</span>}
      </li>)}
      {!counts[selectedStatus] && <li>No hay elementos en este estado.</li>}
    </ul>}
  </section>
}

function FinanceChart({ workspace }: Pick<ReportProps, 'workspace'>) {
  const groupId = useId()
  const [selected, setSelected] = useState<'budget' | 'cost' | 'revenue'>('cost')
  const { cost, budget, revenue, profit, budget_variance } = workspace.metrics
  const figures = [
    { key: 'budget', label: 'Presupuesto', amount: budget, color: 'var(--report-slate)' },
    { key: 'cost', label: 'Coste imputado', amount: cost, color: 'var(--report-blue)' },
    { key: 'revenue', label: 'Ingresos', amount: revenue, color: 'var(--report-mint)' },
  ] as const
  const limit = Math.max(1, ...figures.map(figure => figure.amount))
  const detail = {
    budget: 'Presupuesto disponible: ' + euros.format(budget - cost),
    cost: 'Coste imputado menos presupuesto: ' + euros.format(budget_variance),
    revenue: 'Ingresos menos coste imputado: ' + euros.format(profit),
  }

  return <section className="panel report-panel" aria-labelledby={groupId}>
    <div className="report-panel-head"><div>
      <h2 id={groupId}>Rentabilidad</h2>
      <p>Presupuesto, costes e ingresos del proyecto</p>
    </div></div>
    <div className="report-finance-bars">
      {figures.map(figure => <button
        key={figure.key}
        type="button"
        aria-pressed={selected === figure.key}
        className="report-finance-row"
        onClick={() => setSelected(figure.key)}
      >
        <span>{figure.label}</span><strong>{euros.format(figure.amount)}</strong>
        <span className="report-finance-track" aria-hidden="true">
          <span style={{ width: Math.max(0, figure.amount) / limit * 100 + '%', background: figure.color }} />
        </span>
      </button>)}
    </div>
    <p className="report-chart-detail" aria-live="polite">{detail[selected]}</p>
  </section>
}

function Variances({ workspace, onIssueOpen, onViewChange }: ReportProps) {
  const groupId = useId()
  const issues = workspace.issues
    .map(issue => ({ ...issue, variance: Number(issue.actual_hours) - Number(issue.estimate_hours) }))
    .filter(issue => issue.variance > 0)
    .sort((left, right) => right.variance - left.variance)
    .slice(0, 5)
  return <section className="panel report-panel" aria-labelledby={groupId}>
    <div className="report-panel-head">
      <div><h2 id={groupId}>Mayores excesos de horas</h2><p>Tareas con más horas registradas que estimadas</p></div>
      {onViewChange && <button className="report-link report-link-icon" type="button" onClick={() => onViewChange('backlog')}>Ver backlog <ArrowUpRight size={13} aria-hidden="true" /></button>}
    </div>
    {issues.length ? <div className="report-table-wrap"><table className="report-table">
      <thead><tr><th scope="col">Elemento</th><th scope="col">Estimadas</th><th scope="col">Registradas</th><th scope="col">Desviación</th></tr></thead>
      <tbody>{issues.map(issue => <tr key={issue.id}>
        <td><span className="report-issue-key">{issue.key}</span>{onIssueOpen
          ? <button className="report-link report-issue-title" type="button" onClick={() => onIssueOpen(issue.id)}>{issue.title}</button>
          : <span className="report-issue-title">{issue.title}</span>}</td>
        <td>{hours(issue.estimate_hours)}</td><td>{hours(issue.actual_hours)}</td>
        <td className="report-negative">{signedHours(issue.variance)}</td>
      </tr>)}</tbody>
    </table></div> : <p className="report-empty">Ningún elemento ha superado su estimación.</p>}
  </section>
}

export function Dashboard(props: ReportProps) {
  const { actual_hours, estimated_hours, variance_hours, margin_percent, revenue, profit } = props.workspace.metrics
  const cards = [
    { title: 'Horas estimadas', value: hours(estimated_hours), hint: 'Previsión del proyecto', tone: 'slate' },
    { title: 'Horas registradas', value: hours(actual_hours), hint: 'Partes de trabajo imputados', tone: 'blue' },
    { title: 'Desviación de esfuerzo', value: signedHours(variance_hours), hint: 'Registradas menos estimadas', tone: variance_hours > 0 ? 'red' : 'mint' },
    { title: 'Margen del proyecto', value: margin_percent !== null ? percentage(margin_percent) : '—', hint: revenue > 0 ? euros.format(profit) + ' de beneficio' : 'Sin ingresos configurados', tone: profit < 0 ? 'red' : 'mint' },
  ]

  return <div className="report-stack">
    <dl className="report-kpis">
      {cards.map(card => <div key={card.title} className={'panel report-kpi report-tone-' + card.tone}>
        <dt>{card.title}</dt><dd>{card.value}</dd><dd>{card.hint}</dd>
      </div>)}
    </dl>
    <div className="report-dashboard-grid">
      <EffortChart workspace={props.workspace} />
      <StatusChart {...props} key={props.workspace.project.id} />
    </div>
    <div className="report-dashboard-grid report-dashboard-grid--lower">
      <Variances {...props} />
      <FinanceChart workspace={props.workspace} />
    </div>
  </div>
}

type ScheduledIssue = { issue: Issue; window: ReturnType<typeof issueWindow> }

function edgeStyle(x: number, y: number, width: number, height: number): CSSProperties {
  return { left: x, top: y, width, height }
}

const ganttRowHeight = 44

function ganttScrollOffset(canvas: HTMLDivElement, labelWidth: number, daysFromStart: number, dayWidth: number) {
  const timelineViewport = canvas.clientWidth - labelWidth
  return Math.max(0, (daysFromStart + 0.5) * dayWidth - timelineViewport / 2)
}

function GanttDependency({ from, to, origin, dayWidth }: {
  from: { row: number; columns: NonNullable<ScheduledIssue['window']> }
  to: { row: number; columns: NonNullable<ScheduledIssue['window']> }
  origin: number
  dayWidth: number
}) {
  const fromX = (from.columns.end - origin + 1) * dayWidth - 3
  const toX = (to.columns.start - origin) * dayWidth + 3
  const fromY = (from.row + 0.5) * ganttRowHeight
  const toY = (to.row + 0.5) * ganttRowHeight
  const elbowX = Math.max(fromX + 8, (fromX + toX) / 2)
  const outsideTrack = toX <= fromX + 14
  const floorY = toY - 17
  const destinationX = outsideTrack ? Math.max(0, toX - 7) : elbowX

  return <div className="report-gantt-edge" aria-hidden="true">
    <span style={edgeStyle(fromX, fromY, elbowX - fromX, 1)} />
    {outsideTrack && <>
      <span style={edgeStyle(elbowX, Math.min(fromY, floorY), 1, Math.abs(floorY - fromY) + 1)} />
      <span style={edgeStyle(destinationX, floorY, elbowX - destinationX, 1)} />
      <span style={edgeStyle(destinationX, floorY, 1, toY - floorY + 1)} />
    </>}
    {!outsideTrack && <span style={edgeStyle(elbowX, Math.min(fromY, toY), 1, Math.abs(toY - fromY) + 1)} />}
    <span style={edgeStyle(destinationX, toY, Math.max(1, toX - destinationX), 1)} />
    <i style={{ left: toX - 4, top: toY - 3 }} />
  </div>
}

export function Gantt({ workspace, onIssueOpen }: ReportProps) {
  const [scale, setScale] = useState<'days' | 'weeks'>('weeks')
  const [onlyScheduled, setOnlyScheduled] = useState(false)
  const [selectedIssueId, setSelectedIssueId] = useState<number | null>(null)
  const [windowStart, setWindowStart] = useState<number | null>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const labelColumn = useRef<HTMLDivElement>(null)
  const hasInitialPosition = useRef(false)
  const today = todayNumber()
  const scheduledIssues = useMemo(() => workspace.issues.map(issue => ({
    issue,
    window: issueWindow(issue.start_date, issue.due_date),
  })), [workspace.issues])
  const visibleIssues = onlyScheduled ? scheduledIssues.filter(item => item.window) : scheduledIssues
  const withDates = scheduledIssues.flatMap(item => item.window ? [item.window] : [])
  const { dependencies } = workspace
  const nameById = new Map(workspace.issues.map(issue => [issue.id, issue.key]))
  const prerequisitesById = new Map<number, string[]>()
  for (const edge of dependencies) {
    const names = prerequisitesById.get(edge.issue_id) ?? []
    names.push(nameById.get(edge.depends_on_id) ?? '#' + edge.depends_on_id)
    prerequisitesById.set(edge.issue_id, names)
  }
  const rows = new Map(visibleIssues.map(({ issue, window }, index) => [issue.id, { row: index, columns: window }]))
  const visibleDayLimit = scale === 'weeks' ? 182 : 84
  const firstRange = ganttRange(withDates, today, visibleDayLimit, windowStart)
  const range = windowStart === null && today > firstRange.lastDay && today <= firstRange.projectEnd
    ? ganttRange(withDates, today, visibleDayLimit, mondayOf(today) - 7)
    : firstRange
  const { projectStart, projectEnd, days, latestStart, origin, lastDay } = range
  const dayWidth = scale === 'weeks' ? 16 : 42
  const timelineWidth = days * dayWidth
  const todayOffset = today - origin
  const isTodayOnTrack = todayOffset >= 0 && todayOffset < days
  const includesToday = today >= projectStart && today <= projectEnd
  const periodCount = scale === 'weeks' ? Math.ceil(days / 7) : days
  const labelStep = scale === 'weeks' ? 7 : 1
  const months = []
  for (let cursor = origin; cursor <= lastDay;) {
    const monthStart = dateFromDay(cursor)
    const nextMonth = monthStart.setUTCMonth(monthStart.getUTCMonth() + 1, 1) / 86_400_000
    months.push({ start: cursor, end: Math.min(nextMonth, lastDay + 1) })
    cursor = nextMonth
  }
  const selectedIssue = workspace.issues.find(issue => issue.id === selectedIssueId)

  useLayoutEffect(() => {
    if (!canvas.current || hasInitialPosition.current) return
    hasInitialPosition.current = true
    if (isTodayOnTrack) {
      canvas.current.scrollLeft = ganttScrollOffset(canvas.current, labelColumn.current?.clientWidth ?? 0, todayOffset, dayWidth)
    }
  }, [dayWidth, isTodayOnTrack, todayOffset, visibleIssues.length])

  function moveWindow(start: number, focusDay?: number) {
    const nextOrigin = Math.min(latestStart, Math.max(projectStart, start))
    setWindowStart(nextOrigin)
    if (canvas.current) {
      canvas.current.scrollLeft = focusDay === undefined ? 0
        : ganttScrollOffset(canvas.current, labelColumn.current?.clientWidth ?? 0, focusDay - nextOrigin, dayWidth)
    }
  }

  function revealToday() {
    moveWindow(isTodayOnTrack ? origin : mondayOf(today), today)
  }

  return <div className="report-stack">
    <section className="panel report-panel report-gantt" aria-label="Planificación del proyecto">
      <div className="report-panel-head report-gantt-head">
        <div><h2>Planificación</h2><p>{longDay(origin)} – {longDay(lastDay)}</p></div>
        <div className="report-gantt-controls">
          <label className="report-checkbox"><input type="checkbox" checked={onlyScheduled} onChange={event => setOnlyScheduled(event.target.checked)} /> Solo con fecha</label>
          <button type="button" className="report-button" disabled={!includesToday || !visibleIssues.length} onClick={revealToday}>Ir a hoy</button>
          <div className="report-switch" role="group" aria-label="Escala del Gantt">
            <button type="button" aria-pressed={scale === 'weeks'} onClick={() => setScale('weeks')}>Semanas</button>
            <button type="button" aria-pressed={scale === 'days'} onClick={() => setScale('days')}>Días</button>
          </div>
        </div>
      </div>
      {latestStart > projectStart && <div className="report-gantt-controls report-gantt-jump">
        <button type="button" className="report-button" disabled={origin === projectStart} onClick={() => moveWindow(origin - days)}>Tramo anterior</button>
        <button type="button" className="report-button" disabled={lastDay === projectEnd} onClick={() => moveWindow(origin + days)}>Tramo siguiente</button>
        <label className="report-gantt-date">
          Ir a una fecha
          <input type="date" onChange={event => {
            const date = dayNumber(event.currentTarget.value)
            if (date !== undefined) moveWindow(mondayOf(date), date)
          }} />
        </label>
      </div>}
      {visibleIssues.length ? <div className="report-gantt-scroll" ref={canvas} tabIndex={0} role="region" aria-label="Cronograma desplazable">
        <div className="report-gantt-grid" style={{
          '--report-gantt-width': timelineWidth + 'px',
          '--report-day-width': dayWidth + 'px',
          '--report-gantt-row': ganttRowHeight + 'px',
        } as CSSProperties}>
          <div className="report-gantt-issue-header" ref={labelColumn}>Elemento</div>
          <div className="report-gantt-period" aria-hidden="true">
            <div className="report-gantt-months">
              {months.map(month => <span key={month.start} style={{ width: (month.end - month.start) * dayWidth }}>{monthDates.format(dateFromDay(month.start))}</span>)}
            </div>
            <div className="report-gantt-dates">
              {Array.from({ length: periodCount }, (_, index) => {
                const day = origin + index * labelStep
                return <span key={day} style={{ width: dayWidth * labelStep }}>
                  {scale === 'days' ? dateFromDay(day).getUTCDate() : shortDay(day)}
                </span>
              })}
            </div>
          </div>
          {visibleIssues.map(({ issue, window }) => {
            const prerequisites = prerequisitesById.get(issue.id) ?? []
            const description = [
              window ? longDay(window.start) + ' – ' + longDay(window.end) : 'Sin fechas',
              prerequisites.length ? 'Depende de ' + prerequisites.join(', ') : '',
            ].filter(Boolean).join('. ')
            const visibleWindow = window && window.start <= lastDay && window.end >= origin
              ? { start: Math.max(origin, window.start), end: Math.min(lastDay, window.end) }
              : null
            return <div className="report-gantt-row" key={issue.id}>
              <div className={'report-gantt-issue' + (issue.parent_id ? ' report-gantt-child' : '')}>
                <button type="button" title={description} onClick={() => onIssueOpen ? onIssueOpen(issue.id) : setSelectedIssueId(issue.id)}>
                  <span className="report-issue-key">{issue.key}</span><span>{issue.title}</span>
                  <span className="report-sr">{description}</span>
                </button>
              </div>
              <div className="report-gantt-track" aria-hidden="true">
                {visibleWindow
                  ? <div className="report-gantt-bar" title={issue.key + ' · ' + description} style={{
                    left: (visibleWindow.start - origin) * dayWidth + 3,
                    width: Math.max(4, (visibleWindow.end - visibleWindow.start + 1) * dayWidth - 6),
                    background: statusColors[issue.status],
                  }} />
                  : <span className="report-gantt-no-date">{window ? 'Fuera del tramo' : 'Sin fechas'}</span>}
              </div>
            </div>
          })}
          <div className="report-gantt-overlay" aria-hidden="true">
            {isTodayOnTrack && <span className="report-gantt-today" style={{ left: (todayOffset + 0.5) * dayWidth }} />}
            {dependencies.map(edge => {
              const from = rows.get(edge.depends_on_id)
              const to = rows.get(edge.issue_id)
              if (!from?.columns || !to?.columns) return null
              if (from.columns.end < origin || from.columns.end > lastDay || to.columns.start < origin || to.columns.start > lastDay) return null
              return <GanttDependency
                key={edge.id}
                from={{ row: from.row, columns: from.columns }}
                to={{ row: to.row, columns: to.columns }}
                origin={origin}
                dayWidth={dayWidth}
              />
            })}
          </div>
        </div>
      </div> : <p className="report-empty">{onlyScheduled ? 'No hay elementos con fechas asignadas.' : 'Todavía no hay elementos que planificar.'}</p>}
      <div className="report-gantt-legend">
        {statuses.map(status => <StatusPill status={status} key={status} />)}
        {isTodayOnTrack && <span className="report-gantt-legend-today">Hoy</span>}
      </div>
    </section>
    <section className="panel report-panel" aria-label="Dependencias">
      <div className="report-panel-head"><div><h2>Dependencias</h2><p>{dependencies.length} {dependencies.length === 1 ? 'relación' : 'relaciones'} en el proyecto</p></div></div>
      {dependencies.length ? <ul className="report-dependency-list">
        {dependencies.map(edge => <li key={edge.id}>
          <button className="report-link" type="button" onClick={() => onIssueOpen ? onIssueOpen(edge.issue_id) : setSelectedIssueId(edge.issue_id)}>{nameById.get(edge.issue_id) ?? '#' + edge.issue_id}</button>
          <span>depende de</span>
          <button className="report-link" type="button" onClick={() => onIssueOpen ? onIssueOpen(edge.depends_on_id) : setSelectedIssueId(edge.depends_on_id)}>{nameById.get(edge.depends_on_id) ?? '#' + edge.depends_on_id}</button>
        </li>)}
      </ul> : <p className="report-empty">Todavía no se han definido dependencias.</p>}
      {selectedIssue && <p className="report-chart-detail" aria-live="polite">
        <strong>{selectedIssue.key} · {selectedIssue.title}</strong>
        <StatusPill status={selectedIssue.status} />
      </p>}
    </section>
  </div>
}

const entityLabels: Record<string, string> = {
  issue: 'Elemento', project: 'Proyecto', sprint: 'Sprint', time_entry: 'Parte de horas',
  dependency: 'Dependencia', member: 'Miembro', project_member: 'Miembro', import: 'Importación',
}

const actionLabels: Record<string, string> = {
  created: 'Creación', create: 'Creación', updated: 'Actualización', update: 'Actualización',
  deleted: 'Eliminación', delete: 'Eliminación', imported: 'Importación', import: 'Importación',
  added: 'Alta', removed: 'Baja', moved: 'Movimiento',
}

const historyFields: Record<string, string> = {
  title: 'Título', name: 'Nombre', description: 'Descripción', role: 'Rol',
  type: 'Tipo', status: 'Estado', priority: 'Prioridad', key: 'Clave',
  estimate_hours: 'Horas estimadas', hours: 'Horas', work_date: 'Fecha trabajada',
  budget: 'Presupuesto', revenue: 'Ingresos', hourly_cost: 'Coste por hora',
  start_date: 'Fecha de inicio', due_date: 'Fecha límite', end_date: 'Fecha de cierre',
  parent_id: 'Elemento superior', issue_id: 'Elemento', depends_on_id: 'Depende de',
  sprint_id: 'Sprint', assignee_id: 'Responsable', position: 'Posición',
  issues_created: 'Elementos creados', sprints_created: 'Sprints creados',
  dependencies_created: 'Dependencias creadas', time_entries_created: 'Partes de horas creados',
}

function entityName(entry: HistoryEntry) {
  return entityLabels[entry.entity_type] ?? entry.entity_type
}

function actionName(entry: HistoryEntry) {
  return actionLabels[entry.action] ?? entry.action
}

function historySubject(entry: HistoryEntry, issues: Issue[]) {
  if (entry.entity_type === 'issue') {
    const issue = issues.find(item => item.id === entry.entity_id)
    if (issue) return issue.key
  }
  return entityName(entry) + (entry.entity_id ? ' #' + entry.entity_id : '')
}

function auditTimestamp(date: string) {
  const iso = date.replace(' ', 'T')
  return Date.parse(/[Zz]|[+\-]\d{2}:\d{2}$/.test(iso) ? iso : iso + 'Z')
}

function changeValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Sí' : 'No'
  if (typeof value === 'number') return numbers.format(value)
  if (field === 'status' && typeof value === 'string') return statusLabels[value as Status] ?? value
  if (typeof value === 'string') return value
  return JSON.stringify(value)
}

function HistoryChanges({ changes }: { changes: Record<string, unknown> }) {
  return <dl className="report-history-changes">
    {Object.entries(changes).map(([field, value]) => {
      const difference = value && typeof value === 'object' && 'before' in value && 'after' in value ? value : null
      return <div key={field}>
        <dt>{historyFields[field] ?? field}</dt>
        <dd>{difference ? <>
          {changeValue(field, difference.before)} <span aria-label="cambia a">→</span> {changeValue(field, difference.after)}
        </> : changeValue(field, value)}</dd>
      </div>
    })}
  </dl>
}

export function History({ workspace }: ReportProps) {
  const [entity, setEntity] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [older, setOlder] = useState<HistoryEntry[]>([])
  const [historyPage, setHistoryPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [moreAvailable, setMoreAvailable] = useState(true)
  const [loadError, setLoadError] = useState('')
  const fieldId = useId()
  const matches = Array.from(new Map([...older, ...workspace.history].map(entry => [entry.id, entry])).values())
  const entities = Array.from(new Set(matches.map(entry => entry.entity_type))).sort()
  const pageSize = 15
  const apiPageSize = 100
  const search = query.trim().toLocaleLowerCase('es-ES')
  const entries = matches
    .filter(entry => !entity || entry.entity_type === entity)
    .filter(entry => !search || [historySubject(entry, workspace.issues), entityName(entry), actionName(entry), entry.user_name].join(' ').toLocaleLowerCase('es-ES').includes(search))
    .sort((first, second) => auditTimestamp(second.created_at) - auditTimestamp(first.created_at) || second.id - first.id)
  const lastPage = Math.max(1, Math.ceil(entries.length / pageSize))
  const selectedPage = Math.min(page, lastPage)
  const visibleEntries = entries.slice((selectedPage - 1) * pageSize, selectedPage * pageSize)

  async function loadOlder() {
    setLoading(true)
    setLoadError('')
    try {
      const next = historyPage + 1
      const batch = await api.request<HistoryEntry[]>('/projects/' + workspace.project.id + '/history?page=' + next)
      setOlder(previous => [...previous, ...batch])
      setHistoryPage(next)
      setMoreAvailable(batch.length === apiPageSize)
    } catch (error) {
      setLoadError(errorText(error, 'No se pudo cargar más actividad.'))
    } finally {
      setLoading(false)
    }
  }

  return <section className="panel report-panel" aria-label="Historial de modificaciones">
    <div className="report-panel-head">
      <div><h2>Actividad del proyecto</h2><p>{entries.length} registros</p></div>
      <div className="report-history-filters">
        <label htmlFor={fieldId + '-type'} className="report-sr">Filtrar por tipo</label>
        <select id={fieldId + '-type'} value={entity} onChange={event => { setEntity(event.target.value); setPage(1) }}>
          <option value="">Todos los tipos</option>
          {entities.map(type => <option value={type} key={type}>{entityLabels[type] ?? type}</option>)}
        </select>
        <label htmlFor={fieldId + '-query'} className="report-sr">Buscar actividad</label>
        <input id={fieldId + '-query'} placeholder="Buscar actividad" type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(1) }} />
      </div>
    </div>
    {visibleEntries.length ? <div className="report-table-wrap"><table className="report-table report-history-table">
      <thead><tr><th scope="col">Fecha</th><th scope="col">Persona</th><th scope="col">Acción</th><th scope="col">Elemento</th><th scope="col">Detalle</th></tr></thead>
      <tbody>{visibleEntries.map(entry => {
        const timestamp = auditTimestamp(entry.created_at)
        return <tr key={entry.id}>
          <td>{Number.isFinite(timestamp) ? <time dateTime={entry.created_at}>{timestampDates.format(timestamp)}</time> : '—'}</td>
          <td>{entry.user_name || 'Sistema'}</td><td>{actionName(entry)}</td>
          <td className="report-issue-key">{historySubject(entry, workspace.issues)}</td>
          <td>{entry.changes && Object.keys(entry.changes).length
            ? <details><summary>Ver cambios</summary><HistoryChanges changes={entry.changes} /></details>
            : <span aria-label="Sin cambios registrados">—</span>}</td>
        </tr>
      })}</tbody>
    </table></div> : <p className="report-empty">{matches.length ? 'Ningún registro coincide con la búsqueda.' : 'Todavía no hay cambios registrados.'}</p>}
    {lastPage > 1 && <div className="report-pagination">
      <button className="report-button" type="button" disabled={selectedPage <= 1} onClick={() => setPage(selectedPage - 1)}>Anterior</button>
      <span>Página {selectedPage} de {lastPage}</span>
      <button className="report-button" type="button" disabled={selectedPage >= lastPage} onClick={() => setPage(selectedPage + 1)}>Siguiente</button>
    </div>}
    {workspace.history.length === apiPageSize && moreAvailable && <div className="report-pagination">
      <button className="report-button" type="button" disabled={loading} onClick={() => void loadOlder()}>{loading ? 'Cargando actividad…' : 'Cargar actividad anterior'}</button>
    </div>}
    {loadError && <p className="report-error" role="alert">{loadError}</p>}
  </section>
}

type ImportResult = {
  issues_created: number
  sprints_created: number
  dependencies_created: number
  time_entries_created: number
}

type FileSelection = { format: ExportFormat; data: string }

const transferFileSize = 2_000_000

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && !(error instanceof TypeError) && error.message ? error.message : fallback
}

export function ImportExport({ workspace, reload, canEdit }: ReportProps) {
  const [file, setFile] = useState<FileSelection | null>(null)
  const [exporting, setExporting] = useState<ExportFormat | null>(null)
  const [importing, setImporting] = useState(false)
  const [reading, setReading] = useState(false)
  const [exportMessage, setExportMessage] = useState('')
  const [exportError, setExportError] = useState('')
  const [importError, setImportError] = useState('')
  const [result, setResult] = useState<ImportResult | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const fieldId = useId()
  const url = '/projects/' + workspace.project.id

  async function exportData(format: ExportFormat) {
    setExporting(format)
    setExportMessage('')
    setExportError('')
    try {
      const response = await api.raw(url + '/export?format=' + format)
      const blob = await response.blob()
      const downloadUrl = URL.createObjectURL(blob)
      const download = document.createElement('a')
      download.href = downloadUrl
      download.download = 'meridiano-proyecto-' + workspace.project.id + '.' + format
      document.body.append(download)
      download.click()
      download.remove()
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 30_000)
      setExportMessage('Descarga ' + format.toUpperCase() + ' iniciada.')
    } catch (error) {
      setExportError(errorText(error, 'No se pudo exportar el proyecto.'))
    } finally {
      setExporting(null)
    }
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    setImportError('')
    setResult(null)
    setFile(null)
    const selected = event.currentTarget.files?.[0]
    if (!selected) return

    const extension = selected.name.split('.').pop()?.toLowerCase()
    if (extension !== 'json' && extension !== 'csv') {
      setImportError('Selecciona un archivo con extensión .json o .csv.')
      if (fileInput.current) fileInput.current.value = ''
      return
    }

    if (selected.size > transferFileSize) {
      setImportError('El tamaño máximo del archivo es 2 MB.')
      if (fileInput.current) fileInput.current.value = ''
      return
    }

    setReading(true)
    try {
      const data = (await selected.text()).replace(/^\uFEFF/, '')
      if (!data.trim()) throw new Error('El archivo está vacío.')
      if (extension === 'json') {
        try {
          JSON.parse(data)
        } catch {
          throw new Error('El archivo no contiene un JSON válido.')
        }
      }
      setFile({ format: extension, data })
    } catch (error) {
      setImportError(errorText(error, 'No se pudo leer el archivo seleccionado.'))
      if (fileInput.current) fileInput.current.value = ''
    } finally {
      setReading(false)
    }
  }

  async function importData() {
    if (!file || importing) return
    setImportError('')
    setResult(null)
    setImporting(true)
    try {
      const imported = await api.request<ImportResult>(url + '/import', {
        method: 'POST', body: { format: file.format, data: file.data },
      })
      setResult(imported)
      setFile(null)
      if (fileInput.current) fileInput.current.value = ''
      if (reload) {
        await reload().catch(() => setImportError('Los datos se han importado. Recarga el proyecto para ver los nuevos elementos.'))
      }
    } catch (error) {
      setImportError(errorText(error, 'No se pudo completar la importación.'))
    } finally {
      setImporting(false)
    }
  }

  return <div className="report-transfer-grid">
    <section className="panel report-panel" aria-label="Exportación de datos">
      <div className="report-panel-head"><div><h2>Exportar proyecto</h2><p>Descarga los datos de {workspace.project.name}.</p></div></div>
      <dl className="report-formats">
        <div><dt>JSON</dt><dd>Elementos, sprints, dependencias y partes de horas.</dd></div>
        <div><dt>CSV</dt><dd>Elementos y sus vínculos en formato de hoja de cálculo.</dd></div>
      </dl>
      <div className="report-transfer-actions">
        <button type="button" className="report-button report-button-primary" disabled={exporting !== null} onClick={() => void exportData('json')}>
          {exporting === 'json' ? 'Exportando JSON…' : 'Exportar JSON'}
        </button>
        <button type="button" className="report-button" disabled={exporting !== null} onClick={() => void exportData('csv')}>
          {exporting === 'csv' ? 'Exportando CSV…' : 'Exportar CSV'}
        </button>
      </div>
      {exportError && <p className="report-error" role="alert">{exportError}</p>}
      {exportMessage && <p className="report-success" role="status">{exportMessage}</p>}
    </section>
    <section className="panel report-panel" aria-label="Importación de datos">
      <div className="report-panel-head"><div><h2>Importar datos</h2><p>Añade elementos al proyecto actual desde un archivo JSON o CSV de hasta 2 MB.</p></div></div>
      {canEdit ? <>
        <label className="report-file" htmlFor={fieldId}>
          <span>Archivo de importación</span>
          <input ref={fileInput} id={fieldId} type="file" accept=".json,.csv,application/json,text/csv" disabled={importing || reading} onChange={event => void readFile(event)} />
        </label>
        <div className="report-transfer-actions">
          <button type="button" className="report-button report-button-primary" disabled={!file || importing || reading} onClick={() => void importData()}>
            {importing ? 'Importando…' : 'Importar datos'}
          </button>
        </div>
        {result && <p className="report-success" role="status">
          Importación completada: {result.issues_created} elementos, {result.sprints_created} sprints, {result.dependencies_created} dependencias y {result.time_entries_created} partes de horas.
        </p>}
        {importError && <p className="report-error" role="alert">{importError}</p>}
      </> : <p className="report-empty">La importación requiere permisos de gestión del proyecto.</p>}
    </section>
  </div>
}
