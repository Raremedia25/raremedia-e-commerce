import type { Currency, Product, Promotion } from '../types'
import { optionDelta, type Selection } from './options'

/** A promotion counts only while it is switched on and inside its date range. */
export function isPromotionValid(promotion: Promotion, now = Date.now()): boolean {
  return promotion.is_active && new Date(promotion.starts_at).getTime() <= now && new Date(promotion.ends_at).getTime() >= now
}

/** Price before any promotion: the product price plus the differences of the chosen options. */
export function listPrice(product: Product, selection?: Selection): number {
  return Math.max(0, product.price + optionDelta(product, selection))
}

/** Price the customer pays: the list price less a currently valid promotion. */
export function salePrice(product: Product, selection?: Selection): number {
  const price = listPrice(product, selection)
  const promotion = product.promotion
  if (!promotion || !isPromotionValid(promotion)) return price
  const discount = promotion.discount_type === 'percentage'
    ? price * promotion.discount_value / 100
    : promotion.discount_value
  return Math.max(0, price - discount)
}

export function formatPrice(amount: number, currency: Currency, usdRate: number): string {
  const value = currency === 'USD' ? amount / Math.max(1, usdRate) : amount
  return new Intl.NumberFormat(currency === 'USD' ? 'en-US' : 'en-RW', {
    style: 'currency',
    currency,
    maximumFractionDigits: currency === 'USD' ? 2 : 0,
  }).format(value)
}

export function discountPercent(product: Product): number {
  if (!product.promotion || product.price <= 0) return 0
  return Math.round((1 - salePrice(product) / product.price) * 100)
}
