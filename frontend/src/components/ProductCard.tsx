import { Link } from 'react-router-dom'
import { Clock, ShoppingBag, SlidersHorizontal } from 'lucide-react'
import type { Product } from '../types'
import { useStore } from '../context/StoreContext'
import { t } from '../i18n/translations'
import { productImages } from '../lib/catalogue'
import { categoryLabel, hasValidPromotion, promotionTimeLeft } from '../utils/catalogue'
import { discountPercent, formatPrice, salePrice } from '../utils/pricing'
import { hasOptions } from '../utils/options'
import { useAutoAdvance, useInView } from './ImageCarousel'

export function ProductCard({ product }: { product: Product }) {
  const { currency, usdRate, addToCart, locale } = useStore()
  const discounted = hasValidPromotion(product) && salePrice(product) < product.price
  const soldOut = product.stock_quantity < 1
  const timeLeft = discounted ? promotionTimeLeft(locale, product) : null

  // Products with several photos move through them continuously while the card is on screen.
  const images = productImages(product)
  const { ref, inView } = useInView<HTMLElement>()
  const { index: shown } = useAutoAdvance(images.length, 3200, inView)

  return <article ref={ref} className="product-card group" data-image-index={shown}>
    <Link to={`/product/${product.slug}`} className="relative block overflow-hidden rounded-[12px] bg-canvas" tabIndex={-1} aria-hidden="true">
      <div className="relative aspect-square">
        {images.map((src, position) => <img key={src} src={src} alt="" loading="lazy"
          className={`absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-700 ease-out group-hover:scale-[1.04] ${position === shown ? 'opacity-100' : 'opacity-0'}`}/>)}
      </div>
      {discounted && <span className="absolute left-2.5 top-2.5 rounded-full bg-sale px-2.5 py-1 text-[11px] font-extrabold tracking-wide text-white shadow-sm">−{discountPercent(product)}%</span>}
      {images.length > 1 && <span className="absolute bottom-2.5 left-1/2 flex -translate-x-1/2 gap-1">
        {images.map((src, position) => <span key={src} className={`h-1 rounded-full transition-all ${position === shown ? 'w-4 bg-white' : 'w-1 bg-white/60'}`}/>)}
      </span>}
      {soldOut && <span className="absolute inset-0 flex items-center justify-center bg-white/70 text-xs font-extrabold uppercase tracking-wider text-ink backdrop-blur-[1px]">{t(locale, 'outStock')}</span>}
    </Link>

    <div className="flex flex-1 flex-col px-1 pb-1 pt-3">
      <p className="text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{categoryLabel(locale, product.category)}</p>
      <Link to={`/product/${product.slug}`} className="mt-1 line-clamp-2 min-h-[40px] font-display text-[14px] font-bold leading-5 text-ink transition hover:text-brand-600 sm:text-[15px]">{product.name}</Link>

      <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className={`font-display text-[17px] font-extrabold tracking-tight ${discounted ? 'text-sale' : 'text-ink'}`}>{formatPrice(salePrice(product), currency, usdRate)}</span>
        {discounted && <span className="text-xs font-medium text-slate-400 line-through">{formatPrice(product.price, currency, usdRate)}</span>}
      </div>
      <div className="mt-1.5 flex min-h-[22px] flex-wrap items-center gap-1.5">
        {discounted && <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-bold text-success">{t(locale, 'save')} {formatPrice(product.price - salePrice(product), currency, usdRate)}</span>}
        {timeLeft && <span className="hidden items-center gap-1 text-[11px] font-semibold text-accent-600 sm:inline-flex"><Clock size={11}/>{timeLeft}</span>}
        {!discounted && !soldOut && product.stock_quantity <= 5 && <span className="text-[11px] font-semibold text-accent-600">{t(locale, 'onlyLeft', { count: product.stock_quantity })}</span>}
      </div>

      {hasOptions(product) && !soldOut
        ? <Link to={`/product/${product.slug}`} className="mt-3 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full border border-ink text-[13px] font-bold text-ink transition hover:bg-ink hover:text-white active:scale-[.97]">
          <SlidersHorizontal size={15}/> {t(locale, 'chooseOptions')}
        </Link>
        : <button type="button" disabled={soldOut} onClick={() => addToCart(product)}
          className="mt-3 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full bg-ink text-[13px] font-bold text-white transition hover:bg-brand-600 active:scale-[.97] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400">
          <ShoppingBag size={15}/> {t(locale, 'add')}
        </button>}
    </div>
  </article>
}

export function ProductCardSkeleton() {
  return <div className="flex flex-col rounded-card border border-line p-3"><div className="skeleton aspect-square rounded-[12px]"/><div className="skeleton mt-4 h-3 w-1/3 rounded"/><div className="skeleton mt-2 h-4 w-4/5 rounded"/><div className="skeleton mt-3 h-5 w-1/2 rounded"/><div className="skeleton mt-4 h-10 rounded-full"/></div>
}

/** Responsive grid used wherever products are listed. */
export function ProductGrid({ products, loading = false, skeletons = 4, withSidebar = false, singleRow = false }: {
  products: Product[]; loading?: boolean; skeletons?: number
  /** Pass up to 6 products: 4 are shown, then 5 and 6 as the screen gets wide enough for another column. */
  singleRow?: boolean
  /** The grid sits next to a filter sidebar, so it gets one column less on laptops. */
  withSidebar?: boolean
}) {
  const columns = withSidebar ? 'xl:grid-cols-4 2xl:grid-cols-5 min-[1800px]:grid-cols-6' : 'lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'
  const oneRow = singleRow ? 'max-xl:[&>*:nth-child(n+5)]:hidden xl:max-2xl:[&>*:nth-child(n+6)]:hidden' : ''
  return <div className={`grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 ${columns} ${oneRow}`}>
    {loading ? Array.from({ length: singleRow ? 6 : skeletons }, (_, i) => <ProductCardSkeleton key={i}/>) : products.map((product) => <ProductCard key={product.id} product={product}/>)}
  </div>
}
