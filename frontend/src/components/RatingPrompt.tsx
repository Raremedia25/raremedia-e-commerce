import { useEffect, useState, type FormEvent } from 'react'
import { Star, X } from 'lucide-react'
import { useT } from '../i18n/useT'
import type { MessageKey } from '../i18n/translations'
import { errorMessageKey } from '../lib/errors'
import { askForRating, dismissRatingForThisVisit, onAskForRating, shouldAskForRating, submitRating, type RatingContext } from '../lib/feedback'
import { Notice } from './ui'

/** A visitor who only looks around is asked after this long on the site. */
const ASK_VISITOR_AFTER_MS = 120_000

/**
 * "How was your experience?" — stars and an optional comment. It appears after
 * the customer finished something (order, payment proof, chat, tracking) or
 * has been browsing for a while. It never blocks the page and can be closed.
 */
export function RatingPrompt() {
  const t = useT()
  const [context, setContext] = useState<RatingContext | null>(null)
  const [rating, setRating] = useState(0)
  const [hover, setHover] = useState(0)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<MessageKey | null>(null)
  const [thanks, setThanks] = useState(false)

  useEffect(() => onAskForRating((asked) => {
    setContext((current) => current ?? (shouldAskForRating(asked) ? asked : null))
  }), [])
  useEffect(() => { askForRating('visit', ASK_VISITOR_AFTER_MS) }, [])
  // The thank-you closes by itself.
  useEffect(() => {
    if (!thanks) return
    const timer = window.setTimeout(() => { setContext(null); setThanks(false); setRating(0); setComment('') }, 3500)
    return () => window.clearTimeout(timer)
  }, [thanks])

  if (!context) return null
  const close = () => { dismissRatingForThisVisit(); setContext(null) }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!rating || busy) return
    setBusy(true); setError(null)
    try { await submitRating(rating, comment, context); setThanks(true) }
    catch (err) { setError(errorMessageKey(err)) }
    setBusy(false)
  }
  const shown = hover || rating
  const words: MessageKey[] = ['rating1', 'rating2', 'rating3', 'rating4', 'rating5']

  return <section role="dialog" aria-label={t('ratingTitle')} data-testid="rating-prompt"
    className="no-print fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[55] animate-toast-in rounded-[22px] border border-line bg-white p-5 shadow-lift sm:inset-x-auto sm:left-6 sm:w-[360px] lg:bottom-6">
    <button type="button" onClick={close} aria-label={t('ratingClose')} className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full text-slate-400 transition hover:bg-canvas hover:text-ink"><X size={17}/></button>
    {thanks ? <div className="py-3 pr-8" data-testid="rating-thanks">
      <h2 className="font-display text-lg font-extrabold text-ink">{t('ratingThanks')}</h2>
      <p className="mt-1 text-sm text-slate-600">{t('ratingThanksText')}</p>
    </div> : <form onSubmit={submit}>
      <h2 className="pr-9 font-display text-lg font-extrabold leading-snug text-ink">{t('ratingTitle')}</h2>
      <p className="mt-1 text-sm text-slate-600">{t('ratingText')}</p>
      <div className="mt-4 flex items-center gap-1" role="radiogroup" aria-label={t('ratingStars')} onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((value) => <button key={value} type="button" role="radio" aria-checked={rating === value} aria-label={`${value} — ${t(words[value - 1])}`}
          onMouseEnter={() => setHover(value)} onClick={() => setRating(value)}
          className="flex h-11 w-11 items-center justify-center rounded-full transition hover:scale-110">
          <Star size={30} className={value <= shown ? 'fill-accent-500 text-accent-500' : 'text-slate-300'}/>
        </button>)}
        {shown > 0 && <span className="ml-2 text-[13px] font-bold text-ink">{t(words[shown - 1])}</span>}
      </div>
      {rating > 0 && <>
        <label htmlFor="rating-comment" className="field-label mt-4">{t('ratingComment')} <span className="ml-1 font-medium text-slate-400">({t('optional')})</span></label>
        <textarea id="rating-comment" className="field-input" rows={3} maxLength={1000} placeholder={t('ratingCommentPlaceholder')} value={comment} onChange={(e) => setComment(e.target.value)}/>
      </>}
      {error && <div className="mt-3"><Notice tone="error">{t(error)}</Notice></div>}
      <div className="mt-4 flex items-center gap-3">
        <button type="submit" disabled={!rating || busy} className="primary-button !min-h-[44px] flex-1" data-testid="rating-send">{busy ? t('loading') : t('ratingSend')}</button>
        <button type="button" onClick={close} className="text-[13px] font-bold text-slate-500 hover:text-ink">{t('ratingLater')}</button>
      </div>
    </form>}
  </section>
}
