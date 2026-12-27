import { useEffect, useRef } from 'react'
import type { ButtonHTMLAttributes, FormEvent, ReactNode } from 'react'
import { CircleAlert, Inbox, LoaderCircle, X } from 'lucide-react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  icon?: ReactNode
  busy?: boolean
}

export function Button({variant = 'secondary', icon, busy, children, className = '', disabled, type = 'button', ...props}: ButtonProps) {
  return (
    <button type={type} className={`button button--${variant} ${className}`} disabled={disabled || busy} {...props}>
      {busy ? <LoaderCircle size={16} className="spin" aria-hidden="true" /> : icon}
      {children}
    </button>
  )
}

export function Badge({children, tone = 'neutral'}: {children: ReactNode; tone?: 'neutral' | 'violet' | 'blue' | 'green' | 'amber' | 'red'}) {
  return <span className={`badge badge--${tone}`}>{children}</span>
}

export function EmptyState({title, description, icon, action}: {title: string; description?: string; icon?: ReactNode; action?: ReactNode}) {
  return (
    <div className="empty-state">
      <div className="empty-state__icon" aria-hidden="true">{icon ?? <Inbox size={24} />}</div>
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {action}
    </div>
  )
}

export function ErrorNotice({children}: {children: ReactNode}) {
  if (!children) return null
  return <p className="error-notice" role="alert"><CircleAlert size={18} aria-hidden="true" /><span>{children}</span></p>
}

export function Modal({title, description, children, onClose, wide}: {title: string; description?: string; children: ReactNode; onClose: () => void; wide?: boolean}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { element?.close() }
  }, [])

  return (
    <dialog
      ref={dialog}
      className={`modal ${wide ? 'modal--wide' : ''}`}
      aria-label={title}
      onCancel={event => {event.preventDefault(); onClose()}}
      onClick={event => {
        if (event.target !== event.currentTarget) return
        const rect = event.currentTarget.getBoundingClientRect()
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose()
      }}
    >
      <div className="modal__head">
        <div><h2>{title}</h2>{description && <p>{description}</p>}</div>
        <button type="button" className="icon-button" aria-label="Cerrar diálogo" onClick={onClose}><X size={20} aria-hidden="true" /></button>
      </div>
      {children}
    </dialog>
  )
}

export function FormActions({onCancel, busy, label = 'Guardar cambios'}: {onCancel: () => void; busy?: boolean; label?: string}) {
  return <div className="form-actions"><Button onClick={onCancel} disabled={busy}>Cancelar</Button><Button type="submit" variant="primary" busy={busy}>{label}</Button></div>
}

export function readForm(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  return new FormData(event.currentTarget)
}

const dateFormatter = new Intl.DateTimeFormat('es-ES', {dateStyle: 'medium', timeZone: 'UTC'})
const amountFormatter = new Intl.NumberFormat('es-ES', {style: 'currency', currency: 'EUR', maximumFractionDigits: 2})

export function formatDate(date: string | null) {
  if (!date) return 'Sin fecha'
  const value = new Date(date)
  return Number.isNaN(value.valueOf()) ? 'Sin fecha' : dateFormatter.format(value)
}

export function formatMoney(amount: number) {
  return amountFormatter.format(amount)
}

export function Avatar({name, size = 34}: {name: string; size?: number}) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('es')
  return <span className="avatar" style={{width: size, height: size}} aria-hidden="true">{initials}</span>
}
