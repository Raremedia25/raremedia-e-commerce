import type { MessageKey } from '../i18n/translations'

/** An error with a stable machine-readable code (from the database, Supabase Auth or the app itself). */
export class AppError extends Error {
  code: string
  details?: string
  constructor(code: string, details?: string) {
    super(code)
    this.name = 'AppError'
    this.code = code
    this.details = details
  }
}

/** Convert anything thrown by supabase-js into an AppError. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error
  const e = (error ?? {}) as { code?: string; message?: string; details?: string; status?: number; name?: string }
  const message = String(e.message ?? '')
  if (e.name === 'TypeError' || /failed to fetch|networkerror|load failed/i.test(message)) return new AppError('network')
  // Database functions raise P0001 with the code as the message, e.g. "stock_unavailable".
  if (e.code === 'P0001' && /^[a-z_]+$/.test(message)) return new AppError(message, e.details)
  if (e.code === '23505') return new AppError('duplicate', message)            // unique constraint
  if (e.code === '42501') return new AppError('not_authorized', message)       // RLS or missing privilege
  // Supabase Auth errors carry a `code` such as "invalid_credentials".
  if (e.code && /^[a-z_]+$/.test(e.code)) return new AppError(e.code, message)
  if (e.status === 429) return new AppError('over_request_rate_limit')
  return new AppError('unknown', message)
}

const errorMessages: Record<string, MessageKey> = {
  network: 'errNetwork',
  not_configured: 'errNotConfigured',
  // Supabase Auth
  invalid_credentials: 'errInvalidCredentials',
  user_already_exists: 'errEmailInUse',
  email_exists: 'errEmailInUse',
  weak_password: 'errWeakPassword',
  email_not_confirmed: 'errEmailNotConfirmed',
  over_email_send_rate_limit: 'errRateLimited',
  over_request_rate_limit: 'errRateLimited',
  same_password: 'errSamePassword',
  email_address_invalid: 'invalidEmail',
  validation_failed: 'invalidEmail',
  // Checkout (raised by backend/supabase/migrations/0002_customer_checkout.sql)
  stock_unavailable: 'errStock',
  product_unavailable: 'errProductUnavailable',
  option_required: 'errOptionRequired',
  cart_empty: 'errCartEmpty',
  address_incomplete: 'errAddress',
  delivery_method_invalid: 'errDeliveryMethod',
  payment_method_unavailable: 'errPaymentMethod',
  customer_phone_invalid: 'errPhone',
  customer_name_required: 'errName',
  customer_email_invalid: 'errEmail',
  // Payment proof and chat
  order_not_found: 'errOrderNotFound',
  already_paid: 'errAlreadyPaid',
  too_many_proofs: 'errTooManyProofs',
  invalid_file: 'errFileType',
  upload_failed: 'errUpload',
  too_many_messages: 'errTooManyMessages',
  rating_limit: 'errRatingLimit',
  rating_invalid: 'errRatingInvalid',
  // Admin
  duplicate: 'errDuplicate',
  not_authorized: 'errNotAuthorized',
  order_is_cancelled: 'errOrderCancelled',
  cancelled_order_cannot_be_reopened: 'errCannotReopen',
}

export function errorMessageKey(error: unknown): MessageKey {
  return errorMessages[toAppError(error).code] ?? 'errGeneric'
}
