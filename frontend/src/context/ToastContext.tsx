import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, CheckCircle2, X } from 'lucide-react'

export interface ToastInput {
  message: string
  tone?: 'success' | 'error'
  /** Optional link shown next to the message, e.g. "View bag". */
  action?: { label: string; to: string }
}
interface Toast extends ToastInput { id: number }

const ToastContext = createContext<{ showToast: (toast: ToastInput) => void } | null>(null)
const DURATION = 3500

/** Small confirmations that appear briefly above the page ("Added to your bag"). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => setToasts((current) => current.filter((toast) => toast.id !== id)), [])
  const showToast = useCallback((toast: ToastInput) => {
    const id = nextId.current++
    setToasts((current) => [...current.slice(-2), { ...toast, id }])   // never more than three on screen
    window.setTimeout(() => dismiss(id), DURATION)
  }, [dismiss])
  const value = useMemo(() => ({ showToast }), [showToast])

  return <ToastContext.Provider value={value}>
    {children}
    <div className="pointer-events-none fixed inset-x-0 bottom-[84px] z-[70] flex flex-col items-center gap-2 px-4 lg:bottom-8" aria-live="polite">
      {toasts.map((toast) => <div key={toast.id} role="status" data-testid="toast"
        className="pointer-events-auto flex w-full max-w-sm animate-toast-in items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-sm font-semibold text-white shadow-lift">
        {toast.tone === 'error' ? <AlertCircle size={18} className="shrink-0 text-sale"/> : <CheckCircle2 size={18} className="shrink-0 text-emerald-400"/>}
        <span className="min-w-0 flex-1 leading-5">{toast.message}</span>
        {toast.action && <Link to={toast.action.to} onClick={() => dismiss(toast.id)} className="shrink-0 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-accent-400 hover:bg-white/20">{toast.action.label}</Link>}
        <button onClick={() => dismiss(toast.id)} className="shrink-0 text-slate-400 hover:text-white" aria-label="Dismiss"><X size={16}/></button>
      </div>)}
    </div>
  </ToastContext.Provider>
}

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used inside ToastProvider')
  return context
}
