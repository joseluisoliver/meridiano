import { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, Plus, Search, X } from 'lucide-react';
import type { DragEvent, FormEvent, ReactNode } from 'react';
import { api, errorMessage } from '../api';
import type { Issue, Sprint, Workspace } from '../types';
import './work-views.css';

const columns: ReadonlyArray<{ id: Issue['status']; label: string }> = [
  { id: 'todo', label: 'Por hacer' },
  { id: 'in_progress', label: 'En curso' },
  { id: 'review', label: 'En revisión' },
  { id: 'done', label: 'Hecho' },
];

const priorities: Record<Issue['priority'], string> = {
  low: 'Baja', medium: 'Media', high: 'Alta', urgent: 'Urgente',
};
const issueTypes: Record<Issue['type'], string> = {
  epic: 'Épica', task: 'Tarea', subtask: 'Subtarea',
};
const sprintStatuses: Record<Sprint['status'], string> = {
  planned: 'Planificado', active: 'Activo', closed: 'Cerrado',
};
const dateFormat = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const numberFormat = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });

function formatDate(date: string) {
  return dateFormat.format(new Date(date.slice(0, 10) + 'T12:00:00'));
}

function today() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toLocaleUpperCase('es-ES');
}

function TypeBadge({ type }: { type: Issue['type'] }) {
  return <span className={'work-tag work-tag--' + type}>{issueTypes[type]}</span>;
}

function Priority({ value }: { value: Issue['priority'] }) {
  return <span className={'work-priority work-priority--' + value}><span aria-hidden="true" />{priorities[value]}</span>;
}

function Assignee({ name }: { name?: string }) {
  return name ? <span className="work-avatar" title={name} aria-label={name}>{initials(name)}</span> : null;
}

type View = 'board' | 'backlog' | 'sprints';
type IssueSelection = { id: number } | { id?: undefined; status?: Issue['status']; sprintId?: number; parentId?: number };
type SprintSelection = { id?: number };

interface Props {
  view: View;
  workspace: Workspace;
  canEdit: boolean;
  currentUserId?: number;
  onReload: () => void | Promise<void>;
  createSignal?: number;
  onCreateHandled?: () => void;
  openIssue?: { id: number; nonce: number };
  onIssueHandled?: () => void;
}

export function WorkViews({ view, workspace, canEdit, currentUserId, onReload, createSignal, onCreateHandled, openIssue, onIssueHandled }: Props) {
  const [issueSelection, setIssueSelection] = useState<IssueSelection | null>(null);
  const [sprintSelection, setSprintSelection] = useState<SprintSelection | null>(null);
  const [query, setQuery] = useState('');
  const [assignee, setAssignee] = useState('');
  const [type, setType] = useState('');
  const [sprintFilter, setSprintFilter] = useState('');
  const [dragged, setDragged] = useState<number | null>(null);
  const [target, setTarget] = useState<{ status: Issue['status']; before: number | null } | null>(null);
  const [pendingMove, setPendingMove] = useState(false);
  const pendingMoveRef = useRef(false);
  const [moveError, setMoveError] = useState('');
  const [notice, setNotice] = useState('');
  const [focusIssueId, setFocusIssueId] = useState<number | null>(null);
  const projectPath = '/projects/' + workspace.project.id;

  useEffect(() => {
    if (createSignal && canEdit) {
      setIssueSelection({});
      onCreateHandled?.();
    }
  }, [createSignal, canEdit, onCreateHandled]);

  useEffect(() => {
    if (openIssue && workspace.issues.some((issue) => issue.id === openIssue.id)) {
      setIssueSelection({ id: openIssue.id });
      onIssueHandled?.();
    }
  }, [openIssue, onIssueHandled, workspace.issues]);

  useEffect(() => {
    if (focusIssueId !== null && !pendingMove) {
      document.getElementById('work-move-' + focusIssueId)?.focus();
      setFocusIssueId(null);
    }
  }, [focusIssueId, pendingMove]);

  const normalizedQuery = query.trim().toLocaleLowerCase('es-ES');
  const matches = (issue: Issue) => (
    [issue.title, issue.key, issue.description ?? ''].some((value) => value.toLocaleLowerCase('es-ES').includes(normalizedQuery))
    && (!assignee || (assignee === 'unassigned' ? !issue.assignee_id : String(issue.assignee_id) === assignee))
    && (!type || issue.type === type)
  );
  const sortedIssues = [...workspace.issues].sort((a, b) => a.position - b.position || a.id - b.id);
  const issues = sortedIssues.filter((issue) => {
    if (!matches(issue)) return false;
    if (view === 'backlog') return !issue.sprint_id;
    if (sprintFilter === 'backlog') return !issue.sprint_id;
    return !sprintFilter || String(issue.sprint_id) === sprintFilter;
  });
  const selectedIssue = issueSelection?.id === undefined ? undefined : workspace.issues.find((issue) => issue.id === issueSelection.id);
  const selectedSprint = sprintSelection?.id === undefined ? undefined : workspace.sprints.find((sprint) => sprint.id === sprintSelection.id);

  function clearDrag() {
    setDragged(null);
    setTarget(null);
  }

  async function moveIssue(issueId: number, status: Issue['status'], before: number | null, preserveFocus = false) {
    if (pendingMoveRef.current || before === issueId) return;
    const issue = workspace.issues.find((item) => item.id === issueId);
    if (!issue) return;
    const fullColumn = sortedIssues.filter((item) => item.status === status);
    const currentIndex = fullColumn.findIndex((item) => item.id === issueId);
    if (currentIndex >= 0 && (fullColumn[currentIndex + 1]?.id ?? null) === before) return;
    pendingMoveRef.current = true;
    setPendingMove(true);
    setMoveError('');
    setNotice('');
    try {
      await api.request(projectPath + '/issues/' + issueId, { method: 'PATCH', body: { status, before_id: before } });
      await onReload();
      setNotice(issue.key + ' movida a «' + columns.find((column) => column.id === status)?.label + '».');
    } catch (error) {
      setMoveError(errorMessage(error));
    } finally {
      pendingMoveRef.current = false;
      if (preserveFocus) setFocusIssueId(issueId);
      setPendingMove(false);
    }
  }

  function allowDrop(event: DragEvent, status: Issue['status'], before: number | null) {
    if (!dragged || dragged === before) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    if (target?.status !== status || target.before !== before) setTarget({ status, before });
  }

  function drop(event: DragEvent, status: Issue['status'], before: number | null) {
    if (!dragged) return;
    event.preventDefault();
    event.stopPropagation();
    const card = event.dataTransfer.getData('application/x-meridiano-issue');
    clearDrag();
    if (Number(card) === dragged) void moveIssue(dragged, status, before);
  }

  function editIssue(id: number) {
    setIssueSelection({ id });
  }

  function changedFilters() {
    setQuery('');
    setAssignee('');
    setType('');
    setSprintFilter('');
  }

  return <div className="work-views">
    {moveError && <p className="work-error" role="alert">{moveError}</p>}
    <span className="work-sr-only" role="status">{notice}</span>
    {view !== 'sprints' && <div className="work-toolbar">
      <label className="work-search">
        <Search size={16} aria-hidden="true" />
        <input aria-label="Buscar actividades" placeholder="Buscar actividades…" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <select aria-label="Filtrar por responsable" value={assignee} onChange={(event) => setAssignee(event.target.value)}>
        <option value="">Responsables</option>
        <option value="unassigned">Sin responsable</option>
        {workspace.members.map((member) => <option key={member.user_id} value={member.user_id}>{member.name}</option>)}
      </select>
      <select aria-label="Filtrar por tipo" value={type} onChange={(event) => setType(event.target.value)}>
        <option value="">Tipos</option>
        {Object.entries(issueTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      {view === 'board' && <select aria-label="Filtrar por sprint" value={sprintFilter} onChange={(event) => setSprintFilter(event.target.value)}>
        <option value="">Sprints</option>
        <option value="backlog">Sin sprint</option>
        {workspace.sprints.map((sprint) => <option key={sprint.id} value={sprint.id}>{sprint.name}</option>)}
      </select>}
      {(query || assignee || type || (view === 'board' && sprintFilter)) &&
        <button type="button" className="work-button work-button--plain" onClick={changedFilters}>Limpiar filtros</button>}
      <span className="work-toolbar-count">{issues.length} {issues.length === 1 ? 'actividad' : 'actividades'}</span>
    </div>}
    {view === 'board' && <div className="work-board" aria-label="Tablero Kanban">
      {columns.map((column) => {
        const cards = issues.filter((issue) => issue.status === column.id);
        const hours = cards.reduce((sum, issue) => sum + Number(issue.estimate_hours ?? 0), 0);
        const endTarget = target?.status === column.id && target.before === null;
        return <section key={column.id} className={'work-column' + (endTarget ? ' work-column--target' : '')}
          data-testid={'kanban-column-' + column.id} aria-label={column.label}
          onDragOver={(event) => allowDrop(event, column.id, null)} onDrop={(event) => drop(event, column.id, null)}>
          <div className="work-column-heading">
            <span className={'work-status-dot work-status-dot--' + column.id} aria-hidden="true" />
            <h2>{column.label}</h2><span className="work-column-count">{cards.length}</span>
            {canEdit && <button className="work-icon-button" type="button" aria-label={'Nueva actividad en ' + column.label}
              onClick={() => setIssueSelection({ status: column.id })}><Plus size={16} aria-hidden="true" /></button>}
          </div>
          <div className="work-column-cards">
            {cards.map((issue) => {
              const member = workspace.members.find((candidate) => candidate.user_id === issue.assignee_id);
              return <article key={issue.id} className={'work-card' +
                (dragged === issue.id ? ' work-card--dragging' : '') +
                (target?.before === issue.id ? ' work-card--target' : '')} data-testid={'issue-card-' + issue.id}
                draggable={canEdit && !pendingMove}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('application/x-meridiano-issue', String(issue.id));
                  setDragged(issue.id);
                }}
                onDragEnd={clearDrag}
                onDragOver={(event) => allowDrop(event, column.id, issue.id)}
                onDrop={(event) => drop(event, column.id, issue.id)}>
                <div className="work-card-meta"><span className="work-key">{issue.key}</span><TypeBadge type={issue.type} /></div>
                <button type="button" className="work-issue-title" onClick={() => editIssue(issue.id)}>{issue.title}</button>
                <div className="work-card-foot">
                  <Priority value={issue.priority} />
                  {!!Number(issue.estimate_hours) && <span className="work-hours">{numberFormat.format(Number(issue.estimate_hours))} h</span>}
                  <Assignee name={member?.name} />
                </div>
                {canEdit && <span className="work-card-move">
                  <ChevronDown size={13} aria-hidden="true" />
                  <select id={'work-move-' + issue.id} aria-label={'Cambiar estado de ' + issue.key} title="Cambiar estado" value={issue.status} disabled={pendingMove}
                    onChange={(event) => void moveIssue(issue.id, event.target.value as Issue['status'], null, true)}>
                    {columns.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                  </select>
                </span>}
              </article>;
            })}
            {cards.length === 0 && <p className="work-column-empty">Sin actividades</p>}
          </div>
          {canEdit && <button type="button" className="work-add-card" onClick={() => setIssueSelection({ status: column.id })}><Plus size={16} aria-hidden="true" /> Añadir actividad</button>}
          <div className="work-column-footer">{numberFormat.format(hours)} h estimadas</div>
        </section>;
      })}
    </div>}
    {view === 'backlog' && <section className="work-box">
      <div className="work-section-heading"><h2>Actividades sin sprint</h2>
        {canEdit && <button type="button" className="work-button" onClick={() => setIssueSelection({})}><Plus size={16} aria-hidden="true" /> Añadir al backlog</button>}
      </div>
      <IssueTable issues={issues} workspace={workspace} onOpen={editIssue} />
    </section>}
    {view === 'sprints' && <section className="work-sprints">
      <div className="work-section-heading"><h2>Sprints del proyecto</h2>
        {canEdit && <button type="button" className="work-button work-button--primary" onClick={() => setSprintSelection({})}><Plus size={16} aria-hidden="true" /> Nuevo sprint</button>}
      </div>
      {workspace.sprints.map((sprint) => {
        const assigned = sortedIssues.filter((issue) => issue.sprint_id === sprint.id);
        const done = assigned.filter((issue) => issue.status === 'done').length;
        return <article className="work-box work-sprint" key={sprint.id}>
          <div className="work-sprint-info">
            <div className="work-sprint-description">
              <div className="work-sprint-name"><h3>{sprint.name}</h3><span className={'work-tag work-tag--sprint-' + sprint.status}>{sprintStatuses[sprint.status]}</span></div>
              {sprint.goal && <p>{sprint.goal}</p>}
              {(sprint.start_date || sprint.end_date) && <p className="work-date"><CalendarDays size={14} aria-hidden="true" /> {[sprint.start_date, sprint.end_date].filter(Boolean).map((date) => formatDate(date as string)).join(' – ')}</p>}
            </div>
            <div className="work-sprint-activity">
              <label>{done} de {assigned.length} completadas<progress max={assigned.length || 1} value={done} /></label>
              {canEdit && <button type="button" className="work-button" aria-label={'Editar sprint ' + sprint.name} onClick={() => setSprintSelection({ id: sprint.id })}>Editar sprint</button>}
            </div>
          </div>
          <IssueTable issues={assigned} workspace={workspace} onOpen={editIssue} />
          {canEdit && sprint.status !== 'closed' && <div className="work-sprint-add"><button type="button" className="work-button work-button--plain"
            onClick={() => setIssueSelection({ sprintId: sprint.id })}><Plus size={16} aria-hidden="true" /> Añadir actividad</button></div>}
        </article>;
      })}
      {!workspace.sprints.length && <div className="work-box work-empty">Todavía no hay sprints en este proyecto.</div>}
    </section>}
    {issueSelection && (issueSelection.id === undefined || selectedIssue) && <IssueDialog
      key={issueSelection.id ?? 'new'}
      issue={selectedIssue} selection={issueSelection} workspace={workspace} canEdit={canEdit} currentUserId={currentUserId}
      projectPath={projectPath} onClose={() => setIssueSelection(null)} onReload={onReload}
      onOpen={editIssue} onSubtask={(id) => setIssueSelection({ parentId: id })} />}
    {sprintSelection && (sprintSelection.id === undefined || selectedSprint) && <SprintDialog
      key={sprintSelection.id ?? 'new'} sprint={selectedSprint} projectPath={projectPath}
      onClose={() => setSprintSelection(null)} onReload={onReload} />}
  </div>;
}

function IssueTable({ issues, workspace, onOpen }: { issues: Issue[]; workspace: Workspace; onOpen: (id: number) => void }) {
  if (!issues.length) return <p className="work-empty">No hay actividades que mostrar.</p>;
  return <div className="work-table-scroll">
    <table className="work-table">
      <thead><tr><th>Actividad</th><th>Estado</th><th>Prioridad</th><th>Estimada</th><th>Real</th><th>Responsable</th></tr></thead>
      <tbody>{issues.map((issue) => {
        const member = workspace.members.find((candidate) => candidate.user_id === issue.assignee_id);
        return <tr key={issue.id}>
          <td><div className="work-table-title"><span className="work-key">{issue.key}</span>
            <button type="button" className="work-issue-title" onClick={() => onOpen(issue.id)}>{issue.title}</button>
            <TypeBadge type={issue.type} /></div></td>
          <td><span className="work-state"><span className={'work-status-dot work-status-dot--' + issue.status} />{columns.find((column) => column.id === issue.status)?.label}</span></td>
          <td><Priority value={issue.priority} /></td>
          <td>{numberFormat.format(Number(issue.estimate_hours ?? 0))} h</td>
          <td>{numberFormat.format(Number(issue.actual_hours ?? 0))} h</td>
          <td>{member ? <span className="work-state"><Assignee name={member.name} />{member.name}</span> : <span className="work-muted">Sin asignar</span>}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

function WorkDialog({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);
  return <dialog ref={dialog} className={'work-dialog' + (wide ? ' work-dialog--wide' : '')} aria-labelledby="work-dialog-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className="work-dialog-heading">
      <h2 id="work-dialog-title">{title}</h2>
      <button className="work-icon-button" type="button" aria-label="Cerrar diálogo" onClick={onClose}>
        <X size={19} aria-hidden="true" />
      </button>
    </div>
    {children}
  </dialog>;
}

interface IssueDraft {
  title: string;
  description: string;
  type: Issue['type'];
  status: Issue['status'];
  priority: Issue['priority'];
  parent_id: string;
  sprint_id: string;
  assignee_id: string;
  estimate_hours: string;
  start_date: string;
  due_date: string;
}

function draftFor(issue: Issue | undefined, selection: IssueSelection, workspace: Workspace): IssueDraft {
  if (issue) return {
    title: issue.title, description: issue.description ?? '', type: issue.type, status: issue.status,
    priority: issue.priority, parent_id: String(issue.parent_id ?? ''), sprint_id: String(issue.sprint_id ?? ''),
    assignee_id: String(issue.assignee_id ?? ''), estimate_hours: String(issue.estimate_hours ?? ''),
    start_date: issue.start_date?.slice(0, 10) ?? '', due_date: issue.due_date?.slice(0, 10) ?? '',
  };
  if (selection.id !== undefined) throw new Error('Actividad no encontrada');
  const parent = workspace.issues.find((candidate) => candidate.id === selection.parentId);
  const parentSprint = workspace.sprints.find((candidate) => candidate.id === parent?.sprint_id);
  return {
    title: '', description: '', type: parent?.type === 'task' ? 'subtask' : 'task', status: selection.status ?? 'todo',
    priority: 'medium', parent_id: String(parent?.id ?? ''), sprint_id: String(selection.sprintId ?? (parentSprint?.status !== 'closed' ? parentSprint?.id : '') ?? ''),
    assignee_id: '', estimate_hours: '', start_date: '', due_date: '',
  };
}

function issuePayload(draft: IssueDraft) {
  return {
    ...draft, title: draft.title.trim(), description: draft.description.trim() || null,
    parent_id: draft.parent_id ? Number(draft.parent_id) : null,
    sprint_id: draft.sprint_id ? Number(draft.sprint_id) : null,
    assignee_id: draft.assignee_id ? Number(draft.assignee_id) : null,
    estimate_hours: Number(draft.estimate_hours || 0),
    start_date: draft.start_date || null, due_date: draft.due_date || null,
  };
}

function changedFields<T extends Record<string, unknown>>(before: T, after: T) {
  return Object.fromEntries(Object.entries(after).filter(([field, value]) => before[field] !== value));
}

interface IssueDialogProps {
  issue?: Issue;
  selection: IssueSelection;
  workspace: Workspace;
  projectPath: string;
  canEdit: boolean;
  currentUserId?: number;
  onClose: () => void;
  onReload: () => void | Promise<void>;
  onOpen: (id: number) => void;
  onSubtask: (id: number) => void;
}

function IssueDialog({ issue, selection, workspace, projectPath, canEdit, currentUserId, onClose, onReload, onOpen, onSubtask }: IssueDialogProps) {
  const [draft, setDraft] = useState(() => draftFor(issue, selection, workspace));
  const initialDraft = useRef(draft);
  const [action, setAction] = useState<'hours' | 'dependency' | 'delete' | null>(null);
  const [confirmRemoval, setConfirmRemoval] = useState<{ path: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hours, setHours] = useState('');
  const [workDate, setWorkDate] = useState(today);
  const [note, setNote] = useState('');
  const [dependsOn, setDependsOn] = useState('');

  const path = projectPath + '/issues' + (issue ? '/' + issue.id : '');
  const parentCandidates = workspace.issues.filter((candidate) =>
    candidate.id !== issue?.id && (draft.type === 'task' ? candidate.type === 'epic' : candidate.type === 'task'));
  const children = issue ? workspace.issues.filter((candidate) => candidate.parent_id === issue.id) : [];
  const timeEntries = issue ? workspace.time_entries.filter((entry) => entry.issue_id === issue.id) : [];
  const prerequisites = issue ? workspace.dependencies.filter((entry) => entry.issue_id === issue.id) : [];
  const dependents = issue ? workspace.dependencies.filter((entry) => entry.depends_on_id === issue.id) : [];
  const dependencyCandidates = workspace.issues.filter((candidate) =>
    candidate.id !== issue?.id && !prerequisites.some((entry) => entry.depends_on_id === candidate.id));

  function change<Field extends keyof IssueDraft>(field: Field, value: IssueDraft[Field]) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  async function mutate(url: string, method: 'POST' | 'PATCH' | 'DELETE', body: unknown, after: () => void) {
    setBusy(true);
    setError('');
    try {
      await api.request(url, { method, body });
      await onReload();
      after();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function submitIssue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = issuePayload(draft);
    const updates = issue ? changedFields(issuePayload(initialDraft.current), payload) : payload;
    if (Object.keys(updates).length === 0) {
      onClose();
      return;
    }
    void mutate(path, issue ? 'PATCH' : 'POST', updates, onClose);
  }

  function submitHours(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void mutate(path + '/time-entries', 'POST', { hours: Number(hours), work_date: workDate, note: note.trim() || null }, () => {
      setHours('');
      setNote('');
      setAction(null);
    });
  }

  function submitDependency(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void mutate(path + '/dependencies', 'POST', { depends_on_id: Number(dependsOn) }, () => {
      setDependsOn('');
      setAction(null);
    });
  }

  function relatedIssue(id: number) {
    const related = workspace.issues.find((candidate) => candidate.id === id);
    return related && <button className="work-issue-title" type="button" onClick={() => onOpen(related.id)}>
      <span className="work-key">{related.key}</span> {related.title}
    </button>;
  }

  return <WorkDialog title={issue ? issue.key + ' · ' + issue.title : 'Nueva actividad'} wide={!!issue} onClose={onClose}>
    <div className="work-dialog-content">
      {error && <p className="work-error" role="alert">{error}</p>}
      <div className={'work-dialog-grid' + (issue ? ' work-dialog-grid--details' : '')}>
        <form className="work-form" onSubmit={submitIssue}>
          <fieldset disabled={!canEdit || busy}>
            <label className="work-form-wide">Título<input required maxLength={200} value={draft.title} onChange={(event) => change('title', event.target.value)} /></label>
            <label className="work-form-wide">Descripción<textarea rows={3} maxLength={10000} value={draft.description} onChange={(event) => change('description', event.target.value)} /></label>
            <label>Tipo<select value={draft.type} onChange={(event) => {
              const type = event.target.value as Issue['type'];
              setDraft((current) => ({ ...current, type, parent_id: '' }));
            }}>
              {Object.entries(issueTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select></label>
            <label>Estado<select value={draft.status} onChange={(event) => change('status', event.target.value as Issue['status'])}>
              {columns.map((column) => <option key={column.id} value={column.id}>{column.label}</option>)}
            </select></label>
            <label>Prioridad<select value={draft.priority} onChange={(event) => change('priority', event.target.value as Issue['priority'])}>
              {Object.entries(priorities).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select></label>
            <label>Responsable<select value={draft.assignee_id} onChange={(event) => change('assignee_id', event.target.value)}>
              <option value="">Sin asignar</option>
              {workspace.members.filter((member) => member.active || member.user_id === issue?.assignee_id)
                .map((member) => <option key={member.user_id} value={member.user_id}>{member.name}</option>)}
            </select></label>
            <label>Sprint<select value={draft.sprint_id} onChange={(event) => change('sprint_id', event.target.value)}>
              <option value="">Backlog</option>
              {workspace.sprints.map((sprint) => <option key={sprint.id} value={sprint.id}
                disabled={sprint.status === 'closed' && sprint.id !== issue?.sprint_id}>{sprint.name}</option>)}
            </select></label>
            <label>Horas estimadas<input value={draft.estimate_hours} type="number" min="0" max="99999.99" step="0.01"
              onChange={(event) => change('estimate_hours', event.target.value)} /></label>
            {draft.type !== 'epic' && <label className="work-form-wide">Actividad superior
              <select required={draft.type === 'subtask'} value={draft.parent_id} onChange={(event) => change('parent_id', event.target.value)}>
                <option value="">{draft.type === 'subtask' ? 'Selecciona la tarea' : 'Sin épica'}</option>
                {parentCandidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.key} · {candidate.title}</option>)}
              </select>
            </label>}
            <label>Fecha de inicio<input type="date" value={draft.start_date} onChange={(event) => change('start_date', event.target.value)} /></label>
            <label>Fecha límite<input type="date" value={draft.due_date} min={draft.start_date || undefined} onChange={(event) => change('due_date', event.target.value)} /></label>
          </fieldset>
          <div className="work-form-actions">
            {issue && canEdit && <button type="button" className="work-button work-button--danger" disabled={busy}
              onClick={() => { setConfirmRemoval(null); setAction('delete'); }}>Eliminar actividad</button>}
            <div className="work-form-actions-end">
              <button type="button" className="work-button" onClick={onClose}>{canEdit ? 'Cancelar' : 'Cerrar'}</button>
              {canEdit && <button type="submit" className="work-button work-button--primary" disabled={busy}>Guardar actividad</button>}
            </div>
          </div>
        </form>
        {issue && <aside className="work-issue-details" aria-label="Detalles de actividad">
          {issue.type !== 'subtask' && <section>
            <h3>{issue.type === 'epic' ? 'Tareas' : 'Subtareas'}</h3>
            {children.length ? <ul className="work-related">{children.map((child) => <li key={child.id}>{relatedIssue(child.id)}</li>)}</ul> : <p className="work-muted">{issue.type === 'epic' ? 'Sin tareas.' : 'Sin subtareas.'}</p>}
            {canEdit && <button className="work-button" type="button" onClick={() => onSubtask(issue.id)}><Plus size={16} aria-hidden="true" /> {issue.type === 'epic' ? 'Crear tarea' : 'Crear subtarea'}</button>}
          </section>}
          <section>
            <h3>Horas registradas <span>{numberFormat.format(Number(issue.actual_hours ?? 0))} h</span></h3>
            {timeEntries.length ? <ul className="work-related">{timeEntries.map((entry) => {
              const owner = workspace.members.find((member) => member.user_id === entry.user_id);
              return <li key={entry.id} className="work-entry">
                <div><strong>{numberFormat.format(Number(entry.hours))} h</strong> · {formatDate(entry.work_date)}{owner && ' · ' + owner.name}
                  {entry.note && <small>{entry.note}</small>}</div>
                {canEdit && (workspace.project.role === 'manager' || entry.user_id === currentUserId) &&
                  <button className="work-button work-button--plain work-button--danger" type="button"
                  aria-label={'Eliminar registro de ' + numberFormat.format(Number(entry.hours)) + ' horas'} disabled={busy}
                  onClick={() => { setAction(null); setConfirmRemoval({ path: projectPath + '/time-entries/' + entry.id, label: 'este registro de horas' }); }}>Eliminar</button>}
              </li>;
            })}</ul> : <p className="work-muted">Sin registros.</p>}
            {canEdit && action !== 'hours' && <button className="work-button" type="button" disabled={busy}
              onClick={() => { setConfirmRemoval(null); setAction('hours'); }}><Plus size={16} aria-hidden="true" /> Registrar horas</button>}
            {action === 'hours' && <form className="work-form work-mini-form" onSubmit={submitHours}>
              <fieldset disabled={busy}>
                <label>Horas<input type="number" min="0.01" max="24" step="0.01" required value={hours} onChange={(event) => setHours(event.target.value)} /></label>
                <label>Fecha del registro<input required type="date" max={today()} value={workDate} onChange={(event) => setWorkDate(event.target.value)} /></label>
                <label className="work-form-wide">Nota<textarea rows={2} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} /></label>
              </fieldset>
              <div className="work-mini-actions"><button className="work-button work-button--plain" type="button" onClick={() => setAction(null)}>Cancelar</button>
                <button className="work-button work-button--primary" disabled={busy} type="submit">Guardar horas</button></div>
            </form>}
          </section>
          <section>
            <h3>Dependencias</h3>
            {!prerequisites.length && !dependents.length && <p className="work-muted">Sin dependencias.</p>}
            {!!prerequisites.length && <div><p className="work-related-label">Depende de</p><ul className="work-related">
              {prerequisites.map((entry) => <li className="work-entry" key={entry.id}>{relatedIssue(entry.depends_on_id)}
                {canEdit && <button className="work-button work-button--plain work-button--danger" type="button"
                  aria-label="Quitar dependencia" disabled={busy} onClick={() => { setAction(null); setConfirmRemoval({
                    path: projectPath + '/dependencies/' + entry.id, label: 'esta dependencia',
                  }); }}>Quitar</button>}
              </li>)}
            </ul></div>}
            {!!dependents.length && <div><p className="work-related-label">Bloquea a</p><ul className="work-related">
              {dependents.map((entry) => <li key={entry.id}>{relatedIssue(entry.issue_id)}</li>)}
            </ul></div>}
            {canEdit && action !== 'dependency' && dependencyCandidates.length > 0 && <button className="work-button" type="button" disabled={busy}
              onClick={() => { setConfirmRemoval(null); setAction('dependency'); }}><Plus size={16} aria-hidden="true" /> Añadir dependencia</button>}
            {action === 'dependency' && <form className="work-form work-mini-form" onSubmit={submitDependency}>
              <fieldset disabled={busy}><label className="work-form-wide">Depende de<select required value={dependsOn} onChange={(event) => setDependsOn(event.target.value)}>
                <option value="">Selecciona la actividad</option>
                {dependencyCandidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.key} · {candidate.title}</option>)}
              </select></label></fieldset>
              <div className="work-mini-actions"><button className="work-button work-button--plain" type="button" onClick={() => setAction(null)}>Cancelar</button>
                <button className="work-button work-button--primary" disabled={busy} type="submit">Guardar dependencia</button></div>
            </form>}
          </section>
        </aside>}
      </div>
      {(action === 'delete' || confirmRemoval) && <div className="work-confirm">
        <p>¿Eliminar {confirmRemoval?.label ?? 'esta actividad'}?</p>
        <button type="button" className="work-button" onClick={() => { setAction(null); setConfirmRemoval(null); }}>Cancelar</button>
        <button type="button" className="work-button work-button--danger" disabled={busy}
          onClick={() => void mutate(confirmRemoval?.path ?? path, 'DELETE', undefined, confirmRemoval ? () => setConfirmRemoval(null) : onClose)}>Confirmar eliminación</button>
      </div>}
    </div>
  </WorkDialog>;
}

interface SprintDialogProps {
  sprint?: Sprint;
  projectPath: string;
  onClose: () => void;
  onReload: () => void | Promise<void>;
}

function SprintDialog({ sprint, projectPath, onClose, onReload }: SprintDialogProps) {
  const [name, setName] = useState(sprint?.name ?? '');
  const [goal, setGoal] = useState(sprint?.goal ?? '');
  const [status, setStatus] = useState<Sprint['status']>(sprint?.status ?? 'planned');
  const [startDate, setStartDate] = useState(sprint?.start_date?.slice(0, 10) ?? '');
  const [endDate, setEndDate] = useState(sprint?.end_date?.slice(0, 10) ?? '');
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const path = projectPath + '/sprints' + (sprint ? '/' + sprint.id : '');

  const values = {
    name: name.trim(), goal: goal.trim() || null, status, start_date: startDate || null, end_date: endDate || null,
  };
  const initialValues = useRef(values);

  async function save(method: 'POST' | 'PATCH' | 'DELETE') {
    setError('');
    setBusy(true);
    try {
      const body = method === 'POST' ? values : method === 'PATCH' ? changedFields(initialValues.current, values) : undefined;
      if (body && Object.keys(body).length === 0) {
        onClose();
        return;
      }
      await api.request(path, { method, body });
      await onReload();
      onClose();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return <WorkDialog title={sprint ? 'Editar sprint' : 'Nuevo sprint'} onClose={onClose}>
    <div className="work-dialog-content">
      {error && <p className="work-error" role="alert">{error}</p>}
      <form className="work-form" onSubmit={(event) => { event.preventDefault(); void save(sprint ? 'PATCH' : 'POST'); }}>
        <fieldset disabled={busy}>
          <label className="work-form-wide">Nombre del sprint<input required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="work-form-wide">Objetivo<textarea rows={3} maxLength={5000} value={goal} onChange={(event) => setGoal(event.target.value)} /></label>
          <label className="work-form-wide">Estado del sprint<select value={status} onChange={(event) => setStatus(event.target.value as Sprint['status'])}>
            {Object.entries(sprintStatuses).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <label>Fecha de inicio<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
          <label>Fecha de fin<input type="date" value={endDate} min={startDate || undefined} onChange={(event) => setEndDate(event.target.value)} /></label>
        </fieldset>
        <div className="work-form-actions">
          {sprint && <button className="work-button work-button--danger" type="button" disabled={busy} onClick={() => setConfirm(true)}>Eliminar sprint</button>}
          <div className="work-form-actions-end">
            <button type="button" className="work-button" onClick={onClose}>Cancelar</button>
            <button type="submit" className="work-button work-button--primary" disabled={busy}>Guardar sprint</button>
          </div>
        </div>
      </form>
      {confirm && <div className="work-confirm"><p>¿Eliminar este sprint?</p>
        <button className="work-button" type="button" onClick={() => setConfirm(false)}>Cancelar</button>
        <button className="work-button work-button--danger" type="button" disabled={busy} onClick={() => void save('DELETE')}>Confirmar eliminación</button>
      </div>}
    </div>
  </WorkDialog>;
}
