import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, ChevronLeft, ChevronRight, Headphones, PackageSearch, Tag, Truck, UserRound, Wallet } from 'lucide-react'
import { getBestSellerIds, getCatalogue } from '../lib/catalogue'
import type { Category, Product } from '../types'
import { ProductGrid } from '../components/ProductCard'
import { SectionHeading, SectionLink } from '../components/SectionHeading'
import { useAutoAdvance } from '../components/ImageCarousel'
import { Notice } from '../components/ui'
import { useStore } from '../context/StoreContext'
import { useAuth } from '../context/AuthContext'
import { useT } from '../i18n/useT'
import { categoryLabel, hasValidPromotion } from '../utils/catalogue'
import { categoryIcon, categoryImage } from '../data/categories'
import { discountPercent, formatPrice, salePrice } from '../utils/pricing'

/** How many products the top banner advertises, one after another. */
const MAX_PRODUCT_SLIDES = 15

const photo = (id: string, width: number) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${width}&q=85`

interface Slide {
  /** Unique per slide. */
  id: string
  /** Texts are already in the customer's language. */
  eyebrow: string; title: string; text: string; cta: string; to: string
  image: string; imageAlt: string
  /** Colours of the slide: surface, text, eyebrow pill and button style. */
  surface: string; heading: string; body: string; pill: string; button: string
  /** A real product from the catalogue shown as a small card on the slide. */
  spotlight?: Product
  /** Product advertisement: the slide is about this product (its photo, name and price). */
  product?: Product
}

/** The large banner at the top of the home page. It moves to the next slide by itself. */
function Hero({ slides }: { slides: Slide[] }) {
  const t = useT()
  const { currency, usdRate } = useStore()
  const { index, go, setPaused } = useAutoAdvance(slides.length, 5000)
  // Only the current slide and its neighbours load their photo, so many slides stay light.
  const near = (position: number) => [0, 1, slides.length - 1].includes((position - index + slides.length) % slides.length)
  const money = (amount: number) => formatPrice(amount, currency, usdRate)

  return <section className="container-shell pt-4 sm:pt-6" aria-roledescription="carousel">
    <div className="relative overflow-hidden rounded-[28px]" data-testid="hero" data-index={index}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={(event) => { if ((event.target as HTMLElement).matches(':focus-visible')) setPaused(true) }} onBlur={() => setPaused(false)}>
      <div className="grid">
        {slides.map((slide, position) => {
          const active = position === index
          const product = slide.spotlight
          const advert = slide.product
          return <div key={slide.id} data-slide={advert ? 'product' : 'banner'} aria-hidden={!active} className={`col-start-1 row-start-1 grid items-center gap-6 px-6 py-9 transition-opacity duration-700 ease-out sm:px-10 sm:py-12 lg:min-h-[500px] lg:grid-cols-[1.05fr_.95fr] lg:gap-10 lg:px-14 2xl:min-h-[560px] 2xl:px-24 ${slide.surface} ${active ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
            <div className="relative z-10 max-w-xl">
              <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[10px] font-extrabold tracking-[.18em] ${slide.pill}`}><span className="h-1.5 w-1.5 rounded-full bg-accent-500"/>{slide.eyebrow}</span>
              {advert
                ? <h2 className={`mt-5 line-clamp-2 font-display text-[clamp(1.8rem,4.2vw,3.4rem)] font-extrabold leading-[1.08] tracking-[-.05em] ${slide.heading}`}>{slide.title}</h2>
                : <h1 className={`mt-5 whitespace-pre-line font-display text-[clamp(2.1rem,5.4vw,4.4rem)] font-extrabold leading-[1.03] tracking-[-.06em] ${slide.heading}`}>{slide.title}</h1>}
              <p className={`mt-4 max-w-md text-[15px] leading-7 sm:text-lg ${advert ? 'line-clamp-2' : ''} ${slide.body}`}>{slide.text}</p>
              {advert && <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <b className={`font-display text-[28px] font-extrabold tracking-tight sm:text-[34px] ${hasValidPromotion(advert) ? 'text-sale' : slide.heading}`}>{money(salePrice(advert))}</b>
                {hasValidPromotion(advert) && <><span className={`text-base line-through ${slide.body}`}>{money(advert.price)}</span><span className="rounded-md bg-sale px-2 py-1 text-xs font-extrabold text-white">−{discountPercent(advert)}%</span></>}
              </p>}
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link to={slide.to} tabIndex={active ? 0 : -1} className={slide.button}>{slide.cta} <ArrowRight size={17}/></Link>
              </div>
              <div className={`mt-7 hidden flex-wrap gap-x-6 gap-y-2 text-xs font-semibold sm:flex ${slide.body}`}>
                <span className="flex items-center gap-2"><CheckCircle2 size={15} className="text-success"/> {t('heroPoint1')}</span>
                <span className="flex items-center gap-2"><CheckCircle2 size={15} className="text-success"/> {t('heroPoint2')}</span>
              </div>
            </div>
            <div className="relative mx-auto w-full max-w-[520px] 2xl:max-w-[680px]">
              <div className="overflow-hidden rounded-[24px] shadow-lift">{near(position)
                ? <img src={slide.image} alt={slide.imageAlt} loading={position === 0 ? 'eager' : 'lazy'} className="aspect-[16/11] w-full bg-white object-cover lg:aspect-[5/4]"/>
                : <div className="aspect-[16/11] w-full bg-white lg:aspect-[5/4]"/>}</div>
              {product && <Link to={`/product/${product.slug}`} tabIndex={active ? 0 : -1} className="absolute -bottom-4 left-3 flex max-w-[240px] items-center gap-3 rounded-2xl bg-white p-2.5 pr-4 shadow-lift transition hover:-translate-y-0.5 sm:-left-5">
                <img src={product.image_url} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover"/>
                <span className="min-w-0">
                  <span className="block truncate font-display text-[13px] font-bold text-ink">{product.name}</span>
                  <span className="mt-0.5 flex items-baseline gap-1.5"><b className={`text-sm ${hasValidPromotion(product) ? 'text-sale' : 'text-ink'}`}>{formatPrice(salePrice(product), currency, usdRate)}</b>
                    {hasValidPromotion(product) && <span className="rounded bg-sale px-1 text-[10px] font-extrabold text-white">−{discountPercent(product)}%</span>}</span>
                </span>
              </Link>}
            </div>
          </div>
        })}
      </div>
      {slides.length > 1 && <div className="absolute bottom-4 right-5 z-20 flex items-center gap-2 sm:bottom-6 sm:right-8">
        <button type="button" onClick={() => go(index - 1)} aria-label={t('previous')} className="hidden h-9 w-9 items-center justify-center rounded-full bg-white/90 text-ink shadow-card transition hover:bg-white sm:flex"><ChevronLeft size={18}/></button>
        <div className="flex gap-1.5 rounded-full bg-white/80 px-2.5 py-2 backdrop-blur">
          {slides.map((slide, position) => <button key={slide.id} type="button" onClick={() => go(position)} aria-label={t('goToSlide', { n: position + 1 })} aria-current={position === index}
            className={`h-1.5 rounded-full transition-all duration-300 ${position === index ? 'w-5 bg-ink' : 'w-1.5 bg-ink/30 hover:bg-ink/60'}`}/>)}
        </div>
        <button type="button" onClick={() => go(index + 1)} aria-label={t('next')} className="hidden h-9 w-9 items-center justify-center rounded-full bg-white/90 text-ink shadow-card transition hover:bg-white sm:flex"><ChevronRight size={18}/></button>
      </div>}
    </div>
  </section>
}

export function HomePage() {
  const t = useT()
  const { locale } = useStore()
  const { user } = useAuth()
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [bestSellerIds, setBestSellerIds] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  useEffect(() => {
    getCatalogue().then((data) => { setProducts(data.products); setCategories(data.categories) }).catch(() => setError(true)).finally(() => setLoading(false))
    getBestSellerIds(6).then(setBestSellerIds)
  }, [])

  const trending = useMemo(() => products.filter((product) => product.is_featured).slice(0, 6), [products])
  const deals = useMemo(() => products.filter(hasValidPromotion).sort((a, b) => discountPercent(b) - discountPercent(a)).slice(0, 6), [products])
  // Best sellers come from real orders. With no sales yet (or no database) the section shows the newest products instead, labelled as such.
  const bestSellers = useMemo(() => bestSellerIds.map((id) => products.find((product) => product.id === id)).filter((product): product is Product => Boolean(product)), [bestSellerIds, products])
  const newest = useMemo(() => products.filter((product) => !trending.includes(product)).slice(0, 6), [products, trending])
  const showBestSellers = bestSellers.length >= 2

  const banners: Slide[] = [
    { id: 'welcome', eyebrow: t('heroEyebrow'), title: t('heroTitle'), text: t('heroText'), cta: t('shopNow'), to: '/shop', image: photo('1441986300917-64674bd600d8', 1100), imageAlt: '',
      surface: 'bg-[linear-gradient(120deg,#eef4ff_0%,#f7f8fc_55%,#fff7e8_100%)]', heading: 'text-ink', body: 'text-slate-600', pill: 'bg-white text-brand-700 shadow-sm', button: 'primary-button', spotlight: trending[0] },
    { id: 'offers', eyebrow: t('hero2Eyebrow'), title: t('hero2Title'), text: t('hero2Text'), cta: t('hero2Cta'), to: '/shop?deals=true', image: photo('1607082348824-0a96f2a4b9da', 1100), imageAlt: '',
      surface: 'bg-ink', heading: 'text-white', body: 'text-slate-300', pill: 'bg-white/10 text-accent-400', button: 'accent-button', spotlight: deals[0] },
    { id: 'new', eyebrow: t('hero3Eyebrow'), title: t('hero3Title'), text: t('hero3Text'), cta: t('hero3Cta'), to: '/shop', image: photo('1472851294608-062f824d29cc', 1100), imageAlt: '',
      surface: 'bg-[linear-gradient(120deg,#fff7e8_0%,#fef3c7_100%)]', heading: 'text-ink', body: 'text-slate-700', pill: 'bg-white text-accent-600 shadow-sm', button: 'dark-button', spotlight: newest[0] ?? products[0] },
  ]
  // Product advertisements: the best offers first, then one product from every category.
  const advertised = useMemo(() => {
    const chosen: Product[] = deals.slice(0, 3)
    for (const category of categories) {
      const inCategory = products.filter((product) => product.category_id === category.id && product.stock_quantity > 0 && product.image_url && !chosen.includes(product))
      const pick = inCategory.find((product) => product.is_featured) ?? inCategory[0]
      if (pick && !chosen.some((product) => product.category_id === pick.category_id)) chosen.push(pick)
    }
    return chosen.slice(0, MAX_PRODUCT_SLIDES)
  }, [products, categories, deals])
  const looks = [
    { surface: 'bg-[linear-gradient(120deg,#eef4ff_0%,#f7f8fc_55%,#fff7e8_100%)]', heading: 'text-ink', body: 'text-slate-600', pill: 'bg-white text-brand-700 shadow-sm', button: 'primary-button' },
    { surface: 'bg-ink', heading: 'text-white', body: 'text-slate-300', pill: 'bg-white/10 text-accent-400', button: 'accent-button' },
    { surface: 'bg-[linear-gradient(120deg,#fff7e8_0%,#fef3c7_100%)]', heading: 'text-ink', body: 'text-slate-700', pill: 'bg-white text-accent-600 shadow-sm', button: 'dark-button' },
  ]
  const productSlides: Slide[] = advertised.map((product, position) => ({
    id: product.id, product, to: `/product/${product.slug}`, cta: t('shopNow'), image: product.image_url, imageAlt: product.name,
    eyebrow: (hasValidPromotion(product) && product.promotion ? product.promotion.name : categoryLabel(locale, product.category)).toUpperCase(),
    title: product.name, text: product.description ?? '', ...looks[(position + 1) % looks.length],
  }))
  // The offers banner only appears while there is at least one running promotion.
  const [welcome, ...otherBanners] = banners.filter((slide) => slide.id !== 'offers' || deals.length > 0 || loading)
  // Welcome first, then products one after another, with the other banners in between.
  const slides: Slide[] = [welcome, ...productSlides.slice(0, 4), ...otherBanners.slice(0, 1), ...productSlides.slice(4, 8), ...otherBanners.slice(1), ...productSlides.slice(8)]

  const trust = [
    { icon: Truck, title: 'trustDeliveryTitle', text: 'trustDeliveryText' }, { icon: Wallet, title: 'trustPayTitle', text: 'trustPayText' },
    { icon: PackageSearch, title: 'trustTrackTitle', text: 'trustTrackText' }, { icon: Headphones, title: 'trustSupportTitle', text: 'trustSupportText' },
  ] as const

  return <div>
    <Hero slides={slides}/>

    {/* Trust and service */}
    <section className="container-shell pt-10 sm:pt-12">
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 rounded-[22px] border border-line bg-white px-5 py-5 lg:grid-cols-4 lg:px-8">
        {trust.map(({ icon: Icon, title, text }) => <div key={title} className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600"><Icon size={20}/></span>
          <span className="min-w-0"><b className="block text-[13px] leading-5 text-ink">{t(title)}</b><small className="block text-xs leading-4 text-muted">{t(text)}</small></span>
        </div>)}
      </div>
    </section>

    {error && <section className="container-shell pt-10"><Notice tone="warning">{t('catalogueError')}</Notice></section>}

    {/* Featured categories */}
    {(loading || categories.length > 0) && <section className="container-shell pt-14 sm:pt-20">
      <SectionHeading eyebrow={t('categoriesEyebrow')} title={t('categories')} action={<SectionLink to="/shop">{t('viewAll')}</SectionLink>}/>
      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-4 lg:grid-cols-6 2xl:grid-cols-9" data-testid="category-tiles">
        {loading ? Array.from({ length: 12 }, (_, n) => <div key={n} className="skeleton aspect-square rounded-[18px]"/>) : categories.map((category) => {
          const Icon = categoryIcon(category.slug)
          const image = categoryImage(category)
          return <Link key={category.id} to={`/shop?category=${category.slug}`} className="group relative block aspect-square min-w-0 overflow-hidden rounded-[18px] bg-brand-50 transition duration-200 hover:-translate-y-0.5 hover:shadow-lift">
            {/* The icon sits underneath and shows if the picture cannot be loaded. */}
            <span className="absolute inset-0 flex items-center justify-center pb-6 text-brand-600"><Icon size={30}/></span>
            {image && <img src={image} alt="" loading="lazy" onError={(event) => { event.currentTarget.style.display = 'none' }} className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"/>}
            <span className="absolute inset-0 bg-gradient-to-t from-ink/85 via-ink/15 to-transparent"/>
            <span className="absolute inset-x-2 bottom-2 text-[11px] font-bold leading-[14px] text-white [overflow-wrap:anywhere] sm:inset-x-3 sm:bottom-3 sm:text-[13px] sm:leading-[17px]">{categoryLabel(locale, category)}</span>
          </Link>
        })}
      </div>
    </section>}

    {/* Trending products */}
    {(loading || trending.length > 0) && <section className="container-shell pt-14 sm:pt-20">
      <SectionHeading eyebrow={t('trendingEyebrow')} title={t('trending')} action={<SectionLink to="/shop">{t('viewAll')}</SectionLink>}/>
      <ProductGrid products={trending} loading={loading} singleRow/>
    </section>}

    {/* Special offers */}
    {deals.length > 0 && <section className="mt-14 bg-canvas py-12 sm:mt-20 sm:py-16">
      <div className="container-shell">
        <SectionHeading eyebrow={t('offersEyebrow')} title={t('offersTitle')} action={<SectionLink to="/shop?deals=true">{t('viewAll')}</SectionLink>}/>
        <ProductGrid products={deals} singleRow/>
      </div>
    </section>}

    {/* Promotional campaigns */}
    <section className="container-shell grid gap-4 pt-14 sm:gap-5 sm:pt-20 lg:grid-cols-2">
      <Link to="/shop?deals=true" className="group relative overflow-hidden rounded-[24px] bg-accent-500 p-7 text-ink sm:p-9">
        <Tag size={120} className="absolute -bottom-6 -right-4 rotate-12 text-white/25 transition-transform duration-500 group-hover:rotate-6 group-hover:scale-110"/>
        <p className="relative text-[10px] font-extrabold uppercase tracking-[.18em]">{t('offersEyebrow')}</p>
        <h3 className="relative mt-3 max-w-xs font-display text-2xl font-extrabold leading-tight tracking-[-.04em] sm:text-[28px]">{t('campaignDealsTitle')}</h3>
        <p className="relative mt-3 max-w-sm text-sm leading-6 text-ink/80">{t('campaignDealsText')}</p>
        <span className="relative mt-6 inline-flex items-center gap-2 rounded-full bg-ink px-5 py-3 text-[13px] font-bold text-white transition group-hover:bg-[#1b2b52]">{t('campaignDealsCta')} <ArrowRight size={16}/></span>
      </Link>
      <Link to={user ? '/account' : '/register'} className="group relative overflow-hidden rounded-[24px] bg-ink p-7 text-white sm:p-9">
        <UserRound size={120} className="absolute -bottom-6 -right-4 text-white/10 transition-transform duration-500 group-hover:scale-110"/>
        <p className="relative text-[10px] font-extrabold uppercase tracking-[.18em] text-accent-400">RAREMEDIA</p>
        <h3 className="relative mt-3 max-w-xs font-display text-2xl font-extrabold leading-tight tracking-[-.04em] sm:text-[28px]">{t('campaignAccountTitle')}</h3>
        <p className="relative mt-3 max-w-sm text-sm leading-6 text-slate-300">{t('campaignAccountText')}</p>
        <span className="relative mt-6 inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-[13px] font-bold text-ink transition group-hover:bg-brand-50">{user ? t('myAccount') : t('register')} <ArrowRight size={16}/></span>
      </Link>
    </section>

    {/* Best sellers (real sales) or, before there are any, new arrivals */}
    {!loading && (showBestSellers ? bestSellers : newest).length > 0 && <section className="container-shell pt-14 sm:pt-20" data-testid={showBestSellers ? 'best-sellers' : 'new-arrivals'}>
      <SectionHeading eyebrow={t(showBestSellers ? 'bestEyebrow' : 'newEyebrow')} title={t(showBestSellers ? 'bestSellers' : 'newArrivals')} action={<SectionLink to="/shop">{t('viewAll')}</SectionLink>}/>
      <ProductGrid products={showBestSellers ? bestSellers : newest} singleRow/>
    </section>}
  </div>
}
