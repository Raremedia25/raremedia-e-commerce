import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CheckCircle2, ImageUp, MessageCircle, Smartphone } from 'lucide-react'
import type { Order } from '../types'
import { useT } from '../i18n/useT'
import type { MessageKey } from '../i18n/translations'
import { errorMessageKey } from '../lib/errors'
import { getMomoDetails, isAcceptableProof, submitPaymentProof, type MomoDetails } from '../lib/payments'
import { formatPrice } from '../utils/pricing'
import { askForRating } from '../lib/feedback'
import { Notice } from './ui'

/**
 * Shown on an unpaid MTN MoMo order: where to send the money, then a form to
 * send the screenshot of the payment message (or a WhatsApp shortcut).
 * `contact` identifies a guest's order (the phone or email used at checkout).
 */
export function MomoPayment({ order, contact, onStatusChange }: {
  order: Order
  contact: string
  onStatusChange?: (status: Order['payment_status']) => void
}) {
  const t = useT()
  const [details, setDetails] = useState<MomoDetails | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [note, setNote] = useState('')
  const [status, setStatus] = useState(order.payment_status)
  const [error, setError] = useState<MessageKey | null>(null)
  const [busy, setBusy] = useState(false)
  const [justSent, setJustSent] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => { getMomoDetails().then(setDetails).catch(() => undefined) }, [])
  useEffect(() => { setStatus(order.payment_status) }, [order.payment_status])

  if (order.payment_method !== 'mtn_momo' || order.status === 'cancelled' || status === 'paid' || status === 'refunded' || status === 'cancelled') return null

  const amount = formatPrice(order.total, 'RWF', 1)
  const rawAmount = Math.round(order.total)
  const whatsappText = encodeURIComponent(`RAREMEDIA — ${t('momoProofTitle')}: ${order.order_number} (${amount})`)

  const choose = (chosen: File | null) => {
    setError(null); setJustSent(false)
    if (chosen && !isAcceptableProof(chosen)) { setFile(null); setError('errFileType'); return }
    setFile(chosen)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!file) return setError('errFileType')
    setBusy(true); setError(null)
    try {
      const result = await submitPaymentProof(order.order_number, contact, file, note)
      setStatus(result.payment_status); onStatusChange?.(result.payment_status)
      setFile(null); setNote(''); setJustSent(true); askForRating('payment')
      if (input.current) input.current.value = ''
    } catch (err) { setError(errorMessageKey(err)) }
    setBusy(false)
  }

  return <div className="panel space-y-5 !border-accent-400 bg-accent-50/40" data-testid="momo-payment">
    <div className="flex items-center gap-3">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-500 text-ink"><Smartphone size={21}/></span>
      <div><h2 className="font-display text-lg font-extrabold text-ink">{t('momoTitle')}</h2>
        <p className="text-sm text-slate-600">{t('momoAmount')}: <b className="text-ink" data-testid="momo-amount">{amount}</b></p></div>
    </div>

    {details && <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-2xl border border-line bg-white p-4">
        <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">{t('momoSendTo')}</p>
        <p className="mt-1.5 font-display text-xl font-extrabold tracking-tight text-ink" data-testid="momo-number">{details.number}</p>
        <p className="text-sm font-semibold text-slate-600">{details.name}</p>
        <p className="mt-2 text-xs text-slate-500">{t('momoDial')} <code className="rounded bg-canvas px-1.5 py-0.5 font-bold text-ink">*182*1*1*{details.number}*{rawAmount}#</code></p>
      </div>
      {details.payCode && <div className="rounded-2xl border border-line bg-white p-4">
        <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">{t('momoPayCode')}</p>
        <p className="mt-1.5 font-display text-xl font-extrabold tracking-tight text-ink" data-testid="momo-code">{details.payCode}</p>
        <p className="text-sm font-semibold text-slate-600">{details.payName}</p>
        <p className="mt-2 text-xs text-slate-500">{t('momoDial')} <code className="rounded bg-canvas px-1.5 py-0.5 font-bold text-ink">*182*8*1*{details.payCode}*{rawAmount}#</code></p>
      </div>}
    </div>}
    <p className="text-xs leading-5 text-slate-500">{t('momoReference', { number: order.order_number })}</p>

    <form onSubmit={submit} className="space-y-3 border-t border-accent-100 pt-5">
      <h3 className="font-display text-base font-extrabold text-ink">{t('momoProofTitle')}</h3>
      <p className="text-sm leading-6 text-slate-600">{t('momoProofText')}</p>
      {status === 'processing' && !justSent && <Notice tone="info">{t('paymentProcessing')}</Notice>}
      {justSent && <Notice tone="success"><span data-testid="proof-sent">{t('proofSent')}</span></Notice>}
      {error && <Notice tone="error">{t(error)}</Notice>}
      <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
        <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-white px-4 text-sm font-semibold text-slate-600 transition hover:border-brand-600 hover:text-brand-600">
          <ImageUp size={18} className="shrink-0"/>
          <span className="min-w-0 truncate">{file ? file.name : t('chooseScreenshot')}</span>
          {file && <CheckCircle2 size={16} className="ml-auto shrink-0 text-success"/>}
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" data-testid="proof-file" onChange={(e) => choose(e.target.files?.[0] ?? null)}/>
        </label>
        <input className="field-input" aria-label={t('transactionId')} placeholder={`${t('transactionId')} (${t('optional')})`} maxLength={60} value={note} onChange={(e) => setNote(e.target.value)}/>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy || !file} className="primary-button" data-testid="send-proof">{busy ? t('sendingProof') : t('sendProof')}</button>
        {details?.whatsapp && <a href={`https://wa.me/${details.whatsapp}?text=${whatsappText}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-success px-5 text-sm font-bold text-success transition hover:bg-success hover:text-white">
          <MessageCircle size={17}/> {t('sendOnWhatsApp')}
        </a>}
      </div>
    </form>
  </div>
}
