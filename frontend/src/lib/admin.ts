// Data access for the admin screens.
//
// Every call here goes through the same public Supabase client as the
// storefront. What an admin may do is decided by the database: the RLS
// policies check that the signed-in user's profile role is 'admin', so these
// functions simply fail (or return nothing) for anyone else.
import type { Category, Currency, DeliveryMethod, Order, OrderStatus, PaymentMethod, PaymentStatus, ProductOptionGroup } from '../types'
import { AppError, toAppError } from './errors'
import { supabase } from './supabase'

function client() {
  if (!supabase) throw new AppError('not_configured')
  return supabase
}
const num = (value: unknown) => Number(value ?? 0)

// --- Orders ---------------------------------------------------------------

export interface AdminOrderRow {
  id: string
  order_number: string
  status: OrderStatus
  created_at: string
  customer_full_name: string
  customer_phone: string
  currency: Currency
  exchange_rate: number
  total: number
  payment_method: PaymentMethod
  destination: string
}

export interface AdminOrder {
  id: string
  admin_notes: string
  payment: { id: string; status: PaymentStatus; amount: number } | null
  order: Order
}

export interface PaymentProof {
  id: string
  note: string | null
  created_at: string
  /** Short-lived link to the private screenshot; null when it could not be created. */
  url: string | null
}

/** Proofs of payment for an order, each with a temporary link to its private screenshot. */
export async function listPaymentProofs(orderId: string): Promise<PaymentProof[]> {
  const db = client()
  const { data, error } = await db.from('payment_proofs').select('id,file_path,note,created_at').eq('order_id', orderId).order('created_at')
  if (error) throw toAppError(error)
  return Promise.all((data ?? []).map(async (row: any) => {
    const signed = await db.storage.from('payment-proofs').createSignedUrl(row.file_path, 600)
    return { id: row.id, note: row.note, created_at: row.created_at, url: signed.data?.signedUrl ?? null }
  }))
}

export interface OrderStats {
  today: number
  awaitingAction: number
  sales: number
  byStatus: Record<OrderStatus, number>
}

export const ORDER_PAGE_SIZE = 25

export async function listOrders(options: { status: OrderStatus | ''; search: string; offset: number }): Promise<AdminOrderRow[]> {
  let query = client().from('orders')
    .select('id,order_number,status,created_at,customer_full_name,customer_phone,currency,exchange_rate,total,payment_method,ship_country,ship_district,ship_city')
    .order('created_at', { ascending: false })
    .range(options.offset, options.offset + ORDER_PAGE_SIZE - 1)
  if (options.status) query = query.eq('status', options.status)
  // Only letters, digits, spaces and dashes reach the filter, so the search text cannot alter it.
  const term = options.search.replace(/[^\p{L}\p{N} -]/gu, '').trim()
  if (term) {
    const digits = term.replace(/\D/g, '')
    const parts = [`order_number.ilike.*${term}*`, `customer_full_name.ilike.*${term}*`]
    // Compare the last 9 digits so 0788…, 788… and +250 788… all find the same customer.
    if (digits.length >= 3) parts.push(`customer_phone_digits.ilike.*${digits.slice(-9)}*`)
    query = query.or(parts.join(','))
  }
  const { data, error } = await query
  if (error) throw toAppError(error)
  return (data ?? []).map((row: any) => ({
    id: row.id, order_number: row.order_number, status: row.status, created_at: row.created_at,
    customer_full_name: row.customer_full_name, customer_phone: row.customer_phone, currency: row.currency,
    exchange_rate: num(row.exchange_rate), total: num(row.total), payment_method: row.payment_method,
    destination: [row.ship_district || row.ship_city, row.ship_country].filter(Boolean).join(', '),
  }))
}

export async function getOrderStats(): Promise<OrderStats> {
  const { data, error } = await client().from('orders').select('status,total,created_at')
  if (error) throw toAppError(error)
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0)
  const stats: OrderStats = {
    today: 0, awaitingAction: 0, sales: 0,
    byStatus: { pending: 0, confirmed: 0, processing: 0, shipped: 0, delivered: 0, cancelled: 0 },
  }
  for (const row of data ?? []) {
    const status = row.status as OrderStatus
    stats.byStatus[status] += 1
    if (new Date(row.created_at as string) >= startOfToday) stats.today += 1
    if (status === 'pending' || status === 'confirmed' || status === 'processing') stats.awaitingAction += 1
    if (status !== 'cancelled') stats.sales += num(row.total)
  }
  return stats
}

export async function getOrder(orderNumber: string): Promise<AdminOrder | null> {
  const { data, error } = await client().from('orders').select('*,order_items(*),payments(*)').eq('order_number', orderNumber).maybeSingle()
  if (error) throw toAppError(error)
  if (!data) return null
  const row = data as any
  const payment = (row.payments ?? [])[0] ?? null
  return {
    id: row.id,
    admin_notes: row.admin_notes ?? '',
    payment: payment ? { id: payment.id, status: payment.status, amount: num(payment.amount) } : null,
    order: {
      order_number: row.order_number, status: row.status, created_at: row.created_at, updated_at: row.updated_at,
      currency: row.currency, exchange_rate: num(row.exchange_rate), subtotal_original: num(row.subtotal_original),
      discount_total: num(row.discount_total), subtotal: num(row.subtotal), delivery_fee: num(row.delivery_fee),
      total: num(row.total), total_in_currency: num(row.total_in_currency),
      delivery_method_code: row.delivery_method_code, delivery_method_name: row.delivery_method_name,
      payment_method: row.payment_method, payment_status: payment?.status ?? null, paid_at: payment?.status === 'paid' ? payment.paid_at ?? null : null,
      customer: { full_name: row.customer_full_name, phone: row.customer_phone, email: row.customer_email },
      address: {
        full_name: row.ship_full_name, phone: row.ship_phone, country: row.ship_country, province: row.ship_province ?? '',
        district: row.ship_district ?? '', sector: row.ship_sector ?? '', cell: row.ship_cell ?? '', village: row.ship_village ?? '',
        address_line: row.ship_address_line ?? '', city: row.ship_city ?? '', postal_code: row.ship_postal_code ?? '',
        delivery_instructions: row.delivery_instructions ?? '',
      },
      items: (row.order_items ?? []).map((item: any) => ({
        product_id: item.product_id, product_name: item.product_name, product_slug: item.product_slug,
        product_image_url: item.product_image_url, quantity: num(item.quantity),
        unit_original_price: num(item.unit_original_price), unit_price: num(item.unit_price),
        unit_discount: num(item.unit_discount), promotion_name: item.promotion_name, line_total: num(item.line_total),
        selected_options: item.selected_options ?? {},
      })),
    },
  }
}

/** Change the status and/or the internal notes. Cancelling returns the stock (database trigger). */
export async function updateOrder(id: string, changes: { status?: OrderStatus; admin_notes?: string }): Promise<void> {
  const { data, error } = await client().from('orders').update(changes).eq('id', id).select('id')
  if (error) throw toAppError(error)
  if (!data?.length) throw new AppError('not_authorized')
}

/** Record that the money for an order was really received (for example cash handed over on delivery). */
export async function recordPaymentReceived(paymentId: string): Promise<void> {
  const { data, error } = await client().from('payments').update({ status: 'paid' }).eq('id', paymentId).select('id')
  if (error) throw toAppError(error)
  if (!data?.length) throw new AppError('not_authorized')
}

// --- Catalogue --------------------------------------------------------------

export interface AdminProduct {
  id?: string
  name: string
  slug: string
  sku: string
  description: string
  price: number
  stock_quantity: number
  image_url: string
  /** Extra gallery image URLs, in display order. */
  gallery: string[]
  /** Choices the customer makes (size, storage, weight...). */
  options: ProductOptionGroup[]
  category_id: string
  is_featured: boolean
  is_active: boolean
  /** What the store paid for one unit (admins only; used for the profit report). Null = not entered. */
  cost_price: number | null
}

export const slugify = (text: string) =>
  text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)

export async function listProducts(): Promise<AdminProduct[]> {
  const { data, error } = await client().from('products')
    .select('id,name,slug,sku,description,price,stock_quantity,image_url,category_id,is_featured,is_active,options,product_images(image_url,sort_order)').order('name')
  if (error) throw toAppError(error)
  // Cost prices live in their own admin-only table. If it is not there yet, products still load.
  const costs = new Map<string, number>()
  const costRows = await client().from('product_costs').select('product_id,cost_price')
  for (const row of costRows.data ?? []) costs.set(row.product_id as string, num(row.cost_price))
  return (data ?? []).map((row: any) => ({
    cost_price: costs.get(row.id) ?? null,
    id: row.id, name: row.name, slug: row.slug, sku: row.sku ?? '', description: row.description ?? '', price: num(row.price),
    stock_quantity: num(row.stock_quantity), image_url: row.image_url ?? '', category_id: row.category_id ?? '',
    gallery: [...(row.product_images ?? [])].sort((a: any, b: any) => a.sort_order - b.sort_order).map((image: any) => image.image_url as string),
    is_featured: Boolean(row.is_featured), is_active: Boolean(row.is_active), options: Array.isArray(row.options) ? row.options : [],
  }))
}

export async function saveProduct(product: AdminProduct): Promise<void> {
  const row = {
    name: product.name.trim(), slug: slugify(product.slug || product.name), sku: product.sku.trim() || null,
    description: product.description.trim(), price: product.price, currency: 'RWF', stock_quantity: product.stock_quantity,
    image_url: product.image_url.trim() || null, category_id: product.category_id || null,
    is_featured: product.is_featured, is_active: product.is_active, options: product.options,
  }
  const query = product.id ? client().from('products').update(row).eq('id', product.id) : client().from('products').insert(row)
  const { data, error } = await query.select('id')
  if (error) throw toAppError(error)
  const id = data?.[0]?.id as string | undefined
  if (!id) throw new AppError('not_authorized')

  // Replace the gallery images.
  const removed = await client().from('product_images').delete().eq('product_id', id)
  if (removed.error) throw toAppError(removed.error)
  const urls = [...new Set(product.gallery.map((url) => url.trim()).filter((url) => /^https?:\/\//i.test(url) && url !== row.image_url))]
  if (urls.length) {
    const added = await client().from('product_images').insert(urls.map((image_url, index) => ({ product_id: id, image_url, sort_order: index + 1 })))
    if (added.error) throw toAppError(added.error)
  }

  // Cost price: saved, changed or removed.
  if (product.cost_price === null) {
    await client().from('product_costs').delete().eq('product_id', id)   // nothing to remove is fine
  } else {
    const changed = await client().from('product_costs').update({ cost_price: product.cost_price, updated_at: new Date().toISOString() }).eq('product_id', id).select('product_id')
    if (changed.error) throw toAppError(changed.error)
    if (!changed.data?.length) {
      const added = await client().from('product_costs').insert({ product_id: id, cost_price: product.cost_price })
      if (added.error) throw toAppError(added.error)
    }
  }
}

// --- Report -------------------------------------------------------------------

export interface Report {
  orders: number
  cancelled_orders: number
  items_sold: number
  /** Products only, after discounts. */
  product_sales: number
  delivery_fees: number
  /** Products + delivery, for every order that is not cancelled. */
  total_amount: number
  /** The part of total_amount recorded as paid. */
  amount_paid: number
  /** Product sales minus cost price, for the items whose cost price is known. */
  profit: number
  items_without_cost: number
  customers_total: number
  customers_new: number
  visits: number
  visitors: number
  ratings_count: number
  ratings_average: number | null
  products: { name: string; quantity: number; sales: number; profit: number | null }[]
  ratings: { id: string; rating: number; comment: string | null; context: string; created_at: string; customer: string | null }[]
}

/** Sales, profit, customers, visits and ratings. Dates are YYYY-MM-DD days in Rwanda time; null = no limit. */
export async function getReport(from: string | null, to: string | null): Promise<Report> {
  const { data, error } = await client().rpc('admin_report', { p_from: from, p_to: to })
  if (error) throw toAppError(error)
  const row = (data ?? {}) as Record<string, any>
  return {
    orders: num(row.orders), cancelled_orders: num(row.cancelled_orders), items_sold: num(row.items_sold),
    product_sales: num(row.product_sales), delivery_fees: num(row.delivery_fees), total_amount: num(row.total_amount),
    amount_paid: num(row.amount_paid), profit: num(row.profit), items_without_cost: num(row.items_without_cost),
    customers_total: num(row.customers_total), customers_new: num(row.customers_new), visits: num(row.visits), visitors: num(row.visitors),
    ratings_count: num(row.ratings_count), ratings_average: row.ratings_average === null || row.ratings_average === undefined ? null : num(row.ratings_average),
    products: (row.products ?? []).map((item: any) => ({ name: String(item.name), quantity: num(item.quantity), sales: num(item.sales), profit: item.profit === null ? null : num(item.profit) })),
    ratings: (row.ratings ?? []).map((item: any) => ({ id: String(item.id), rating: num(item.rating), comment: item.comment ?? null, context: String(item.context), created_at: String(item.created_at), customer: item.customer ?? null })),
  }
}

export async function listCategories(): Promise<Category[]> {
  const { data, error } = await client().from('categories').select('id,name,slug,image_url').order('sort_order')
  if (error) throw toAppError(error)
  return (data ?? []) as Category[]
}

export async function addCategory(name: string): Promise<void> {
  const { error } = await client().from('categories').insert({ name: name.trim(), slug: slugify(name) })
  if (error) throw toAppError(error)
}

// --- Promotions -------------------------------------------------------------

export interface AdminPromotion {
  id?: string
  name: string
  discount_type: 'percentage' | 'fixed'
  discount_value: number
  starts_at: string
  ends_at: string
  is_active: boolean
  product_ids: string[]
}

export async function listPromotions(): Promise<AdminPromotion[]> {
  const { data, error } = await client().from('promotions')
    .select('id,name,discount_type,discount_value,starts_at,ends_at,is_active,promotion_products(product_id)').order('ends_at', { ascending: false })
  if (error) throw toAppError(error)
  return (data ?? []).map((row: any) => ({
    id: row.id, name: row.name, discount_type: row.discount_type, discount_value: num(row.discount_value),
    starts_at: row.starts_at, ends_at: row.ends_at, is_active: Boolean(row.is_active),
    product_ids: (row.promotion_products ?? []).map((link: any) => link.product_id as string),
  }))
}

export async function savePromotion(promotion: AdminPromotion): Promise<void> {
  const db = client()
  const row = {
    name: promotion.name.trim(), discount_type: promotion.discount_type, discount_value: promotion.discount_value,
    starts_at: promotion.starts_at, ends_at: promotion.ends_at, is_active: promotion.is_active,
  }
  const query = promotion.id ? db.from('promotions').update(row).eq('id', promotion.id) : db.from('promotions').insert(row)
  const { data, error } = await query.select('id')
  if (error) throw toAppError(error)
  const id = data?.[0]?.id as string | undefined
  if (!id) throw new AppError('not_authorized')

  // Replace the list of products the promotion applies to.
  const removed = await db.from('promotion_products').delete().eq('promotion_id', id)
  if (removed.error) throw toAppError(removed.error)
  if (promotion.product_ids.length) {
    const added = await db.from('promotion_products').insert(promotion.product_ids.map((product_id) => ({ promotion_id: id, product_id })))
    if (added.error) throw toAppError(added.error)
  }
}

export async function deletePromotion(id: string): Promise<void> {
  const { error } = await client().from('promotions').delete().eq('id', id)
  if (error) throw toAppError(error)
}

// --- Delivery methods and store settings -------------------------------------

export type AdminDeliveryMethod = DeliveryMethod & { is_active: boolean }

export async function listDeliveryMethods(): Promise<AdminDeliveryMethod[]> {
  const { data, error } = await client().from('delivery_methods')
    .select('id,code,name_en,name_rw,description_en,description_rw,zone,province_scope,fee,allows_cash_on_delivery,is_active').order('sort_order')
  if (error) throw toAppError(error)
  return (data ?? []).map((row: any) => ({ ...row, fee: num(row.fee) })) as AdminDeliveryMethod[]
}

export async function saveDeliveryMethod(method: Pick<AdminDeliveryMethod, 'id' | 'fee' | 'allows_cash_on_delivery' | 'is_active'>): Promise<void> {
  const { data, error } = await client().from('delivery_methods')
    .update({ fee: method.fee, allows_cash_on_delivery: method.allows_cash_on_delivery, is_active: method.is_active }).eq('id', method.id).select('id')
  if (error) throw toAppError(error)
  if (!data?.length) throw new AppError('not_authorized')
}

export interface StoreSettings {
  rwf_per_usd: number
  cod_enabled: boolean
  mtn_momo_enabled: boolean
  online_gateway_enabled: boolean
  chat_assistant_enabled: boolean
  momo_number: string
  momo_name: string
  momo_pay_code: string
  momo_pay_name: string
  whatsapp_number: string
}

const settingKeys = ['rwf_per_usd', 'cod_enabled', 'mtn_momo_enabled', 'online_gateway_enabled', 'chat_assistant_enabled', 'momo_number', 'momo_name', 'momo_pay_code', 'momo_pay_name', 'whatsapp_number'] as const

export async function getStoreSettings(): Promise<StoreSettings> {
  const { data, error } = await client().from('store_settings').select('setting_key,setting_value')
    .in('setting_key', [...settingKeys])
  if (error) throw toAppError(error)
  const value = (key: string) => (data ?? []).find((row) => row.setting_key === key)?.setting_value
  const text = (key: string) => (typeof value(key) === 'string' ? (value(key) as string) : '')
  return {
    rwf_per_usd: num(value('rwf_per_usd')) || 1400,
    cod_enabled: value('cod_enabled') === true,
    mtn_momo_enabled: value('mtn_momo_enabled') === true,
    online_gateway_enabled: value('online_gateway_enabled') === true,
    chat_assistant_enabled: value('chat_assistant_enabled') === true,
    momo_number: text('momo_number'), momo_name: text('momo_name'), momo_pay_code: text('momo_pay_code'),
    momo_pay_name: text('momo_pay_name'), whatsapp_number: text('whatsapp_number'),
  }
}

/** Everything except the card gateway switch, which needs a provider integration first. */
export async function saveStoreSettings(settings: Omit<StoreSettings, 'online_gateway_enabled'>): Promise<void> {
  for (const [setting_key, setting_value] of Object.entries(settings)) {
    const { data, error } = await client().from('store_settings').update({ setting_value }).eq('setting_key', setting_key).select('setting_key')
    if (error) throw toAppError(error)
    if (!data?.length) throw new AppError('not_authorized')
  }
}
