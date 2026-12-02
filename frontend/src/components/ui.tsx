import type { InputHTMLAttributes, ReactNode } from 'react'
import { AlertCircle, CheckCircle2, Info } from 'lucide-react'

/** Small uppercase label + large title used at the top of every page. */
export function PageHeading({ eyebrow = 'RAREMEDIA', title, text }: { eyebrow?: string; title: string; text?: string }) {
  return <div className="mb-8">
    <p className="mb-2 text-[10px] font-extrabold uppercase tracking-[.2em] text-brand-600">{eyebrow}</p>
    <h1 className="font-display text-3xl font-extrabold tracking-[-.055em] text-ink sm:text-4xl">{title}</h1>
    {text && <p className="mt-3 max-w-xl text-sm leading-6 text-slate-500">{text}</p>}
  </div>
}

const noticeStyles = {
  error: { box: 'bg-rose-50 text-rose-800', icon: AlertCircle },
  success: { box: 'bg-emerald-50 text-emerald-800', icon: CheckCircle2 },
  info: { box: 'bg-brand-50 text-brand-700', icon: Info },
  warning: { box: 'bg-amber-50 text-amber-800', icon: AlertCircle },
}

export function Notice({ tone = 'info', children }: { tone?: keyof typeof noticeStyles; children: ReactNode }) {
  const { box, icon: Icon } = noticeStyles[tone]
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-2xl px-4 py-3.5 text-sm font-medium leading-6 ${box}`}>
    <Icon size={18} className="mt-0.5 shrink-0"/><div className="min-w-0">{children}</div>
  </div>
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  id: string
  label: string
  error?: string
  hint?: string
  optionalLabel?: string
}

/** Labelled text input with an inline error message. */
export function Field({ id, label, error, hint, optionalLabel, className = '', ...input }: FieldProps) {
  return <div className={className}>
    <label htmlFor={id} className="field-label">{label}{optionalLabel && <span className="ml-1 font-medium text-slate-400">({optionalLabel})</span>}</label>
    <input id={id} className="field-input" aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} {...input}/>
    {error ? <p id={`${id}-error`} className="field-error">{error}</p> : hint ? <p className="field-hint">{hint}</p> : null}
  </div>
}

export function SelectField({ id, label, error, value, onChange, children, className = '', disabled, autoComplete }: {
  id: string; label: string; error?: string; value: string; onChange: (value: string) => void; children: ReactNode
  className?: string; disabled?: boolean; autoComplete?: string
}) {
  return <div className={className}>
    <label htmlFor={id} className="field-label">{label}</label>
    <select id={id} className="field-input" value={value} disabled={disabled} autoComplete={autoComplete} aria-invalid={Boolean(error)} onChange={(event) => onChange(event.target.value)}>{children}</select>
    {error && <p className="field-error">{error}</p>}
  </div>
}

export function LoadingBlock({ className = 'h-64' }: { className?: string }) {
  return <div className={`skeleton rounded-2xl ${className}`} aria-busy="true"/>
}
