import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, Compass, Eye, EyeOff, Moon, Sun } from 'lucide-react'
import { api, errorMessage } from './api'
import type { User } from './types'
import { Button, ErrorNotice, readForm } from './ui'

export type Theme = 'light' | 'dark'

export function Brand() {
  return <div className="brand"><div className="brand__mark"><Compass size={23} strokeWidth={2.2} aria-hidden="true" /></div><span>Meridiano</span></div>
}

export function ThemeButton({theme, onChange}: {theme: Theme; onChange: () => void}) {
  const title = theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'
  return <button type="button" className="icon-button theme-button" onClick={onChange} aria-label={title} title={title}>
    {theme === 'dark' ? <Sun size={19} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
  </button>
}

export function Login({onLogin, theme, onThemeChange, initialError}: {onLogin: (user: User) => void; theme: Theme; onThemeChange: () => void; initialError: string}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reveal, setReveal] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    const form = readForm(event)
    setBusy(true)
    setError('')
    try {
      const session = await api.login(String(form.get('email')).trim(), String(form.get('password')))
      onLogin(session.user)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return <div className="login">
    <main className="login__main" id="main">
      <header className="login__header"><Brand /><ThemeButton theme={theme} onChange={onThemeChange} /></header>
      <div className="login__content">
        <h1>Iniciar sesión</h1>
        <p>Accede a tus proyectos y al trabajo de tu equipo.</p>
        <form className="form-stack" onSubmit={submit}>
          <label className="field">Correo electrónico<input name="email" type="email" placeholder="tu@equipo.es" autoComplete="username" required autoFocus /></label>
          <div className="field"><label htmlFor="login-password">Contraseña</label><div className="password-field">
            <input id="login-password" name="password" type={reveal ? 'text' : 'password'} autoComplete="current-password" required />
            <button type="button" className="icon-button" aria-label={reveal ? 'Ocultar contraseña' : 'Mostrar contraseña'} onClick={() => setReveal(value => !value)}>
              {reveal ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div></div>
          <ErrorNotice>{error || initialError}</ErrorNotice>
          <Button type="submit" variant="primary" busy={busy} className="login__submit">Iniciar sesión <ArrowRight size={17} aria-hidden="true" /></Button>
        </form>
      </div>
    </main>
    <div className="login__art" aria-hidden="true">
      <div className="login__grid" />
      <div className="login__orbit login__orbit--outer" /><div className="login__orbit login__orbit--middle" /><div className="login__orbit login__orbit--inner" />
      <div className="login__axis login__axis--horizontal" /><div className="login__axis login__axis--vertical" />
      <div className="login__point login__point--one" /><div className="login__point login__point--two" /><div className="login__point login__point--three" />
      <div className="login__compass"><Compass strokeWidth={1.05} /></div>
    </div>
  </div>
}
