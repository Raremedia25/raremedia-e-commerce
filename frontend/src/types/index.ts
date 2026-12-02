export type Currency = 'RWF' | 'USD'
export type Locale = 'en' | 'rw'

export interface Category {
  id: string
  name: string
  slug: string
  image_url?: string | null
}

export interface Product {
  id: string
  name: string
  slug: string
  description: string
  price: number
  currency: Currency
  stock_quantity: number
  image_url: string
  /** Choices the customer must make: size, storage, weight... Empty for most products. */
  options?: ProductOptionGroup[]
  /** Extra gallery images, in display order (the main image is `image_url`). */
  gallery?: string[]
  created_at?: string
  category_id: string | null
  category?: Category | null
  is_featured: boolean
  is_active: boolean
  promotion?: Promotion | null
}

export interface Promotion {
  id: string
  name: string
  discount_type: 'percentage' | 'fixed'
  discount_value: number
  starts_at: string
  ends_at: string
  is_active: boolean
}

/** One choice a product offers, e.g. Storage with 128GB and 256GB (+60,000). */
export interface ProductOptionGroup {
  name: string
  values: { label: string; price_delta?: number }[]
}

export interface CartLine {
  product: Product
  quantity: number
  /** The customer's choice: group name -> value label. */
  options?: Record<string, string>
}

// ---------------------------------------------------------------------------
// Customers, checkout and orders
// ---------------------------------------------------------------------------
export interface Profile {
  id: string
  full_name: string | null
  phone: string | null
  /** 'admin' unlocks the admin screens. The database, not the browser, enforces what an admin may do. */
  role: 'customer' | 'admin'
  preferred_language: Locale
  preferred_currency: Currency
}

/** Delivery address. Rwanda uses province/district/sector/cell/village; other countries use address_line/city/postal_code. */
export interface Address {
  id?: string
  full_name: string
  phone: string
  country: string
  province: string
  district: string
  sector: string
  cell: string
  village: string
  address_line: string
  city: string
  postal_code: string
  delivery_instructions: string
  is_default?: boolean
}

export interface DeliveryMethod {
  id: string
  code: string
  name_en: string
  name_rw: string
  description_en: string | null
  description_rw: string | null
  zone: 'rwanda' | 'international'
  province_scope: 'kigali' | 'outside_kigali' | null
  fee: number
  allows_cash_on_delivery: boolean
}

export type PaymentMethod = 'cash_on_delivery' | 'mtn_momo' | 'online_gateway'
export type PaymentStatus = 'pending' | 'processing' | 'paid' | 'failed' | 'cancelled' | 'refunded'
export type OrderStatus = 'pending' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled'

export interface CheckoutConfig {
  deliveryMethods: DeliveryMethod[]
  paymentMethods: Record<PaymentMethod, boolean>
}

/** Server-calculated prices for the cart. All amounts are in RWF. */
export interface QuoteLine {
  product_id: string
  name: string
  slug: string
  image_url: string | null
  quantity: number
  stock_quantity: number
  is_available: boolean
  unit_original_price: number
  unit_price: number
  promotion_name: string | null
  line_total: number
  options: Record<string, string>
  /** False when a required option is missing or no longer offered. */
  options_valid: boolean
}

export interface Quote {
  lines: QuoteLine[]
  all_available: boolean
  missing_products: number
  subtotal_original: number
  discount_total: number
  subtotal: number
  delivery_fee: number
  total: number
  exchange_rate: number
}

export interface OrderItem {
  product_id: string | null
  product_name: string
  product_slug: string | null
  product_image_url: string | null
  quantity: number
  unit_original_price: number
  unit_price: number
  unit_discount: number
  promotion_name: string | null
  line_total: number
  selected_options?: Record<string, string> | null
}

/** An order as returned by the server. Amounts are in RWF; `currency` and `exchange_rate` say how the customer chose to see them. */
export interface Order {
  order_number: string
  status: OrderStatus
  created_at: string
  updated_at: string
  currency: Currency
  exchange_rate: number
  subtotal_original: number
  discount_total: number
  subtotal: number
  delivery_fee: number
  total: number
  total_in_currency: number
  delivery_method_code: string
  delivery_method_name: string
  payment_method: PaymentMethod
  payment_status: PaymentStatus | null
  /** When the store confirmed the payment (absent until then). */
  paid_at?: string | null
  /** Present for the customer's own orders; null in the reduced guest-tracking view. */
  customer: { full_name: string; phone: string; email: string | null } | null
  address: Partial<Address> & { country: string }
  items: OrderItem[]
  duplicate?: boolean
}

export interface OrderSummary {
  order_number: string
  status: OrderStatus
  created_at: string
  currency: Currency
  exchange_rate: number
  total: number
  item_count: number
}

export interface OrderRequest {
  idempotency_key: string
  items: { product_id: string; quantity: number; options?: Record<string, string> }[]
  currency: Currency
  locale: Locale
  customer: { full_name: string; phone: string; email: string }
  address: Address
  delivery_method_id: string
  payment_method: PaymentMethod
}
