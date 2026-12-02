import type { Category, Locale, Product } from '../types'
import { t } from '../i18n/translations'
import { categoryKinyarwanda } from '../data/categories'
import { isPromotionValid } from './pricing'

/** Category name in the customer's language (the store's own categories are translated; ones added later use their stored name). */
export function categoryLabel(locale: Locale, category: Pick<Category, 'slug' | 'name'> | null | undefined): string {
  if (!category) return 'RAREMEDIA'
  return (locale === 'rw' && categoryKinyarwanda(category.slug)) || category.name
}

export const hasValidPromotion = (product: Product) => Boolean(product.promotion && isPromotionValid(product.promotion))

/** "3 days left" / "Ends tomorrow" / "Ends today" for a running promotion, or null. */
export function promotionTimeLeft(locale: Locale, product: Product): string | null {
  if (!product.promotion || !isPromotionValid(product.promotion)) return null
  const days = Math.floor((new Date(product.promotion.ends_at).getTime() - Date.now()) / 86400000)
  if (days > 30) return null
  if (days < 1) return t(locale, 'endsToday')
  return days === 1 ? t(locale, 'endsTomorrow') : t(locale, 'daysLeft', { days })
}
