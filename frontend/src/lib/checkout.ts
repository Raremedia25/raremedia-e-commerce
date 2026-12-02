import type {
  Address, CheckoutConfig, DeliveryMethod, Order, OrderRequest, OrderSummary, PaymentMethod, Quote,
} from '../types'
import { AppError, toAppError } from './errors'
import { supabase } from './supabase'

function client() {
  if (!supabase) throw new AppError('not_configured')
  return supabase
}

type CartItemInput = { product_id: string; quantity: number; options?: Record<string, string> }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Products that exist in the database (demo catalogue ids are not UUIDs and can never be ordered). */
export const isOrderableProductId = (id: string) => UUID.test(id)

const num = (value: unknown) => Number(value ?? 0)

function toOrder(raw: any): Order {
  return {
    ...raw,
    exchange_rate: num(raw.exchange_rate),
    subtotal_original: num(raw.subtotal_original),
    discount_total: num(raw.discount_total),
    subtotal: num(raw.subtotal),
    delivery_fee: num(raw.delivery_fee),
    total: num(raw.total),
    total_in_currency: num(raw.total_in_currency),
    items: (raw.items ?? []).map((item: any) => ({
      ...item,
      quantity: num(item.quantity),
      unit_original_price: num(item.unit_original_price),
      unit_price: num(item.unit_price),
      unit_discount: num(item.unit_discount),
      line_total: num(item.line_total),
    })),
  } as Order
}

/** Delivery methods and which payment methods the store has switched on. */
export async function getCheckoutConfig(): Promise<CheckoutConfig> {
  const db = client()
  const [methods, settings] = await Promise.all([
    db.from('delivery_methods')
      .select('id,code,name_en,name_rw,description_en,description_rw,zone,province_scope,fee,allows_cash_on_delivery')
      .eq('is_active', true).order('sort_order'),
    db.from('store_settings').select('setting_key,setting_value')
      .in('setting_key', ['cod_enabled', 'mtn_momo_enabled', 'online_gateway_enabled']),
  ])
  if (methods.error) throw toAppError(methods.error)
  if (settings.error) throw toAppError(settings.error)
  const enabled = (key: string) => (settings.data ?? []).some((row) => row.setting_key === key && row.setting_value === true)
  return {
    deliveryMethods: (methods.data ?? []).map((m) => ({ ...m, fee: num(m.fee) })) as DeliveryMethod[],
    paymentMethods: {
      cash_on_delivery: enabled('cod_enabled'),
      mtn_momo: enabled('mtn_momo_enabled'),
      online_gateway: enabled('online_gateway_enabled'),
    } satisfies Record<PaymentMethod, boolean>,
  }
}

/** Server-side prices, promotions and stock for the cart. Nothing is reserved or changed. */
export async function quoteCart(items: CartItemInput[], deliveryMethodId: string | null): Promise<Quote> {
  const { data, error } = await client().rpc('checkout_quote', { p_items: items, p_delivery_method_id: deliveryMethodId })
  if (error) throw toAppError(error)
  const raw = data as any
  return {
    ...raw,
    subtotal_original: num(raw.subtotal_original), discount_total: num(raw.discount_total), subtotal: num(raw.subtotal),
    delivery_fee: num(raw.delivery_fee), total: num(raw.total), exchange_rate: num(raw.exchange_rate),
    lines: (raw.lines ?? []).map((line: any) => ({
      ...line, quantity: num(line.quantity), stock_quantity: num(line.stock_quantity),
      unit_original_price: num(line.unit_original_price), unit_price: num(line.unit_price), line_total: num(line.line_total),
      options: line.options ?? {}, options_valid: line.options_valid !== false,
    })),
  } as Quote
}

/**
 * Place an order. The database recalculates every price and checks stock; the
 * browser only sends product ids, quantities and the customer's details.
 * Sending the same idempotency_key again returns the order already created.
 */
export async function createOrder(request: OrderRequest): Promise<Order> {
  const { data, error } = await client().rpc('create_order', { p_order: request })
  if (error) throw toAppError(error)
  return toOrder(data)
}

export async function listMyOrders(): Promise<OrderSummary[]> {
  const { data, error } = await client().from('orders')
    .select('order_number,status,created_at,currency,exchange_rate,total,order_items(quantity)')
    .order('created_at', { ascending: false })
  if (error) throw toAppError(error)
  return (data ?? []).map((row: any) => ({
    order_number: row.order_number, status: row.status, created_at: row.created_at, currency: row.currency,
    exchange_rate: num(row.exchange_rate), total: num(row.total),
    item_count: (row.order_items ?? []).reduce((sum: number, item: any) => sum + num(item.quantity), 0),
  }))
}

/** A signed-in customer's own order. Returns null when it does not exist or belongs to someone else. */
export async function getMyOrder(orderNumber: string): Promise<Order | null> {
  const { data, error } = await client().rpc('get_my_order', { p_order_number: orderNumber })
  if (error) throw toAppError(error)
  return data ? toOrder(data) : null
}

/** Guest tracking: order number + the phone number or email used at checkout. */
export async function trackOrder(orderNumber: string, contact: string): Promise<Order | null> {
  const { data, error } = await client().rpc('get_order_for_guest', { p_order_number: orderNumber, p_contact: contact })
  if (error) throw toAppError(error)
  return data ? toOrder(data) : null
}

// --- Addresses (protected by Row Level Security: customers only reach their own rows) ---

const addressColumns = 'id,full_name,phone,country,province,district,sector,cell,village,address_line,city,postal_code,delivery_instructions,is_default'
const blank = (value: unknown) => (typeof value === 'string' ? value : '')
const toAddress = (row: any): Address => ({
  id: row.id, full_name: blank(row.full_name), phone: blank(row.phone), country: blank(row.country) || 'RW',
  province: blank(row.province), district: blank(row.district), sector: blank(row.sector), cell: blank(row.cell),
  village: blank(row.village), address_line: blank(row.address_line), city: blank(row.city),
  postal_code: blank(row.postal_code), delivery_instructions: blank(row.delivery_instructions), is_default: Boolean(row.is_default),
})

export async function listAddresses(): Promise<Address[]> {
  const { data, error } = await client().from('customer_addresses').select(addressColumns)
    .order('is_default', { ascending: false }).order('created_at', { ascending: false })
  if (error) throw toAppError(error)
  return (data ?? []).map(toAddress)
}

export async function saveAddress(address: Address): Promise<Address> {
  const text = (value: string) => value.trim() || null
  const row = {
    full_name: address.full_name.trim(), phone: address.phone.trim(), country: address.country,
    province: text(address.province), district: text(address.district), sector: text(address.sector),
    cell: text(address.cell), village: text(address.village), address_line: text(address.address_line),
    city: text(address.city), postal_code: text(address.postal_code),
    delivery_instructions: text(address.delivery_instructions), is_default: Boolean(address.is_default),
  }
  const query = address.id
    ? client().from('customer_addresses').update(row).eq('id', address.id)
    : client().from('customer_addresses').insert(row)
  const { data, error } = await query.select(addressColumns).single()
  if (error) throw toAppError(error)
  return toAddress(data)
}

export async function deleteAddress(id: string): Promise<void> {
  const { error } = await client().from('customer_addresses').delete().eq('id', id)
  if (error) throw toAppError(error)
}

// --- Saved cart for signed-in customers ---

export async function fetchSavedCart(): Promise<CartItemInput[]> {
  const { data, error } = await client().from('cart_items').select('product_id,quantity,options')
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({ product_id: row.product_id as string, quantity: num(row.quantity), options: (row.options ?? {}) as Record<string, string> }))
}

export async function saveCart(items: CartItemInput[]): Promise<void> {
  const { error } = await client().rpc('sync_cart', { p_items: items.filter((item) => isOrderableProductId(item.product_id)) })
  if (error) throw toAppError(error)
}
