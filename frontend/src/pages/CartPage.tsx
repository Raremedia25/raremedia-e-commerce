import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Lock, Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react'
import { cartLineKey, useStore } from '../context/StoreContext'
import { useT } from '../i18n/useT'
import { formatPrice, listPrice, salePrice } from '../utils/pricing'
import { describeSelection } from '../utils/options'
import { Notice } from '../components/ui'

export function CartPage() {
  const t = useT()
  const { cart, cartCount, currency, usdRate, locale, changeQuantity, removeFromCart, refreshCart } = useStore()

  // Prices, promotions and stock may have changed since the product was added.
  useEffect(() => { refreshCart().catch(() => undefined) }, [refreshCart])

  const subtotalOriginal = cart.reduce((sum, line) => sum + listPrice(line.product, line.options) * line.quantity, 0)
  const subtotal = cart.reduce((sum, line) => sum + salePrice(line.product, line.options) * line.quantity, 0)
  const savings = subtotalOriginal - subtotal
  // Stock is shared by all options of a product, so compare it with the product's total in the bag.
  const inBag = (productId: string) => cart.filter((line) => line.product.id === productId).reduce((sum, line) => sum + line.quantity, 0)
  const hasUnavailable = cart.some((line) => line.product.stock_quantity < inBag(line.product.id))
  const money = (amount: number) => formatPrice(amount, currency, usdRate)

  if (!cart.length) {
    return <section className="container-page flex min-h-[55vh] flex-col items-center justify-center py-16 text-center">
      <span className="flex h-24 w-24 items-center justify-center rounded-full bg-brand-50 text-brand-600"><ShoppingBag size={38}/></span>
      <h1 className="mt-7 font-display text-2xl font-extrabold tracking-[-.04em] text-ink sm:text-3xl">{t('cartTitle')}</h1>
      <p className="mt-3 max-w-xs text-sm leading-6 text-muted">{t('emptyCart')}</p>
      <Link to="/shop" className="primary-button mt-7">{t('continueShopping')} <ArrowRight size={16}/></Link>
    </section>
  }

  return <section className="container-page min-h-[50vh] py-8 sm:py-12">
    <p className="eyebrow mb-2">RAREMEDIA</p>
    <h1 className="font-display text-[32px] font-extrabold leading-tight tracking-[-.055em] text-ink sm:text-[42px]">{t('cartTitle')} <span className="align-middle text-base font-bold tracking-normal text-slate-400">({cartCount})</span></h1>

    <div className="mt-7 grid items-start gap-8 lg:grid-cols-[1fr_380px] lg:gap-10">
      <div className="space-y-3">
        {cart.map((line) => {
          const { product, quantity } = line
          const key = cartLineKey(line)
          const chosen = describeSelection(locale, line.options)
          const original = listPrice(product, line.options)
          const price = salePrice(product, line.options)
          const discounted = price < original
          const soldOut = product.stock_quantity < 1
          return <article key={key} className="flex gap-3.5 rounded-[20px] border border-line bg-white p-3 sm:gap-5 sm:p-4" data-testid="cart-line">
            <Link to={`/product/${product.slug}`} className="shrink-0"><img src={product.image_url} alt={product.name} className="h-[92px] w-[92px] rounded-[14px] bg-canvas object-cover sm:h-32 sm:w-32"/></Link>
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-start justify-between gap-3">
                <Link to={`/product/${product.slug}`} className="line-clamp-2 font-display text-[14px] font-bold leading-5 text-ink hover:text-brand-600 sm:text-base">{product.name}</Link>
                <p className="hidden shrink-0 font-display text-base font-extrabold text-ink sm:block">{money(price * quantity)}</p>
              </div>
              {chosen && <p className="mt-1 text-xs font-semibold text-brand-700" data-testid="cart-options">{chosen}</p>}
              <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 text-sm font-bold">
                <span className={discounted ? 'text-sale' : 'text-ink'}>{money(price)}</span>
                {discounted && <span className="text-xs font-medium text-slate-400 line-through">{money(original)}</span>}
              </p>
              {discounted && <p className="mt-1 text-[11px] font-bold text-success">{t('save')} {money((original - price) * quantity)}</p>}
              {soldOut ? <p className="mt-1 text-[11px] font-bold text-sale">{t('outStock')}</p>
                : product.stock_quantity <= 5 && <p className="mt-1 text-[11px] font-semibold text-accent-600">{t('onlyLeft', { count: product.stock_quantity })}</p>}
              <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-3">
                <div className="flex h-10 items-center rounded-full border border-slate-200">
                  <button type="button" disabled={quantity <= 1} onClick={() => changeQuantity(key, quantity - 1)} className="flex h-full w-10 items-center justify-center text-slate-600 hover:text-brand-600 disabled:opacity-30" aria-label={t('decrease')}><Minus size={14}/></button>
                  <span className="min-w-[22px] text-center text-[13px] font-bold" data-testid="cart-quantity">{quantity}</span>
                  <button type="button" disabled={inBag(product.id) >= product.stock_quantity || quantity >= 99} onClick={() => changeQuantity(key, quantity + 1)} className="flex h-full w-10 items-center justify-center text-slate-600 hover:text-brand-600 disabled:opacity-30" aria-label={t('increase')}><Plus size={14}/></button>
                </div>
                <button type="button" onClick={() => removeFromCart(key)} className="flex min-h-[40px] items-center gap-1.5 rounded-full px-2 text-xs font-bold text-slate-400 transition hover:text-sale"><Trash2 size={14}/> {t('remove')}</button>
              </div>
            </div>
          </article>
        })}
        <Link to="/shop" className="inline-flex items-center gap-2 px-1 pt-2 text-[13px] font-bold text-brand-600 hover:text-brand-700">{t('continueShopping')} <ArrowRight size={15}/></Link>
      </div>

      <aside className="rounded-[22px] bg-canvas p-6 lg:sticky lg:top-[150px]">
        <h2 className="font-display text-lg font-extrabold text-ink">{t('orderSummary')}</h2>
        <dl className="mt-5 space-y-3 text-sm">
          <div className="flex justify-between text-slate-500"><dt>{t('subtotal')}</dt><dd className="font-bold text-ink">{money(subtotalOriginal)}</dd></div>
          {savings > 0 && <div className="flex justify-between text-success"><dt>{t('savings')}</dt><dd className="font-bold">−{money(savings)}</dd></div>}
          <div className="flex justify-between text-slate-500"><dt>{t('delivery')}</dt><dd className="text-xs">{t('deliveryAtCheckout')}</dd></div>
        </dl>
        <div className="my-5 flex items-baseline justify-between border-t border-slate-200 pt-5">
          <span className="text-base font-extrabold text-ink">{t('total')}</span>
          <span className="font-display text-2xl font-extrabold tracking-tight text-ink" data-testid="cart-total">{money(subtotal)}</span>
        </div>
        {hasUnavailable
          ? <Notice tone="warning">{t('cartHasUnavailable')}</Notice>
          : <Link to="/checkout" className="primary-button w-full" data-testid="go-to-checkout"><Lock size={15}/> {t('checkout')} <ArrowRight size={16}/></Link>}
      </aside>
    </div>

    {/* Phones: total and checkout stay within reach */}
    {!hasUnavailable && <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 border-t border-line bg-white/95 px-4 py-3 shadow-bar backdrop-blur-md lg:hidden">
      <div className="mx-auto flex max-w-lg items-center gap-3">
        <div className="min-w-0 flex-1"><p className="text-xs font-semibold text-slate-500">{t('total')}</p><p className="font-display text-lg font-extrabold leading-tight text-ink">{money(subtotal)}</p></div>
        <Link to="/checkout" className="primary-button shrink-0 !px-5" data-testid="sticky-checkout">{t('checkout')} <ArrowRight size={16}/></Link>
      </div>
    </div>}
    <div className="h-[76px] lg:hidden" aria-hidden="true"/>
  </section>
}
