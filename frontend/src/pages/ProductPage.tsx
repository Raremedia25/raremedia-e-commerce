import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Check, ChevronRight, Clock, Minus, PackageSearch, Plus, ShoppingBag, Tag, Truck, Wallet, Zap } from 'lucide-react'
import { getCatalogue, productImages } from '../lib/catalogue'
import type { Product } from '../types'
import { useStore } from '../context/StoreContext'
import { useT } from '../i18n/useT'
import { ImageCarousel } from '../components/ImageCarousel'
import { ProductGrid } from '../components/ProductCard'
import { SectionHeading } from '../components/SectionHeading'
import { Notice } from '../components/ui'
import { categoryLabel, hasValidPromotion, promotionTimeLeft } from '../utils/catalogue'
import { groupLabel, missingGroups, optionGroups, type Selection } from '../utils/options'
import { discountPercent, formatPrice, listPrice, salePrice } from '../utils/pricing'

export function ProductPage() {
  const t = useT()
  const navigate = useNavigate()
  const { slug } = useParams()
  const { currency, usdRate, addToCart, locale } = useStore()
  const [products, setProducts] = useState<Product[]>([])
  const [quantity, setQuantity] = useState(1)
  const [selection, setSelection] = useState<Selection>({})
  const [askToChoose, setAskToChoose] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => { getCatalogue().then((data) => setProducts(data.products)).catch(() => undefined).finally(() => setLoading(false)) }, [])
  useEffect(() => { setQuantity(1); setSelection({}); setAskToChoose(false) }, [slug])

  const product = useMemo(() => products.find((item) => item.slug === slug) ?? null, [products, slug])
  const related = useMemo(() => {
    if (!product) return []
    const others = products.filter((item) => item.id !== product.id)
    const sameCategory = others.filter((item) => item.category_id && item.category_id === product.category_id)
    return [...sameCategory, ...others.filter((item) => !sameCategory.includes(item))].slice(0, 6)
  }, [products, product])

  if (loading) {
    return <div className="container-page grid gap-8 py-10 md:grid-cols-2 md:gap-14"><div className="skeleton aspect-square rounded-[24px]"/><div className="space-y-4 py-4"><div className="skeleton h-4 w-1/4 rounded"/><div className="skeleton h-10 w-4/5 rounded"/><div className="skeleton h-8 w-1/3 rounded"/><div className="skeleton h-28 rounded-xl"/><div className="skeleton h-12 rounded-full"/></div></div>
  }
  if (!product) {
    return <div className="container-page py-24 text-center"><h1 className="font-display text-3xl font-extrabold text-ink">{t('productNotFound')}</h1><Link to="/shop" className="primary-button mt-6">{t('backToShop')}</Link></div>
  }

  const groups = optionGroups(product)
  const missing = missingGroups(product, selection)
  const original = listPrice(product, selection)
  const current = salePrice(product, selection)
  const discounted = hasValidPromotion(product) && current < original
  const soldOut = product.stock_quantity < 1
  const maxQuantity = Math.min(product.stock_quantity, 99)
  const price = (amount: number) => formatPrice(amount, currency, usdRate)
  const timeLeft = discounted ? promotionTimeLeft(locale, product) : null
  const addButtonLabel = <><ShoppingBag size={18}/> {t('add')}</>

  /** Adds to the cart, or asks for the missing choices first. Returns true when added. */
  const add = () => {
    if (missing.length) {
      setAskToChoose(true)
      document.getElementById('product-options')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return false
    }
    addToCart(product, quantity, selection)
    return true
  }

  return <>
    <section className="container-page py-6 sm:py-10">
      <nav className="no-scrollbar mb-5 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap text-xs font-semibold text-slate-500 sm:mb-8" aria-label="Breadcrumb">
        <Link to="/" className="hover:text-brand-600">{t('home')}</Link><ChevronRight size={13} className="shrink-0 text-slate-300"/>
        <Link to="/shop" className="hover:text-brand-600">{t('shop')}</Link>
        {product.category && <><ChevronRight size={13} className="shrink-0 text-slate-300"/><Link to={`/shop?category=${product.category.slug}`} className="hover:text-brand-600">{categoryLabel(locale, product.category)}</Link></>}
        <ChevronRight size={13} className="shrink-0 text-slate-300"/><span className="truncate text-ink">{product.name}</span>
      </nav>

      <div className="grid gap-7 md:grid-cols-2 md:gap-12 lg:gap-16">
        {/* key: start from the first image again when another product opens */}
        <ImageCarousel key={product.id} images={productImages(product)} alt={product.name} thumbnails className="md:sticky md:top-[170px] md:self-start">
          {discounted && <span className="absolute left-4 top-4 rounded-full bg-sale px-3 py-1.5 text-xs font-extrabold tracking-wide text-white shadow">−{discountPercent(product)}%</span>}
        </ImageCarousel>

        <div className="min-w-0">
          <p className="eyebrow">{categoryLabel(locale, product.category)}</p>
          <h1 className="mt-2.5 font-display text-[28px] font-extrabold leading-[1.12] tracking-[-.05em] text-ink sm:text-[40px]">{product.name}</h1>

          <div className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className={`font-display text-[32px] font-extrabold tracking-tight ${discounted ? 'text-sale' : 'text-ink'}`} data-testid="product-price">{price(current)}</span>
            {discounted && <span className="text-lg text-slate-400 line-through">{price(original)}</span>}
          </div>
          {discounted && <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[13px] font-bold text-success">{t('save')} {price(original - current)} · {t('percentOff', { percent: discountPercent(product) })}</span>
            {product.promotion && <span className="inline-flex items-center gap-1.5 rounded-lg bg-accent-50 px-2.5 py-1.5 text-[13px] font-bold text-accent-600"><Tag size={13}/>{product.promotion.name}</span>}
            {timeLeft && <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500"><Clock size={13}/>{timeLeft}</span>}
          </div>}

          <p className="mt-6 max-w-xl whitespace-pre-line text-[15px] leading-7 text-slate-600" data-testid="product-description">{product.description}</p>

          {/* Size, storage, weight... one choice per group */}
          {groups.length > 0 && <div id="product-options" className="mt-7 space-y-5" data-testid="product-options">
            {groups.map((group) => <fieldset key={group.name}>
              <legend className="mb-2.5 text-[13px] font-bold text-ink">{groupLabel(locale, group.name)}{selection[group.name] && <span className="ml-2 font-semibold text-slate-500">{selection[group.name]}</span>}</legend>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={groupLabel(locale, group.name)}>
                {group.values.map((value) => {
                  const chosen = selection[group.name] === value.label
                  return <button key={value.label} type="button" role="radio" aria-checked={chosen}
                    onClick={() => { setSelection({ ...selection, [group.name]: value.label }); setAskToChoose(false) }}
                    className={`min-h-[44px] min-w-[52px] rounded-xl border px-3.5 text-sm font-bold transition ${chosen ? 'border-brand-600 bg-brand-600 text-white shadow-card' : 'border-slate-200 bg-white text-ink hover:border-ink'}`}>
                    {value.label}{value.price_delta ? <span className={`ml-1.5 text-[11px] font-semibold ${chosen ? 'text-blue-100' : 'text-slate-400'}`}>{value.price_delta > 0 ? '+' : '−'}{price(Math.abs(value.price_delta))}</span> : null}
                  </button>
                })}
              </div>
            </fieldset>)}
            {askToChoose && missing.length > 0 && <Notice tone="warning">{t('pleaseChoose', { names: missing.map((name) => groupLabel(locale, name)).join(', ') })}</Notice>}
          </div>}

          <div className="mt-6 flex items-center gap-2 text-[13px] font-bold">
            {soldOut ? <span className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-sale">{t('outStock')}</span> : <>
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-success text-white"><Check size={13} strokeWidth={3}/></span>
              <span className="text-success">{t('inStock')}</span>
              <span className={product.stock_quantity <= 5 ? 'text-accent-600' : 'font-semibold text-slate-400'}>· {product.stock_quantity <= 5 ? t('onlyLeft', { count: product.stock_quantity }) : t('availableCount', { count: product.stock_quantity })}</span>
            </>}
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <div className="flex h-[52px] items-center rounded-full border border-slate-200" role="group" aria-label={t('quantity')}>
              <button type="button" disabled={quantity <= 1} onClick={() => setQuantity((q) => q - 1)} className="flex h-full w-12 items-center justify-center text-slate-600 transition hover:text-brand-600 disabled:opacity-30" aria-label={t('decrease')}><Minus size={16}/></button>
              <span className="w-7 text-center text-[15px] font-bold" data-testid="product-quantity">{quantity}</span>
              <button type="button" disabled={quantity >= maxQuantity} onClick={() => setQuantity((q) => q + 1)} className="flex h-full w-12 items-center justify-center text-slate-600 transition hover:text-brand-600 disabled:opacity-30" aria-label={t('increase')}><Plus size={16}/></button>
            </div>
            <button type="button" disabled={soldOut} onClick={add} className="primary-button !min-h-[52px] flex-1" data-testid="add-to-cart">{addButtonLabel}</button>
            <button type="button" disabled={soldOut} onClick={() => { if (add()) navigate('/cart') }} className="dark-button !min-h-[52px] w-full sm:w-auto"><Zap size={17}/> {t('buyNow')}</button>
          </div>

          <ul className="mt-8 grid gap-3 border-t border-line pt-6 text-[13px] text-slate-600 sm:grid-cols-3">
            <li className="flex items-center gap-2.5"><Truck size={18} className="shrink-0 text-brand-600"/>{t('trustDeliveryTitle')}</li>
            <li className="flex items-center gap-2.5"><Wallet size={18} className="shrink-0 text-brand-600"/>{t('trustPayText')}</li>
            <li className="flex items-center gap-2.5"><PackageSearch size={18} className="shrink-0 text-brand-600"/>{t('trustTrackTitle')}</li>
          </ul>
        </div>
      </div>
    </section>

    {related.length > 0 && <section className="container-page pb-4 pt-10 sm:pt-16">
      <SectionHeading title={t('relatedProducts')}/>
      <ProductGrid products={related} singleRow/>
    </section>}

    {/* Phones: the price and the add button stay within reach while reading */}
    {!soldOut && <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 border-t border-line bg-white/95 px-4 py-3 shadow-bar backdrop-blur-md lg:hidden" data-testid="sticky-add">
      <div className="mx-auto flex max-w-lg items-center gap-3">
        <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-slate-500">{product.name}</p><p className={`font-display text-lg font-extrabold leading-tight ${discounted ? 'text-sale' : 'text-ink'}`}>{price(current * quantity)}</p></div>
        <button type="button" onClick={add} className="primary-button shrink-0 !px-5">{missing.length ? t('chooseOptions') : addButtonLabel}</button>
      </div>
    </div>}
    <div className="h-[76px] lg:hidden" aria-hidden="true"/>
  </>
}
