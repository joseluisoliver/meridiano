import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Activity, ArrowDown, ArrowLeftRight, Boxes, ChevronDown, ChevronRight, ChevronsUpDown,
  CircleHelp, Compass, FolderKanban, GitBranch, Layers3, LayoutDashboard, ListChecks, LoaderCircle,
  LogOut, Menu, Plus, Search, ShieldCheck, Timer, Users as UsersIcon, X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { api, ApiError, errorMessage } from './api'
import { Brand, Login, ThemeButton } from './Login'
import type { Theme } from './Login'
import type { Project, User, Workspace } from './types'
import { Avatar, Button, EmptyState, ErrorNotice, Modal } from './ui'
import { Access, ProjectGlyph, Projects, Users, roleNames } from './views/Administration'
import { Dashboard, Gantt, History, ImportExport } from './views/Reporting'
import { WorkViews } from './views/WorkViews'

const views = {
  dashboard: {title: 'Resumen', slug: 'resumen', description: 'Sigue el avance, la carga de trabajo y la rentabilidad.', icon: LayoutDashboard},
  board: {title: 'Tablero', slug: 'tablero', description: 'Organiza y mueve las actividades entre estados.', icon: FolderKanban},
  backlog: {title: 'Backlog', slug: 'backlog', description: 'Prioriza el trabajo y prepara las próximas entregas.', icon: ListChecks},
  sprints: {title: 'Sprints', slug: 'sprints', description: 'Planifica ciclos de trabajo y revisa sus objetivos.', icon: Timer},
  gantt: {title: 'Cronograma', slug: 'cronograma', description: 'Consulta fechas, secuencias y dependencias.', icon: GitBranch},
  history: {title: 'Historial', slug: 'historial', description: 'Consulta las modificaciones registradas en el proyecto.', icon: Activity},
  transfer: {title: 'Importar y exportar', slug: 'datos', description: 'Carga actividades y guarda una copia de los datos del proyecto.', icon: ArrowLeftRight},
  projects: {title: 'Proyectos', slug: 'proyectos', description: 'Organiza los espacios de trabajo de tus equipos.', icon: Boxes},
  access: {title: 'Accesos del proyecto', slug: 'accesos', description: 'Consulta quién tiene acceso al proyecto y su rol.', icon: ShieldCheck},
  users: {title: 'Usuarios', slug: 'usuarios', description: 'Administra cuentas y roles de la plataforma.', icon: UsersIcon},
} satisfies Record<string, {title: string; slug: string; description: string; icon: LucideIcon}>

type View = keyof typeof views
const projectViews: View[] = ['dashboard', 'board', 'backlog', 'sprints', 'gantt', 'history']
const savedProjectKey = 'meridiano.project'
const savedThemeKey = 'meridiano.theme'

function currentView(): View {
  return (Object.keys(views) as View[]).find(view => `#${views[view].slug}` === window.location.hash) ?? 'dashboard'
}

function initialTheme(): Theme {
  const saved = localStorage.getItem(savedThemeKey)
  if (saved === 'light' || saved === 'dark') return saved
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    function outside(event: MouseEvent) {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) close()
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        close()
        ref.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('click', outside)
    document.addEventListener('keydown', escape)
    return () => {document.removeEventListener('click', outside); document.removeEventListener('keydown', escape)}
  }, [open, close])
  return ref
}

function ProjectPicker({projects, project, onSelect, onManage}: {projects: Project[]; project?: Project; onSelect: (id: number) => void; onManage: () => void}) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const ref = useDismiss(open, close)

  return <div className="project-picker" ref={ref}>
    <button className="project-picker__trigger" type="button" aria-label="Proyecto actual" aria-expanded={open} aria-controls={open ? 'project-picker-options' : undefined} onClick={() => setOpen(value => !value)}>
      {project ? <ProjectGlyph project={project} size={36} /> : <span className="project-glyph project-glyph--empty"><Boxes size={17} aria-hidden="true" /></span>}
      <span className="project-picker__meta"><strong>{project?.name ?? 'Proyectos'}</strong><small>{project?.key ?? 'Seleccionar proyecto'}</small></span>
      <ChevronsUpDown size={16} aria-hidden="true" />
    </button>
    {open && <div className="floating-menu project-picker__menu" id="project-picker-options">
      {projects.map(entry => <button key={entry.id} type="button" className={entry.id === project?.id ? 'menu-current' : undefined} onClick={() => {onSelect(entry.id); close()}}>
        <ProjectGlyph project={entry} size={25} /><span>{entry.name}</span>
      </button>)}
      <button type="button" onClick={() => {onManage(); close()}}><Boxes size={17} aria-hidden="true" /><span>Ver todos los proyectos</span></button>
    </div>}
  </div>
}

function AccountMenu({user, onLogout}: {user: User; onLogout: () => Promise<void>}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const close = useCallback(() => setOpen(false), [])
  const ref = useDismiss(open, close)

  async function logout() {
    setBusy(true)
    setError('')
    try {await onLogout()} catch (error) {setError(errorMessage(error))} finally {setBusy(false)}
  }

  return <div className="account-menu" ref={ref}>
    <button className="account-menu__trigger" type="button" aria-label="Menú de cuenta" aria-expanded={open} aria-controls={open ? 'account-options' : undefined} onClick={() => setOpen(value => !value)}>
      <Avatar name={user.name} /><span>{user.name}</span><ChevronDown size={15} aria-hidden="true" />
    </button>
    {open && <div className="floating-menu account-menu__content" id="account-options">
      <div className="account-menu__identity"><strong>{user.name}</strong><small>{user.email}</small><small>{user.role === 'admin' ? 'Administrador' : 'Miembro'}</small></div>
      <Button variant="ghost" busy={busy} icon={<LogOut size={17} aria-hidden="true" />} onClick={() => {void logout()}}>Cerrar sesión</Button>
      <ErrorNotice>{error}</ErrorNotice>
    </div>}
  </div>
}

function NavLink({view, current, onNavigate}: {view: View; current: View; onNavigate: (view: View) => void}) {
  const item = views[view]
  return <a className="nav-link" href={`#${item.slug}`} aria-current={view === current ? 'page' : undefined} onClick={event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onNavigate(view)
  }}><item.icon size={18} strokeWidth={1.85} aria-hidden="true" /><span>{item.title}</span></a>
}

function SearchDialog({workspace, onClose, onOpen}: {workspace: Workspace; onClose: () => void; onOpen: (id: number) => void}) {
  const [query, setQuery] = useState('')
  const normalized = query.trim().toLocaleLowerCase('es')
  const results = workspace.issues.filter(issue => `${issue.key} ${issue.title}`.toLocaleLowerCase('es').includes(normalized)).slice(0, 12)

  return <Modal title="Buscar actividades" description={workspace.project.name} onClose={onClose}>
    <label className="search-field search-dialog__field"><Search size={19} aria-hidden="true" /><input value={query} onChange={event => setQuery(event.target.value)} aria-label="Buscar por nombre o clave" placeholder="Nombre o clave de la actividad" autoFocus /></label>
    <div className="search-results">
      {results.length ? results.map(issue => <button type="button" className="search-result" key={issue.id} onClick={() => onOpen(issue.id)}><Layers3 size={17} aria-hidden="true" /><span><small>{issue.key}</small><strong>{issue.title}</strong></span><ChevronRight size={16} aria-hidden="true" /></button>) : <p>{normalized ? 'No hay actividades que coincidan.' : 'Todavía no hay actividades.'}</p>}
    </div>
  </Modal>
}

function WorkspaceShell({user, theme, onThemeChange, onLogout, onSessionUpdated, onSessionExpired}: {user: User; theme: Theme; onThemeChange: () => void; onLogout: () => Promise<void>; onSessionUpdated: () => Promise<void>; onSessionExpired: () => void}) {
  const [view, setView] = useState<View>(currentView)
  const [projects, setProjects] = useState<Project[] | null>(null)
  const [projectId, setProjectId] = useState<number | null>(() => Number(localStorage.getItem(savedProjectKey)) || null)
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [projectsError, setProjectsError] = useState('')
  const [workspaceError, setWorkspaceError] = useState('')
  const [drawer, setDrawer] = useState(false)
  const [search, setSearch] = useState(false)
  const [createSignal, setCreateSignal] = useState(0)
  const [openIssue, setOpenIssue] = useState<{id: number; nonce: number}>()
  const nonce = useRef(0)
  const selection = useRef<number | null>(projectId)
  const latestWorkspaceRequest = useRef(0)
  const project = workspace?.project.id === projectId ? workspace.project : projects?.find(entry => entry.id === projectId)
  const activeWorkspace = workspace?.project.id === projectId ? workspace : null
  const listedProjects = projects?.map(entry => entry.id === activeWorkspace?.project.id ? {...entry, role: activeWorkspace.project.role} : entry) ?? []
  const canEdit = project?.role === 'editor' || project?.role === 'manager'

  const navigate = useCallback((target: View) => {
    setView(target)
    setDrawer(false)
    if (window.location.hash !== `#${views[target].slug}`) window.location.hash = views[target].slug
  }, [])

  const chooseProject = useCallback((id: number | null) => {
    selection.current = id
    setProjectId(id)
    setWorkspaceError('')
    setDrawer(false)
    if (id) localStorage.setItem(savedProjectKey, String(id))
    else localStorage.removeItem(savedProjectKey)
  }, [])

  const loadProjects = useCallback(async (select?: number, signal?: AbortSignal) => {
    try {
      const data = await api.request<Project[]>('/projects', {signal})
      if (signal?.aborted) return
      setProjects(data)
      setProjectsError('')
      const desired = select ?? selection.current
      const next = data.find(project => project.id === desired) ?? data[0]
      chooseProject(next?.id ?? null)
    } catch (error) {
      if (signal?.aborted) return
      if (error instanceof ApiError && error.status === 401) onSessionExpired()
      else setProjectsError(errorMessage(error))
    }
  }, [chooseProject, onSessionExpired])

  const reload = useCallback(async (signal?: AbortSignal) => {
    const id = projectId
    if (!id) return
    const requestId = ++latestWorkspaceRequest.current
    try {
      const data = await api.request<Workspace>(`/projects/${id}/workspace`, {signal})
      if (!signal?.aborted && id === selection.current && requestId === latestWorkspaceRequest.current) {
        setWorkspace(data)
        setWorkspaceError('')
      }
    } catch (error) {
      if (signal?.aborted || id !== selection.current || requestId !== latestWorkspaceRequest.current) return
      if (error instanceof ApiError && error.status === 401) onSessionExpired()
      else if (error instanceof ApiError && [403, 404].includes(error.status)) {
        const data = await api.request<Project[]>('/projects', {signal}).catch(() => undefined)
        if (signal?.aborted || id !== selection.current || requestId !== latestWorkspaceRequest.current) return
        setWorkspace(null)
        const remaining = data?.filter(entry => entry.id !== id)
        if (data && remaining && remaining.length < data.length) setWorkspaceError(errorMessage(error))
        else if (remaining) {
          setProjects(remaining)
          chooseProject(remaining[0]?.id ?? null)
        } else setWorkspaceError(errorMessage(error))
      } else setWorkspaceError(errorMessage(error))
    }
  }, [projectId, onSessionExpired, chooseProject])

  useEffect(() => {
    const controller = new AbortController()
    void loadProjects(undefined, controller.signal)
    return () => controller.abort()
  }, [loadProjects])

  useEffect(() => {
    if (!projects || !projectId) return
    const controller = new AbortController()
    void reload(controller.signal)
    return () => controller.abort()
  }, [projectId, projects, reload])

  useEffect(() => {
    const sync = () => setView(currentView())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])

  useEffect(() => {
    const openSearch = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && activeWorkspace) {
        event.preventDefault()
        setSearch(true)
      }
      if (event.key === 'Escape') setDrawer(false)
    }
    window.addEventListener('keydown', openSearch)
    return () => window.removeEventListener('keydown', openSearch)
  }, [activeWorkspace])

  function showIssue(id: number) {
    setSearch(false)
    setOpenIssue({id, nonce: ++nonce.current})
    navigate('board')
  }

  function newIssue() {
    setCreateSignal(++nonce.current)
    if (!['board', 'sprints', 'backlog'].includes(view)) navigate('board')
  }

  const allowedView = view === 'users' && user.role !== 'admin' ? 'dashboard' : view
  const isProjectPage = !['projects', 'users'].includes(allowedView)
  const canShowCreate = canEdit && isProjectPage && !['access', 'transfer', 'history'].includes(allowedView)

  let content: ReactNode
  if (allowedView === 'users') {
    content = <Users currentUserId={user.id} onSessionUpdated={onSessionUpdated} />
  } else if (allowedView === 'projects') {
    content = <Projects projects={listedProjects} selectedId={projectId} onSelect={id => {chooseProject(id); navigate('dashboard')}} onChange={loadProjects} />
  } else if (activeWorkspace) {
    const shared = {workspace: activeWorkspace, reload, canEdit}
    switch (allowedView) {
      case 'dashboard': content = <Dashboard key={projectId} {...shared} onIssueOpen={showIssue} onViewChange={navigate} />; break
      case 'gantt': content = <Gantt key={projectId} {...shared} onIssueOpen={showIssue} />; break
      case 'history': content = <History key={projectId} {...shared} />; break
      case 'transfer': content = <ImportExport key={projectId} {...shared} canEdit={project?.role === 'manager'} />; break
      case 'access': content = <Access key={projectId} workspace={activeWorkspace} onReload={reload} />; break
      case 'board':
      case 'backlog':
      case 'sprints': content = <WorkViews key={projectId} view={allowedView} workspace={activeWorkspace} onReload={reload} canEdit={canEdit} currentUserId={user.id} createSignal={createSignal} openIssue={openIssue} onCreateHandled={() => setCreateSignal(0)} onIssueHandled={() => setOpenIssue(undefined)} />; break
    }
  } else {
    content = <div className="panel shell-empty">
      {projectsError || workspaceError ? <EmptyState title="No se pudo cargar el espacio" description={projectsError || workspaceError} action={<Button onClick={() => {if (projectsError) void loadProjects(); else void reload()}}>Volver a intentar</Button>} /> :
        projects === null || projectId ? <div className="loading-state" role="status"><LoaderCircle className="spin" size={22} aria-hidden="true" /> Cargando proyecto…</div> :
          <EmptyState icon={<Boxes size={26} />} title="Todavía no hay proyectos" description="Crea un proyecto o abre uno que te haya asignado tu equipo." action={<Button onClick={() => navigate('projects')}>Ver proyectos</Button>} />}
    </div>
  }

  return <div className="app-shell">
    <a className="skip-link" href="#main" onClick={event => {event.preventDefault(); document.getElementById('main')?.focus()}}>Saltar al contenido <ArrowDown size={14} aria-hidden="true" /></a>
    {drawer && <button className="sidebar-backdrop" type="button" aria-label="Cerrar navegación" onClick={() => setDrawer(false)} />}
    <aside className={`sidebar ${drawer ? 'sidebar--open' : ''}`} id="main-navigation">
      <div className="sidebar__brand"><Brand /><button type="button" className="icon-button sidebar__close" onClick={() => setDrawer(false)} aria-label="Cerrar navegación"><X size={20} aria-hidden="true" /></button></div>
      <ProjectPicker projects={projects ?? []} project={project} onSelect={id => {chooseProject(id); navigate('dashboard')}} onManage={() => navigate('projects')} />
      <nav className="sidebar__nav" aria-label="Navegación principal">
        <div className="sidebar__group">
          <p>Espacio de trabajo</p>
          {projectViews.map(item => <NavLink key={item} view={item} current={allowedView} onNavigate={navigate} />)}
        </div>
        <div className="sidebar__group">
          <p>Configuración</p>
          <NavLink view="projects" current={allowedView} onNavigate={navigate} />
          {project && <NavLink view="access" current={allowedView} onNavigate={navigate} />}
          {project && <NavLink view="transfer" current={allowedView} onNavigate={navigate} />}
          {user.role === 'admin' && <NavLink view="users" current={allowedView} onNavigate={navigate} />}
        </div>
      </nav>
      {project && <div className="sidebar__footer"><CircleHelp size={17} aria-hidden="true" /><span>Tu rol en el proyecto<strong>{roleNames[project.role]}</strong></span></div>}
    </aside>
    <div className="app-body">
      <header className="appbar">
        <div className="appbar__left">
          <button type="button" className="icon-button mobile-nav" aria-label="Abrir navegación" aria-expanded={drawer} aria-controls="main-navigation" onClick={() => setDrawer(value => !value)}><Menu size={22} aria-hidden="true" /></button>
          <div className="breadcrumb">{isProjectPage && project && <><span>{project.name}</span><ChevronRight size={14} aria-hidden="true" /></>}<strong>{views[allowedView].title}</strong></div>
        </div>
        <div className="appbar__controls">
          <button type="button" className="search-trigger" onClick={() => setSearch(true)} disabled={!activeWorkspace} aria-label="Buscar actividades" title="Buscar actividades (Ctrl+K / ⌘K)"><Search size={17} aria-hidden="true" /><span>Buscar actividades</span><kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'} K</kbd></button>
          <ThemeButton theme={theme} onChange={onThemeChange} />
          <span className="appbar__divider" aria-hidden="true" />
          <AccountMenu user={user} onLogout={onLogout} />
        </div>
      </header>
      <main className="main-content" id="main" tabIndex={-1}>
        <div className="page-heading">
          <div>
            {allowedView === 'dashboard' && project && <span className="page-heading__context"><span style={{backgroundColor: project.color}} /> {project.key} <span className="page-heading__separator">/</span> {project.name}</span>}
            <h1>{views[allowedView].title}</h1>
            <p>{views[allowedView].description}</p>
          </div>
          {canShowCreate && <Button variant="primary" icon={<Plus size={17} aria-hidden="true" />} onClick={newIssue}>Nueva actividad</Button>}
        </div>
        {allowedView === 'projects' && <ErrorNotice>{projectsError}</ErrorNotice>}
        {activeWorkspace && isProjectPage && <ErrorNotice>{workspaceError}</ErrorNotice>}
        {content}
      </main>
    </div>
    {search && activeWorkspace && <SearchDialog workspace={activeWorkspace} onClose={() => setSearch(false)} onOpen={showIssue} />}
  </div>
}

export default function App() {
  const [user, setUser] = useState<User | null>()
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [sessionError, setSessionError] = useState('')

  const expire = useCallback(() => {
    setSessionError('Tu sesión ha caducado. Identifícate para continuar.')
    setUser(null)
  }, [])

  const updateSession = useCallback(async () => {
    try {setUser((await api.me()).user)} catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status)) expire()
      else throw error
    }
  }, [expire])

  useEffect(() => {
    let mounted = true
    api.me().then(session => {
      if (mounted) setUser(session.user)
    }).catch(error => {
      if (!mounted) return
      if (!(error instanceof ApiError && error.status === 401)) setSessionError(errorMessage(error))
      setUser(null)
    })
    return () => {mounted = false}
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem(savedThemeKey, theme)
  }, [theme])

  function toggleTheme() {setTheme(value => value === 'light' ? 'dark' : 'light')}

  async function logout() {
    try {
      await api.logout()
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error
    }
    setSessionError('')
    setUser(null)
  }

  if (user === undefined) return <main className="app-loading" role="status"><Compass size={34} aria-hidden="true" /> Abriendo Meridiano…</main>
  if (!user) return <Login onLogin={next => {setSessionError(''); setUser(next)}} theme={theme} onThemeChange={toggleTheme} initialError={sessionError} />
  return <WorkspaceShell user={user} theme={theme} onThemeChange={toggleTheme} onLogout={logout} onSessionUpdated={updateSession} onSessionExpired={expire} />
}
