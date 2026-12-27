import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowUpRight, Boxes, FolderPlus, Pencil, Plus, Search, ShieldCheck, Trash2, UserPlus } from 'lucide-react'
import { api, errorMessage } from '../api'
import type { GlobalRole, Project, ProjectMember, ProjectRole, User, Workspace } from '../types'
import { Avatar, Badge, Button, EmptyState, ErrorNotice, FormActions, Modal, formatMoney, readForm } from '../ui'

const colors = [
  {value: '#6d4aff', label: 'Violeta'}, {value: '#138fe8', label: 'Azul'},
  {value: '#15885d', label: 'Verde'}, {value: '#dd7322', label: 'Naranja'},
  {value: '#d3447c', label: 'Rosa'}, {value: '#64748b', label: 'Pizarra'},
]

export const roleNames: Record<ProjectRole, string> = {manager: 'Responsable', editor: 'Editor', viewer: 'Lector'}
const globalRoleNames: Record<GlobalRole, string> = {admin: 'Administrador', member: 'Miembro'}
const projectRoleDescriptions: Record<ProjectRole, string> = {
  manager: 'Configura el proyecto, gestiona accesos y edita el trabajo.',
  editor: 'Gestiona actividades, sprints y registros de tiempo.',
  viewer: 'Consulta el trabajo y los informes del proyecto.',
}

export function ProjectGlyph({project, size}: {project: Pick<Project, 'key' | 'color'>; size?: number}) {
  return <span className="project-glyph" style={{backgroundColor: /^#[0-9a-f]{6}$/i.test(project.color) ? project.color : '#6747eb', width: size, height: size}} aria-hidden="true">{project.key.slice(0, 2)}</span>
}

function useOperation(onSuccess: () => void | Promise<void>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(operation: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await operation()
      await onSuccess()
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return {run, busy, error}
}

function ProjectForm({project, onClose, onSaved}: {project?: Project; onClose: () => void; onSaved: (project: Project) => void | Promise<void>}) {
  const operation = useOperation(onClose)
  const currentColor = project?.color.toLowerCase() ?? colors[0].value
  const projectColors = colors.some(color => color.value === currentColor) ? colors : [...colors, {value: currentColor, label: 'Color actual'}]

  function submit(event: FormEvent<HTMLFormElement>) {
    const form = readForm(event)
    const body = {
      name: String(form.get('name')).trim(),
      key: String(form.get('key')).trim().toUpperCase(),
      description: String(form.get('description')).trim() || null,
      color: String(form.get('color')),
      budget: Number(form.get('budget')),
      revenue: Number(form.get('revenue')),
      hourly_cost: Number(form.get('hourly_cost')),
    }
    void operation.run(async () => {
      const result = await api.request<Project>(project ? `/projects/${project.id}` : '/projects', {method: project ? 'PATCH' : 'POST', body})
      await onSaved(result)
    })
  }

  return <Modal title={project ? 'Editar proyecto' : 'Crear proyecto'} onClose={onClose} description="Identifica el proyecto y configura los datos para el seguimiento económico.">
    <form className="form-stack" onSubmit={submit}>
      <div className="form-grid form-grid--key">
        <label className="field">Nombre<input name="name" required maxLength={120} defaultValue={project?.name} autoFocus placeholder="Ej. Rediseño web" /></label>
        <label className="field">Clave<input name="key" required minLength={2} maxLength={10} pattern="[A-Za-z][A-Za-z0-9]{1,9}" defaultValue={project?.key} placeholder="WEB" className="uppercase" aria-describedby="project-key-hint" /><small id="project-key-hint">Prefijo de actividades</small></label>
      </div>
      <label className="field">Descripción<textarea name="description" rows={3} maxLength={5000} defaultValue={project?.description ?? ''} /></label>
      <fieldset className="color-field">
        <legend>Color del proyecto</legend>
        <div className="color-choices">{projectColors.map(color => <label key={color.value} className="color-choice" title={color.label}>
          <input type="radio" name="color" value={color.value} defaultChecked={color.value === currentColor} aria-label={color.label} />
          <span style={{backgroundColor: color.value}} aria-hidden="true" />
        </label>)}</div>
      </fieldset>
      <div className="form-grid form-grid--three">
        <label className="field">Presupuesto (€)<input type="number" step="0.01" min="0" max="999999999.99" name="budget" defaultValue={project?.budget ?? 0} required /></label>
        <label className="field">Ingresos (€)<input type="number" step="0.01" min="0" max="999999999.99" name="revenue" defaultValue={project?.revenue ?? 0} required /></label>
        <label className="field">Coste por hora (€)<input type="number" step="0.01" min="0" max="999999.99" name="hourly_cost" defaultValue={project?.hourly_cost ?? 0} required /></label>
      </div>
      <ErrorNotice>{operation.error}</ErrorNotice>
      <FormActions onCancel={onClose} busy={operation.busy} label={project ? 'Guardar cambios' : 'Crear proyecto'} />
    </form>
  </Modal>
}

function ConfirmRemoval({title, description, label, onClose, onRemove}: {title: string; description: string; label: string; onClose: () => void; onRemove: () => Promise<void>}) {
  const operation = useOperation(onClose)
  return <Modal title={title} description={description} onClose={onClose}>
    <ErrorNotice>{operation.error}</ErrorNotice>
    <div className="form-actions"><Button onClick={onClose} disabled={operation.busy}>Cancelar</Button><Button variant="danger" busy={operation.busy} onClick={() => {void operation.run(onRemove)}}>{label}</Button></div>
  </Modal>
}

export function Projects({projects, selectedId, onSelect, onChange}: {
  projects: Project[]
  selectedId: number | null
  onSelect: (id: number) => void
  onChange: (select?: number) => void | Promise<void>
}) {
  const [form, setForm] = useState<Project | 'create' | null>(null)
  const [removal, setRemoval] = useState<Project | null>(null)
  const [query, setQuery] = useState('')
  const filtered = projects.filter(project => `${project.name} ${project.key}`.toLocaleLowerCase('es').includes(query.trim().toLocaleLowerCase('es')))

  return <section aria-label="Gestión de proyectos">
    <div className="toolbar admin-toolbar">
      <label className="search-field"><Search size={17} aria-hidden="true" /><input value={query} onChange={event => setQuery(event.target.value)} aria-label="Filtrar proyectos" placeholder="Filtrar proyectos" /></label>
      <Button variant="primary" icon={<Plus size={16} aria-hidden="true" />} onClick={() => setForm('create')}>Nuevo proyecto</Button>
    </div>
    {filtered.length ? <div className="project-cards">{filtered.map(project => <article className="panel project-card" key={project.id}>
      <div className="project-card__top">
        <ProjectGlyph project={project} size={44} />
        {project.id === selectedId ? <Badge tone="violet">Proyecto actual</Badge> : <Badge>{roleNames[project.role]}</Badge>}
      </div>
      <h2>{project.name}</h2><p>{project.description || 'Sin descripción.'}</p>
      <div className="project-card__data"><span>Clave<strong>{project.key}</strong></span><span>Presupuesto<strong>{formatMoney(project.budget)}</strong></span></div>
      <div className="project-card__actions">
        <Button onClick={() => onSelect(project.id)} icon={<ArrowUpRight size={16} aria-hidden="true" />}>Abrir proyecto</Button>
        {project.role === 'manager' && <button className="icon-button" aria-label={`Editar ${project.name}`} title={`Editar ${project.name}`} onClick={() => setForm(project)}><Pencil size={17} aria-hidden="true" /></button>}
        {project.role === 'manager' && <button className="icon-button icon-button--danger" aria-label={`Eliminar ${project.name}`} title={`Eliminar ${project.name}`} onClick={() => setRemoval(project)}><Trash2 size={17} aria-hidden="true" /></button>}
      </div>
    </article>)}</div> : <div className="panel"><EmptyState icon={<Boxes size={25} />} title={query ? 'Sin coincidencias' : 'Todavía no tienes proyectos'} description={query ? 'Prueba con otro nombre o clave.' : 'Crea un proyecto para empezar a planificar el trabajo.'} action={!query ? <Button variant="primary" icon={<FolderPlus size={16} />} onClick={() => setForm('create')}>Crear proyecto</Button> : undefined} /></div>}
    {form && <ProjectForm project={form === 'create' ? undefined : form} onClose={() => setForm(null)} onSaved={project => onChange(form === 'create' ? project.id : undefined)} />}
    {removal && <ConfirmRemoval title={`Eliminar ${removal.name}`} description="Se eliminarán las actividades, los sprints y los registros de este proyecto. Esta acción es permanente." label="Eliminar proyecto" onClose={() => setRemoval(null)} onRemove={async () => {await api.request(`/projects/${removal.id}`, {method: 'DELETE'}); await onChange()}} />}
  </section>
}

function UserForm({user, onClose, onSaved}: {user?: User; onClose: () => void; onSaved: () => Promise<void>}) {
  const operation = useOperation(onClose)

  function submit(event: FormEvent<HTMLFormElement>) {
    const data = readForm(event)
    const body: Record<string, string | boolean> = {
      name: String(data.get('name')).trim(),
      email: String(data.get('email')).trim(),
      role: String(data.get('role') ?? user?.role ?? 'member'),
      active: data.get('active') === 'on',
    }
    const password = String(data.get('password'))
    if (password) body.password = password
    void operation.run(async () => {
      await api.request(user ? `/users/${user.id}` : '/users', {method: user ? 'PATCH' : 'POST', body})
      await onSaved()
    })
  }

  return <Modal title={user ? 'Editar usuario' : 'Nuevo usuario'} onClose={onClose}>
    <form className="form-stack" onSubmit={submit}>
      <label className="field">Nombre<input name="name" defaultValue={user?.name} required maxLength={100} autoFocus /></label>
      <label className="field">Correo electrónico<input name="email" type="email" defaultValue={user?.email} required maxLength={254} /></label>
      <label className="field">{user ? 'Nueva contraseña (opcional)' : 'Contraseña inicial'}<input name="password" type="password" minLength={12} maxLength={72} required={!user} autoComplete="new-password" /><small>Usa al menos 12 caracteres.</small></label>
      <label className="field">Rol de la plataforma<select name="role" defaultValue={user?.role ?? 'member'}><option value="member">Miembro</option><option value="admin">Administrador</option></select></label>
      <label className="checkbox-field"><input name="active" type="checkbox" defaultChecked={user?.active ?? true} /> Cuenta activa</label>
      <ErrorNotice>{operation.error}</ErrorNotice>
      <FormActions onCancel={onClose} busy={operation.busy} label={user ? 'Guardar cambios' : 'Crear usuario'} />
    </form>
  </Modal>
}

export function Users({currentUserId, onSessionUpdated}: {currentUserId: number; onSessionUpdated: () => Promise<void>}) {
  const [users, setUsers] = useState<User[] | null>(null)
  const [form, setForm] = useState<User | 'create' | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')

  async function loadUsers(signal?: AbortSignal) {
    try {
      const result = await api.request<User[]>('/users', {signal})
      if (!signal?.aborted) {setUsers(result); setError('')}
    } catch (error) {
      if (!signal?.aborted) setError(errorMessage(error))
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    void loadUsers(controller.signal)
    return () => controller.abort()
  }, [])

  const filtered = users?.filter(user => `${user.name} ${user.email}`.toLocaleLowerCase('es').includes(query.trim().toLocaleLowerCase('es'))) ?? []

  return <section aria-label="Gestión de usuarios">
    <div className="toolbar admin-toolbar">
      <label className="search-field"><Search size={17} aria-hidden="true" /><input value={query} onChange={event => setQuery(event.target.value)} aria-label="Filtrar usuarios" placeholder="Filtrar usuarios" /></label>
      <Button variant="primary" icon={<UserPlus size={17} aria-hidden="true" />} onClick={() => setForm('create')}>Nuevo usuario</Button>
    </div>
    <ErrorNotice>{error}</ErrorNotice>
    <div className="panel table-panel">
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Usuario</th><th>Rol de la plataforma</th><th>Estado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
        <tbody>{filtered.map(user => <tr key={user.id}>
          <td><div className="person-cell"><Avatar name={user.name} /><span><strong>{user.name}</strong><small>{user.email}</small></span></div></td>
          <td><Badge tone={user.role === 'admin' ? 'violet' : 'neutral'}>{globalRoleNames[user.role]}</Badge></td>
          <td><Badge tone={user.active ? 'green' : 'neutral'}>{user.active ? 'Activa' : 'Desactivada'}</Badge></td>
          <td><button className="icon-button" onClick={() => setForm(user)} aria-label={`Editar a ${user.name}`} title={`Editar a ${user.name}`}><Pencil size={17} aria-hidden="true" /></button></td>
        </tr>)}</tbody>
      </table></div>
      {!filtered.length && <EmptyState title={users ? 'Sin coincidencias' : error ? 'Usuarios no disponibles' : 'Cargando usuarios…'} />}
    </div>
    {form && <UserForm user={form === 'create' ? undefined : form} onClose={() => setForm(null)} onSaved={async () => {await loadUsers(); if (form !== 'create' && form.id === currentUserId) await onSessionUpdated()}} />}
  </section>
}

function MemberForm({projectId, member, onClose, onSaved}: {projectId: number; member?: ProjectMember; onClose: () => void; onSaved: () => void | Promise<void>}) {
  const [role, setRole] = useState<ProjectRole>(member?.role ?? 'editor')
  const operation = useOperation(async () => {await onSaved(); onClose()})

  function submit(event: FormEvent<HTMLFormElement>) {
    const form = readForm(event)
    const body = member ? {user_id: member.user_id, role} : {email: String(form.get('email')).trim(), role}
    void operation.run(() => api.request(`/projects/${projectId}/members`, {method: 'POST', body}))
  }

  return <Modal title={member ? `Cambiar el acceso de ${member.name}` : 'Añadir miembro'} onClose={onClose} description={member ? undefined : 'Asigna acceso a una persona que ya tenga cuenta en Meridiano.'}>
    <form className="form-stack" onSubmit={submit}>
      {!member && <label className="field">Correo electrónico<input name="email" type="email" required autoFocus /></label>}
      <label className="field">Rol del proyecto<select name="role" value={role} onChange={event => setRole(event.target.value as ProjectRole)}>{(Object.keys(roleNames) as ProjectRole[]).map(option => <option value={option} key={option}>{roleNames[option]}</option>)}</select><small>{projectRoleDescriptions[role]}</small></label>
      <ErrorNotice>{operation.error}</ErrorNotice>
      <FormActions onCancel={onClose} busy={operation.busy} label={member ? 'Guardar cambios' : 'Añadir miembro'} />
    </form>
  </Modal>
}

export function Access({workspace, onReload}: {workspace: Workspace; onReload: () => Promise<void>}) {
  const [form, setForm] = useState<ProjectMember | 'create' | null>(null)
  const [removal, setRemoval] = useState<ProjectMember | null>(null)
  const {project, members} = workspace
  const canManage = project.role === 'manager'

  return <section aria-label="Accesos del proyecto">
    <div className="toolbar admin-toolbar"><div className="toolbar-caption"><ShieldCheck size={19} aria-hidden="true" /><strong>{members.length} {members.length === 1 ? 'miembro' : 'miembros'}</strong></div>
      {canManage && <Button variant="primary" icon={<UserPlus size={17} aria-hidden="true" />} onClick={() => setForm('create')}>Añadir miembro</Button>}
    </div>
    <div className="panel table-panel"><div className="table-scroll"><table className="data-table">
      <thead><tr><th>Miembro</th><th>Rol del proyecto</th>{canManage && <th><span className="sr-only">Acciones</span></th>}</tr></thead>
      <tbody>{members.map(member => <tr key={member.user_id}>
        <td><div className="person-cell"><Avatar name={member.name} /><span><strong>{member.name}</strong><small>{member.email}</small></span>{!member.active && <Badge>Desactivada</Badge>}</div></td>
        <td><Badge tone={member.role === 'manager' ? 'violet' : 'neutral'}>{roleNames[member.role]}</Badge></td>
        {canManage && <td><div className="row-actions">
          <button className="icon-button" disabled={!member.active} aria-label={`Cambiar rol de ${member.name}`} title={`Cambiar rol de ${member.name}`} onClick={() => setForm(member)}><Pencil size={17} aria-hidden="true" /></button>
          <button className="icon-button icon-button--danger" aria-label={`Quitar acceso a ${member.name}`} title={`Quitar acceso a ${member.name}`} onClick={() => setRemoval(member)}><Trash2 size={17} aria-hidden="true" /></button>
        </div></td>}
      </tr>)}</tbody>
    </table></div>
      {!members.length && <EmptyState title="El proyecto no tiene miembros asignados" />}
    </div>
    {form && <MemberForm projectId={project.id} member={form === 'create' ? undefined : form} onClose={() => setForm(null)} onSaved={onReload} />}
    {removal && <ConfirmRemoval title={`Quitar acceso a ${removal.name}`} description={`La cuenta dejará de tener el acceso asignado a ${project.name}.`} label="Quitar acceso" onClose={() => setRemoval(null)} onRemove={async () => {await api.request(`/projects/${project.id}/members/${removal.user_id}`, {method: 'DELETE'}); await onReload()}} />}
  </section>
}
