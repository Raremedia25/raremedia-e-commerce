import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Lock, Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react'
import { cartLineKey, useStore } from '../context/StoreContext'
import { useT } from '../i18n/useT'
import { describeSelection } from '../utils/options'
import { formatPrice, salePrice } from '../utils/pricing'

/**
 * The bag, always in view on the right while the customer browses (wide screens only).
 * Smaller screens keep the bag button in the header / bottom bar and the "added" message.
 */
export function CartSidebar({ onHide }: { onHide: () => void }) {
  const t = useT()
  const { cart, cartCount, currency, usdRate, locale, changeQuantity, removeFromCart } = useStore()
  const list = useRef<HTMLDivElement>(null)
  const money = (amount: number) => formatPrice(amount, currency, usdRate)
  const total = cart.reduce((sum, line) => sum + salePrice(line.product, line.options) * line.quantity, 0)
  // Stock is shared by all options of a product.
  const inBag = (productId: string) => cart.filter((line) => line.product.id === productId).reduce((sum, line) => sum + line.quantity, 0)
  const hasUnavailable = cart.some((line) => line.product.stock_quantity < inBag(line.product.id))

  // Sit exactly under the sticky header, whatever its height.
  useEffect(() => {
    const header = document.querySelector('header.sticky')
    if (!header) return
    // The panel fills the screen from the header's lower edge down (the header sits lower until the page is scrolled).
    const measure = () => {
      const box = header.getBoundingClientRect()
      document.documentElement.style.setProperty('--header-h', `${box.height}px`)
      document.documentElement.style.setProperty('--cart-h', `${window.innerHeight - box.bottom}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(header)
    window.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('resize', measure)
    return () => { observer.disconnect(); window.removeEventListener('scroll', measure); window.removeEventListener('resize', measure) }
  }, [])

  // Show the newest line when something is added.
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' }) }, [cart.length])

  return <aside className="cart-sidebar sticky hidden shrink-0 flex-col border-l border-line bg-white xl:flex" aria-label={t('shoppingCart')} data-testid="cart-sidebar">
    <header className="flex shrink-0 items-center gap-2.5 border-b border-line px-4 py-3.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-brand-600"><ShoppingBag size={17}/></span>
      <h2 className="min-w-0 flex-1 truncate font-display text-[15px] font-extrabold text-ink">{t('cartTitle')} <span className="text-xs font-bold text-slate-400">({cartCount})</span></h2>
      <button type="button" onClick={onHide} aria-label={t('hideCart')} title={t('hideCart')} className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 transition hover:bg-canvas hover:text-ink"><X size={17}/></button>
    </header>

    <div ref={list} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
      {cart.map((line) => {
        const { product, quantity } = line
        const key = cartLineKey(line)
        const chosen = describeSelection(locale, line.options)
        return <article key={key} className="flex gap-3 rounded-2xl border border-line p-2.5" data-testid="sidebar-line">
          <Link to={`/product/${product.slug}`} className="shrink-0"><img src={product.image_url} alt="" className="h-16 w-16 rounded-xl bg-canvas object-cover"/></Link>
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-1">
              <Link to={`/product/${product.slug}`} className="line-clamp-2 min-w-0 flex-1 text-[13px] font-bold leading-[1.3] text-ink hover:text-brand-600">{product.name}</Link>
              <button type="button" onClick={() => removeFromCart(key)} aria-label={`${t('remove')}: ${product.name}`} title={t('remove')} className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-rose-50 hover:text-sale"><Trash2 size={14}/></button>
            </div>
            {chosen && <p className="mt-0.5 truncate text-[11px] font-semibold text-brand-700">{chosen}</p>}
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <div className="flex h-8 items-center rounded-full border border-slate-200">
                <button type="button" disabled={quantity <= 1} onClick={() => changeQuantity(key, quantity - 1)} className="flex h-full w-8 items-center justify-center text-slate-600 hover:text-brand-600 disabled:opacity-30" aria-label={t('decrease')}><Minus size={12}/></button>
                <span className="min-w-[18px] text-center text-xs font-bold">{quantity}</span>
                <button type="button" disabled={inBag(product.id) >= product.stock_quantity || quantity >= 99} onClick={() => changeQuantity(key, quantity + 1)} className="flex h-full w-8 items-center justify-center text-slate-600 hover:text-brand-600 disabled:opacity-30" aria-label={t('increase')}><Plus size={12}/></button>
              </div>
              <span className="whitespace-nowrap font-display text-[13px] font-extrabold text-ink">{money(salePrice(product, line.options) * quantity)}</span>
            </div>
          </div>
        </article>
      })}
    </div>

    <footer className="shrink-0 space-y-2.5 border-t border-line bg-canvas p-4">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-extrabold text-ink">{t('total')}</span>
        <span className="font-display text-xl font-extrabold tracking-tight text-ink" data-testid="sidebar-total">{money(total)}</span>
      </div>
      {!hasUnavailable && <Link to="/checkout" className="primary-button w-full" data-testid="sidebar-checkout"><Lock size={15}/> {t('checkout')} <ArrowRight size={16}/></Link>}
      <Link to="/cart" className="secondary-button w-full">{t('viewCart')}</Link>
    </footer>
  </aside>
}
