import type { Session } from './types'

export class ApiError extends Error {
  constructor(public readonly status: number, message: string, public readonly fields: Record<string, string[]> = {}) {
    super(message)
    this.name = 'ApiError'
  }
}

interface RequestOptions {
  method?: string
  body?: unknown
  signal?: AbortSignal
}

const fieldLabels: Record<string, string> = {
  email: 'correo electrónico', password: 'contraseña', name: 'nombre', key: 'clave',
  description: 'descripción', title: 'título', start_date: 'fecha de inicio',
  end_date: 'fecha de cierre', due_date: 'fecha límite', estimate_hours: 'horas estimadas',
  user_id: 'usuario', parent_id: 'actividad superior', assignee_id: 'responsable',
  sprint_id: 'sprint', hours: 'horas', work_date: 'fecha', data: 'datos',
}

let csrfToken = ''
let csrfRequest: Promise<string> | undefined

function messageFor(status: number, payload: {message?: string; errors?: Record<string, string[]>}): string {
  if (status === 401) return 'El correo o la contraseña no son válidos, o la sesión ha caducado.'
  if (status === 403) return 'Tu cuenta no tiene permisos para realizar esta acción.'
  if (status === 404) return 'El recurso seleccionado ya no está disponible.'
  if (status === 419) return 'La sesión ha caducado. Vuelve a iniciar sesión.'
  if (status === 429) return 'Se han realizado demasiados intentos. Espera un momento antes de volver a intentarlo.'
  if (status >= 500) return 'El servidor no pudo completar la operación. Inténtalo de nuevo.'
  if (status === 422) {
    const field = Object.keys(payload.errors ?? {})[0]
    const problem = field && payload.errors?.[field]?.[0]
    if (problem && !/^The\s|^These\s/i.test(problem)) return problem
    if (field) return `Revisa el campo «${fieldLabels[field] ?? field}» y vuelve a intentarlo.`
    return payload.message ?? 'Revisa los datos introducidos.'
  }
  return payload.message ?? 'No se pudo completar la operación.'
}

async function makeError(response: Response) {
  const payload = await response.json().catch(() => ({}))
  return new ApiError(response.status, messageFor(response.status, payload), payload.errors)
}

async function getCsrf() {
  if (csrfToken) return csrfToken
  if (!csrfRequest) {
    csrfRequest = (async () => {
      const response = await fetch('/api/csrf', {credentials: 'same-origin', headers: {Accept: 'application/json'}})
      if (!response.ok) throw await makeError(response)
      const data: {token: string} = await response.json()
      csrfToken = data.token
      return csrfToken
    })()
  }
  try {
    return await csrfRequest
  } finally {
    csrfRequest = undefined
  }
}

async function raw(path: string, {method = 'GET', body, signal}: RequestOptions = {}, retry = true): Promise<Response> {
  const headers: Record<string, string> = {Accept: 'application/json'}
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers['X-CSRF-TOKEN'] = await getCsrf()
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch(`/api${path}`, {
    method, signal, headers, credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (response.status === 419 && retry) {
    csrfToken = ''
    return raw(path, {method, body, signal}, false)
  }
  if (!response.ok) throw await makeError(response)
  return response
}

async function request<T>(path: string, options?: RequestOptions): Promise<T> {
  const response = await raw(path, options)
  if (response.status === 204 || response.headers.get('content-length') === '0') return undefined as T
  const body = await response.text()
  return body ? JSON.parse(body) as T : undefined as T
}

export const api = {
  request,
  raw,
  async login(email: string, password: string) {
    const session = await request<Session>('/login', {method: 'POST', body: {email, password}})
    csrfToken = session.csrf_token
    return session
  },
  async me() {
    const session = await request<Session>('/me')
    csrfToken = session.csrf_token
    return session
  },
  async logout() {
    await request('/logout', {method: 'POST'})
    csrfToken = ''
  },
}

export function errorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message
  return 'No se pudo conectar con el servidor. Comprueba la conexión e inténtalo de nuevo.'
}
