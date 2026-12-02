import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CartLine, Currency, Locale, Product } from '../types'
import { getCatalogue } from '../lib/catalogue'
import { fetchSavedCart, saveCart } from '../lib/checkout'
import { supabase } from '../lib/supabase'
import { t } from '../i18n/translations'
import { cleanSelection, describeSelection, lineKey, missingGroups, type Selection } from '../utils/options'
import { useAuth } from './AuthContext'
import { useToast } from './ToastContext'

interface StoreContextValue {
  currency: Currency
  setCurrency: (currency: Currency) => void
  locale: Locale
  setLocale: (locale: Locale) => void
  cart: CartLine[]
  /** `options` is the customer's choice for products that have options (size, storage...). */
  addToCart: (product: Product, quantity?: number, options?: Selection) => void
  /** Cart lines are addressed by key (see cartLineKey): one product can be in the cart with different options. */
  changeQuantity: (key: string, quantity: number) => void
  removeFromCart: (key: string) => void
  /** Remove several lines at once (used after an order is placed). */
  removeManyFromCart: (keys: string[]) => void
  /** Reload prices, promotions and stock for everything in the cart. */
  refreshCart: () => Promise<void>
  cartCount: number
  usdRate: number
}

const MAX_QUANTITY = 99
const StoreContext = createContext<StoreContextValue | null>(null)

export const cartLineKey = (line: CartLine) => lineKey(line.product.id, line.options)

const readCart = (): CartLine[] => {
  try {
    const stored = JSON.parse(localStorage.getItem('rm-cart') || '[]')
    return Array.isArray(stored) ? stored.filter((line) => line?.product?.id && Number(line.quantity) > 0) as CartLine[] : []
  } catch { return [] }
}

/** Keep a quantity between 1 and what is in stock (an out-of-stock line stays at 1 so the customer can see it). */
const clampQuantity = (quantity: number, stock: number) =>
  Math.max(1, Math.min(Math.floor(quantity) || 1, Math.max(1, stock), MAX_QUANTITY))

/**
 * Rebuild cart lines from fresh catalogue data. Lines whose product is gone, or
 * whose chosen options no longer exist, are dropped. Lines that end up with the
 * same product and options are merged.
 */
function rebuild(lines: { productId: string; options?: Selection; quantity: number }[], byId: Map<string, Product>): CartLine[] {
  const merged = new Map<string, CartLine>()
  for (const line of lines) {
    const product = byId.get(line.productId)
    if (!product || missingGroups(product, line.options).length) continue
    const options = cleanSelection(product, line.options)
    const key = lineKey(product.id, options)
    const quantity = Math.max(merged.get(key)?.quantity ?? 0, line.quantity)
    merged.set(key, { product, options, quantity: clampQuantity(quantity, product.stock_quantity) })
  }
  return [...merged.values()]
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const { showToast } = useToast()
  const userId = user?.id ?? null
  const [currency, setCurrency] = useState<Currency>(() => (localStorage.getItem('rm-currency') === 'USD' ? 'USD' : 'RWF'))
  const [locale, setLocale] = useState<Locale>(() => (localStorage.getItem('rm-locale') === 'rw' ? 'rw' : 'en'))
  const [cart, setCart] = useState<CartLine[]>(readCart)
  const [usdRate, setUsdRate] = useState<number>(() => Number(import.meta.env.VITE_RWF_PER_USD || 1400))
  // The user id whose saved cart has been merged into this browser's cart.
  const [mergedFor, setMergedFor] = useState<string | null>(null)
  const previousUserId = useRef<string | null>(null)

  useEffect(() => {
    if (!supabase) return
    supabase.from('store_settings').select('setting_value').eq('setting_key', 'rwf_per_usd').maybeSingle()
      .then(({ data }) => {
        const rate = Number(data?.setting_value)
        if (Number.isFinite(rate) && rate > 0) setUsdRate(rate)
      })
  }, [])

  useEffect(() => { localStorage.setItem('rm-cart', JSON.stringify(cart)) }, [cart])
  useEffect(() => { localStorage.setItem('rm-currency', currency) }, [currency])
  useEffect(() => { localStorage.setItem('rm-locale', locale); document.documentElement.lang = locale }, [locale])

  // The cart stores a copy of each product. Replace the copies with current
  // catalogue data so prices, promotions, options and stock are never stale.
  const refreshCart = useCallback(async () => {
    const { products } = await getCatalogue({ fresh: true })
    const byId = new Map(products.map((product) => [product.id, product]))
    setCart((current) => rebuild(current.map((line) => ({ productId: line.product.id, options: line.options, quantity: line.quantity })), byId))
  }, [])

  useEffect(() => {
    if (readCart().length) refreshCart().catch(() => { /* offline: keep the stored cart */ })
  }, [refreshCart])

  // Signed-in customers: merge the cart saved in Supabase with this browser's
  // cart once per sign-in. Signing out clears the browser copy (the saved cart
  // stays in the account).
  useEffect(() => {
    const previous = previousUserId.current
    previousUserId.current = userId
    if (!userId) {
      setMergedFor(null)
      if (previous) setCart([])
      return
    }
    let active = true
    Promise.all([fetchSavedCart(), getCatalogue()])
      .then(([saved, { products }]) => {
        if (!active) return
        const byId = new Map(products.map((product) => [product.id, product]))
        setCart((current) => rebuild([
          ...current.map((line) => ({ productId: line.product.id, options: line.options, quantity: line.quantity })),
          ...saved.map((item) => ({ productId: item.product_id, options: item.options, quantity: item.quantity })),
        ], byId))
        setMergedFor(userId)
      })
      .catch(() => { /* saved cart unavailable: keep working with the browser cart */ })
    return () => { active = false }
  }, [userId])

  // After the merge, save every change to the account (debounced).
  useEffect(() => {
    if (!userId || mergedFor !== userId) return
    const timer = window.setTimeout(() => {
      saveCart(cart.map((line) => ({ product_id: line.product.id, quantity: line.quantity, options: line.options ?? {} }))).catch(() => { /* retried on the next change */ })
    }, 600)
    return () => window.clearTimeout(timer)
  }, [cart, userId, mergedFor])

  const value = useMemo<StoreContextValue>(() => ({
    currency, setCurrency, locale, setLocale, cart, usdRate, refreshCart,
    addToCart: (product, quantity = 1, chosen) => {
      const options = cleanSelection(product, chosen)
      if (missingGroups(product, options).length) return   // callers ask the customer to choose first
      const key = lineKey(product.id, options)
      const detail = describeSelection(locale, options)
      showToast({ message: `${t(locale, 'addedToCart')}: ${product.name}${detail ? ` (${detail})` : ''}`, action: { label: t(locale, 'viewCart'), to: '/cart' } })
      setCart((current) => {
        // Stock is shared by all options of a product.
        const others = current.filter((line) => line.product.id === product.id && cartLineKey(line) !== key).reduce((sum, line) => sum + line.quantity, 0)
        const room = Math.max(1, product.stock_quantity - others)
        const existing = current.find((line) => cartLineKey(line) === key)
        return existing
          ? current.map((line) => cartLineKey(line) === key ? { product, options, quantity: clampQuantity(line.quantity + quantity, room) } : line)
          : [...current, { product, options, quantity: clampQuantity(quantity, room) }]
      })
    },
    changeQuantity: (key, quantity) => setCart((current) => current.map((line) =>
      cartLineKey(line) === key ? { ...line, quantity: clampQuantity(quantity, line.product.stock_quantity) } : line)),
    removeFromCart: (key) => setCart((current) => current.filter((line) => cartLineKey(line) !== key)),
    removeManyFromCart: (keys) => setCart((current) => current.filter((line) => !keys.includes(cartLineKey(line)))),
    cartCount: cart.reduce((sum, line) => sum + line.quantity, 0),
  }), [currency, locale, cart, usdRate, refreshCart, showToast])

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const context = useContext(StoreContext)
  if (!context) throw new Error('useStore must be used inside StoreProvider')
  return context
}
