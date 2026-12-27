export type GlobalRole = 'admin' | 'member'
export type ProjectRole = 'manager' | 'editor' | 'viewer'
export type IssueStatus = 'todo' | 'in_progress' | 'review' | 'done'
export type IssueType = 'epic' | 'task' | 'subtask'
export type IssuePriority = 'low' | 'medium' | 'high' | 'urgent'

export interface User {
  id: number
  name: string
  email: string
  role: GlobalRole
  active: boolean
}

export interface Session {
  user: User
  csrf_token: string
}

export interface Project {
  id: number
  key: string
  name: string
  description: string | null
  color: string
  budget: number
  revenue: number
  hourly_cost: number
  role: ProjectRole
}

export interface ProjectMember {
  id: number
  user_id: number
  name: string
  email: string
  role: ProjectRole
  active: boolean
}

export interface Sprint {
  id: number
  project_id: number
  name: string
  goal: string | null
  status: 'planned' | 'active' | 'closed'
  start_date: string | null
  end_date: string | null
}

export interface Issue {
  id: number
  project_id: number
  sprint_id: number | null
  parent_id: number | null
  assignee_id: number | null
  reporter_id: number | null
  number: number
  key: string
  type: IssueType
  title: string
  description: string | null
  status: IssueStatus
  priority: IssuePriority
  estimate_hours: number
  actual_hours: number
  start_date: string | null
  due_date: string | null
  position: number
}

export interface TimeEntry {
  id: number
  issue_id: number
  user_id: number | null
  hours: number
  work_date: string
  note: string | null
  hourly_cost: number
}

export interface Dependency {
  id: number
  project_id: number
  issue_id: number
  depends_on_id: number
}

export interface HistoryEntry {
  id: number
  project_id: number
  user_id: number | null
  user_name?: string | null
  entity_type: string
  entity_id: number | null
  action: string
  changes: Record<string, unknown> | null
  created_at: string
}

export interface Metrics {
  estimated_hours: number
  actual_hours: number
  variance_hours: number
  cost: number
  budget: number
  revenue: number
  profit: number
  margin_percent: number | null
  budget_variance: number
  status_counts: Record<IssueStatus, number>
  hours_by_day: {date: string; hours: number}[]
  sprint_hours: {id: number; name: string; estimated_hours: number; actual_hours: number}[]
  issue_count: number
}

export interface Workspace {
  project: Project
  issues: Issue[]
  sprints: Sprint[]
  members: ProjectMember[]
  time_entries: TimeEntry[]
  dependencies: Dependency[]
  history: HistoryEntry[]
  metrics: Metrics
}
