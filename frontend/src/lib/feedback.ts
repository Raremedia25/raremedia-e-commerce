// Visit counting and ratings.
//
// A visitor is a random id kept in this browser (no personal data). The
// database stores one visit per visitor per day and accepts ratings through
// two functions; only admins can read either (see migration 0012).
import { AppError, toAppError } from './errors'
import { supabase } from './supabase'
import { newUuid } from './uuid'

export type RatingContext = 'order' | 'payment' | 'chat' | 'tracking' | 'visit'

const VISITOR_KEY = 'rm-visitor'
const VISIT_DAY_KEY = 'rm-visit-day'
const RATED_KEY = 'rm-rated-at'
const DISMISSED_KEY = 'rm-rating-dismissed'
const ASK_EVENT = 'rm-ask-rating'
/** After someone has rated, do not ask again for this long (a new order asks again). */
const ASK_AGAIN_AFTER_DAYS = 30

const read = (storage: Storage, key: string) => { try { return storage.getItem(key) } catch { return null } }
const write = (storage: Storage, key: string, value: string) => { try { storage.setItem(key, value) } catch { /* private mode */ } }

function visitorId(): string {
  let id = read(localStorage, VISITOR_KEY)
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) { id = newUuid(); write(localStorage, VISITOR_KEY, id) }
  return id
}

/** Count today's visit (once per day per browser). Never throws: counting must not disturb the visitor. */
export async function recordVisit(): Promise<void> {
  if (!supabase) return
  const today = new Date().toISOString().slice(0, 10)
  if (read(localStorage, VISIT_DAY_KEY) === today) return
  try {
    const { error } = await supabase.rpc('record_visit', { p_visitor: visitorId() })
    if (!error) write(localStorage, VISIT_DAY_KEY, today)
  } catch { /* offline: try again on the next page load */ }
}

export async function submitRating(rating: number, comment: string, context: RatingContext): Promise<void> {
  if (!supabase) throw new AppError('not_configured')
  const { error } = await supabase.rpc('submit_rating', { p_rating: rating, p_comment: comment.trim(), p_context: context, p_visitor: visitorId() })
  if (error) throw toAppError(error)
  write(localStorage, RATED_KEY, String(Date.now()))
}

/** Whether to show the rating question now. */
export function shouldAskForRating(context: RatingContext): boolean {
  if (!supabase) return false
  if (read(sessionStorage, DISMISSED_KEY)) return false          // closed during this visit: do not insist
  const ratedAt = Number(read(localStorage, RATED_KEY) ?? 0)
  if (!ratedAt) return true
  if (context === 'order') return Date.now() - ratedAt > 60_000   // every new order may be rated
  return Date.now() - ratedAt > ASK_AGAIN_AFTER_DAYS * 86_400_000
}
export const dismissRatingForThisVisit = () => write(sessionStorage, DISMISSED_KEY, '1')

/** Ask the customer to rate the store after they finished something (shown by <RatingPrompt/>). */
export function askForRating(context: RatingContext, delayMs = 2500): void {
  window.setTimeout(() => window.dispatchEvent(new CustomEvent<RatingContext>(ASK_EVENT, { detail: context })), delayMs)
}
export function onAskForRating(handler: (context: RatingContext) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<RatingContext>).detail)
  window.addEventListener(ASK_EVENT, listener)
  return () => window.removeEventListener(ASK_EVENT, listener)
}
