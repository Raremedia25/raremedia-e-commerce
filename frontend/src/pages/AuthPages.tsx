import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, MailCheck } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useStore } from '../context/StoreContext'
import { useT } from '../i18n/useT'
import type { MessageKey } from '../i18n/translations'
import { errorMessageKey } from '../lib/errors'
import { isValidEmail, isValidPhone, MIN_PASSWORD_LENGTH } from '../lib/validation'
import { Field, LoadingBlock, Notice } from '../components/ui'

/** Only allow redirects to pages of this site. */
function safeNext(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/account'
}

function AuthShell({ title, text, children, footer }: { title: string; text?: string; children: ReactNode; footer?: ReactNode }) {
  const t = useT()
  const { available } = useAuth()
  return <section className="container-page flex min-h-[60vh] justify-center py-10 sm:py-16">
    <div className="w-full max-w-md">
      <p className="mb-2 text-[10px] font-extrabold uppercase tracking-[.2em] text-brand-600">RAREMEDIA</p>
      <h1 className="font-display text-3xl font-extrabold tracking-[-.055em] text-ink">{title}</h1>
      {text && <p className="mt-3 text-sm leading-6 text-slate-500">{text}</p>}
      <div className="panel mt-7">
        {available ? children : <Notice tone="warning">{t('accountsUnavailable')}</Notice>}
      </div>
      {footer && <div className="mt-6 text-center text-sm text-slate-500">{footer}</div>}
    </div>
  </section>
}

export function LoginPage() {
  const t = useT()
  const { user, loading, signIn } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<MessageKey | null>(null)
  const [busy, setBusy] = useState(false)

  if (user) return <Navigate to={next} replace/>

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!isValidEmail(email)) return setError('invalidEmail')
    if (!password) return setError('required')
    setBusy(true); setError(null)
    try { await signIn(email, password) } catch (err) { setError(errorMessageKey(err)); setBusy(false) }
  }

  return <AuthShell title={t('signInTitle')} text={t('signInText')}
    footer={<>{t('noAccount')} <Link to={`/register?next=${encodeURIComponent(next)}`} className="font-bold text-brand-600">{t('register')}</Link></>}>
    {loading ? <LoadingBlock className="h-56"/> : <form onSubmit={submit} noValidate className="space-y-4">
      {error && <Notice tone="error">{t(error)}</Notice>}
      <Field id="login-email" label={t('email')} type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)}/>
      <Field id="login-password" label={t('password')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}/>
      <div className="text-right"><Link to="/forgot-password" className="text-xs font-bold text-brand-600">{t('forgotPassword')}</Link></div>
      <button type="submit" disabled={busy} className="primary-button w-full">{busy ? t('loading') : t('signIn')} {!busy && <ArrowRight size={16}/>}</button>
      {next === '/checkout' && <Link to="/checkout" className="block text-center text-xs font-bold text-slate-500 hover:text-brand-600">{t('continueAsGuest')}</Link>}
    </form>}
  </AuthShell>
}

export function RegisterPage() {
  const t = useT()
  const { locale } = useStore()
  const { user, signUp } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [form, setForm] = useState({ fullName: '', phone: '', email: '', password: '', confirm: '' })
  const [errors, setErrors] = useState<Partial<Record<keyof typeof form, MessageKey>>>({})
  const [error, setError] = useState<MessageKey | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmationSentTo, setConfirmationSentTo] = useState('')
  const set = (changes: Partial<typeof form>) => setForm((current) => ({ ...current, ...changes }))

  if (user) return <Navigate to={next} replace/>

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const found: typeof errors = {}
    if (form.fullName.trim().length < 2) found.fullName = 'required'
    if (!form.phone.trim()) found.phone = 'required'; else if (!isValidPhone(form.phone)) found.phone = 'invalidPhone'
    if (!isValidEmail(form.email)) found.email = 'invalidEmail'
    if (form.password.length < MIN_PASSWORD_LENGTH) found.password = 'passwordTooShort'
    if (form.confirm !== form.password) found.confirm = 'passwordMismatch'
    setErrors(found); setError(null)
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      const result = await signUp({ email: form.email, password: form.password, fullName: form.fullName, phone: form.phone, locale })
      if (result.needsEmailConfirmation) setConfirmationSentTo(form.email.trim())
    } catch (err) { setError(errorMessageKey(err)) }
    setBusy(false)
  }

  if (confirmationSentTo) {
    return <AuthShell title={t('checkEmailTitle')}>
      <div className="flex flex-col items-center py-4 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-50 text-brand-600"><MailCheck size={28}/></span>
        <p className="mt-5 text-sm leading-6 text-slate-600">{t('checkEmailConfirm', { email: confirmationSentTo })}</p>
        <Link to={`/login?next=${encodeURIComponent(next)}`} className="primary-button mt-6">{t('backToSignIn')}</Link>
      </div>
    </AuthShell>
  }

  const fieldError = (field: keyof typeof form) => (errors[field] ? t(errors[field]!) : undefined)
  return <AuthShell title={t('registerTitle')} text={t('registerText')}
    footer={<>{t('haveAccount')} <Link to={`/login?next=${encodeURIComponent(next)}`} className="font-bold text-brand-600">{t('signIn')}</Link></>}>
    <form onSubmit={submit} noValidate className="space-y-4">
      {error && <Notice tone="error">{t(error)}</Notice>}
      <Field id="register-name" label={t('fullName')} autoComplete="name" maxLength={120} value={form.fullName} error={fieldError('fullName')} onChange={(e) => set({ fullName: e.target.value })}/>
      <Field id="register-phone" label={t('phone')} type="tel" inputMode="tel" autoComplete="tel" maxLength={20} hint={t('phoneHint')} value={form.phone} error={fieldError('phone')} onChange={(e) => set({ phone: e.target.value })}/>
      <Field id="register-email" label={t('email')} type="email" inputMode="email" autoComplete="email" value={form.email} error={fieldError('email')} onChange={(e) => set({ email: e.target.value })}/>
      <Field id="register-password" label={t('password')} type="password" autoComplete="new-password" hint={t('passwordHint')} value={form.password} error={fieldError('password')} onChange={(e) => set({ password: e.target.value })}/>
      <Field id="register-confirm" label={t('confirmPassword')} type="password" autoComplete="new-password" value={form.confirm} error={fieldError('confirm')} onChange={(e) => set({ confirm: e.target.value })}/>
      <button type="submit" disabled={busy} className="primary-button w-full">{busy ? t('loading') : t('register')}</button>
    </form>
  </AuthShell>
}

export function ForgotPasswordPage() {
  const t = useT()
  const { requestPasswordReset } = useAuth()
  const [email, setEmail] = useState('')
  const [error, setError] = useState<MessageKey | null>(null)
  const [busy, setBusy] = useState(false)
  const [sentTo, setSentTo] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!isValidEmail(email)) return setError('invalidEmail')
    setBusy(true); setError(null)
    try { await requestPasswordReset(email); setSentTo(email.trim()) } catch (err) { setError(errorMessageKey(err)) }
    setBusy(false)
  }

  return <AuthShell title={t('resetTitle')} text={sentTo ? undefined : t('resetText')}
    footer={<Link to="/login" className="font-bold text-brand-600">{t('backToSignIn')}</Link>}>
    {sentTo ? <Notice tone="success">{t('resetSent', { email: sentTo })}</Notice> : <form onSubmit={submit} noValidate className="space-y-4">
      {error && <Notice tone="error">{t(error)}</Notice>}
      <Field id="forgot-email" label={t('email')} type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}/>
      <button type="submit" disabled={busy} className="primary-button w-full">{busy ? t('loading') : t('sendResetLink')}</button>
    </form>}
  </AuthShell>
}

/** Reached from the emailed reset link (Supabase signs the customer in from the link), or from "Change password" in the account. */
export function ResetPasswordPage() {
  const t = useT()
  const navigate = useNavigate()
  const { user, loading, updatePassword } = useAuth()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<MessageKey | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (password.length < MIN_PASSWORD_LENGTH) return setError('passwordTooShort')
    if (password !== confirm) return setError('passwordMismatch')
    setBusy(true); setError(null)
    try { await updatePassword(password); setDone(true) } catch (err) { setError(errorMessageKey(err)) }
    setBusy(false)
  }

  return <AuthShell title={t('newPasswordTitle')}>
    {loading ? <LoadingBlock className="h-48"/> :
      done ? <div className="space-y-5"><Notice tone="success">{t('passwordUpdated')}</Notice><button onClick={() => navigate('/account')} className="primary-button w-full">{t('myAccount')}</button></div> :
      !user ? <div className="space-y-5"><Notice tone="error">{t('resetLinkInvalid')}</Notice><Link to="/forgot-password" className="primary-button w-full">{t('sendResetLink')}</Link></div> :
      <form onSubmit={submit} noValidate className="space-y-4">
        {error && <Notice tone="error">{t(error)}</Notice>}
        <Field id="reset-password" label={t('newPassword')} type="password" autoComplete="new-password" hint={t('passwordHint')} value={password} onChange={(e) => setPassword(e.target.value)}/>
        <Field id="reset-confirm" label={t('confirmPassword')} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)}/>
        <button type="submit" disabled={busy} className="primary-button w-full">{busy ? t('loading') : t('savePassword')}</button>
      </form>}
  </AuthShell>
}
