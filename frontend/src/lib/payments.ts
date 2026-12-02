// Payments.
//
// Cash on Delivery: the order is created with a `pending` payment that an
// admin records as received when the cash is collected.
//
// MTN MoMo (manual): the customer sends the money to the store's MoMo number
// or MoMo Pay code, then uploads a screenshot of the confirmation message (or
// sends it on WhatsApp). The upload sets the payment to `processing`
// ("being checked"). An admin compares it with the money actually received
// and only then records the payment as received. Nothing in the browser can
// mark a payment as paid, and no payment is ever simulated.
//
// Card / online gateway: NOT integrated. It needs server code holding the
// provider's keys: checkout would call a Supabase Edge Function
// `payment-initiate`, and a webhook would confirm the payment. Until that
// exists, keep `online_gateway_enabled` off in store_settings.
import type { Order, PaymentMethod } from '../types'
import { AppError, toAppError } from './errors'
import { supabase } from './supabase'
import { newUuid } from './uuid'

export type PaymentInitiation =
  /** Nothing to do now (Cash on Delivery). */
  | { status: 'not_required' }
  /** The customer pays outside the site and then sends proof (MTN MoMo). */
  | { status: 'manual' }
  /** The customer must be sent to the provider's hosted payment page. */
  | { status: 'redirect'; url: string }

export interface PaymentProvider {
  method: PaymentMethod
  initiate(order: Order, context: { phone: string }): Promise<PaymentInitiation>
}

export const paymentProviders: Record<PaymentMethod, PaymentProvider> = {
  cash_on_delivery: { method: 'cash_on_delivery', initiate: async () => ({ status: 'not_required' }) },
  mtn_momo: { method: 'mtn_momo', initiate: async () => ({ status: 'manual' }) },
  online_gateway: {
    method: 'online_gateway',
    async initiate(order, context) {
      if (!supabase) throw new AppError('not_configured')
      const { data, error } = await supabase.functions.invoke('payment-initiate', {
        body: { order_number: order.order_number, method: 'online_gateway', phone: context.phone },
      })
      if (error || !data) throw new AppError('payment_provider_unavailable')
      if (data.status === 'redirect' && typeof data.url === 'string' && data.url.startsWith('https://')) {
        return { status: 'redirect', url: data.url }
      }
      throw new AppError('payment_provider_unavailable')
    },
  },
}

// --- MTN MoMo details and proof of payment ---------------------------------

export interface MomoDetails {
  number: string
  name: string
  payCode: string
  payName: string
  /** International format, digits only. */
  whatsapp: string
}

/** The MoMo number, code and WhatsApp number customers pay and write to (set in Admin > Delivery & settings). */
export async function getMomoDetails(): Promise<MomoDetails> {
  if (!supabase) throw new AppError('not_configured')
  const { data, error } = await supabase.from('store_settings').select('setting_key,setting_value')
    .in('setting_key', ['momo_number', 'momo_name', 'momo_pay_code', 'momo_pay_name', 'whatsapp_number'])
  if (error) throw toAppError(error)
  const value = (key: string) => String((data ?? []).find((row) => row.setting_key === key)?.setting_value ?? '')
  return { number: value('momo_number'), name: value('momo_name'), payCode: value('momo_pay_code'), payName: value('momo_pay_name'), whatsapp: value('whatsapp_number') }
}

export const PROOF_MAX_BYTES = 5 * 1024 * 1024
const proofExtensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
export const isAcceptableProof = (file: File) => file.type in proofExtensions && file.size > 0 && file.size <= PROOF_MAX_BYTES

/**
 * Upload a payment screenshot and attach it to the order.
 * `contact` is the phone number or email used at checkout; signed-in customers can pass ''.
 * Returns the order with its new payment status ("processing" = being checked).
 */
export async function submitPaymentProof(orderNumber: string, contact: string, file: File, note: string): Promise<{ payment_status: Order['payment_status'] }> {
  if (!supabase) throw new AppError('not_configured')
  if (!isAcceptableProof(file)) throw new AppError('invalid_file')
  const path = `${orderNumber}/${newUuid()}.${proofExtensions[file.type]}`
  const upload = await supabase.storage.from('payment-proofs').upload(path, file, { contentType: file.type, upsert: false })
  if (upload.error) throw new AppError('upload_failed', upload.error.message)
  const { data, error } = await supabase.rpc('submit_payment_proof', { p_order_number: orderNumber, p_contact: contact, p_file_path: path, p_note: note })
  if (error) throw toAppError(error)
  return { payment_status: (data as { payment_status: Order['payment_status'] }).payment_status }
}
