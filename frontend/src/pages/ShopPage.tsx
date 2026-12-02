import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { SearchX, SlidersHorizontal, X } from 'lucide-react'
import { getCatalogue } from '../lib/catalogue'
import type { Category, Product } from '../types'
import { ProductGrid } from '../components/ProductCard'
import { Notice } from '../components/ui'
import { useStore } from '../context/StoreContext'
import { useT } from '../i18n/useT'
import { categoryLabel, hasValidPromotion } from '../utils/catalogue'
import { discountPercent, salePrice } from '../utils/pricing'

type Sort = 'newest' | 'low' | 'high' | 'discount'

export function ShopPage() {
  const t = useT()
  const { locale } = useStore()
  const [searchParams, setSearchParams] = useSearchParams()
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)

  // Filters live in the address bar so results can be shared and the back button works.
  const query = searchParams.get('q') || ''
  const selectedCategory = searchParams.get('category') || ''
  const dealsOnly = searchParams.get('deals') === 'true'
  const inStockOnly = searchParams.get('stock') === 'true'
  const sort = (['newest', 'low', 'high', 'discount'].includes(searchParams.get('sort') ?? '') ? searchParams.get('sort') : 'newest') as Sort
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value); else next.delete(key)
    setSearchParams(next, { replace: true })
  }

  useEffect(() => {
    getCatalogue().then((data) => { setProducts(data.products); setCategories(data.categories) }).catch(() => setError(true)).finally(() => setLoading(false))
  }, [])
  useEffect(() => {
    document.body.style.overflow = sheetOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [sheetOpen])

  // Everything except the category filter, so each category can show how many products it would give.
  const matching = useMemo(() => {
    let list = products.filter((product) => product.is_active)
    if (query) {
      const term = query.toLowerCase()
      list = list.filter((product) => `${product.name} ${product.description} ${product.category?.name || ''}`.toLowerCase().includes(term))
    }
    if (dealsOnly) list = list.filter(hasValidPromotion)
    if (inStockOnly) list = list.filter((product) => product.stock_quantity > 0)
    return list
  }, [products, query, dealsOnly, inStockOnly])

  const filtered = useMemo(() => {
    const list = selectedCategory ? matching.filter((product) => product.category?.slug === selectedCategory || product.category_id === selectedCategory) : [...matching]
    if (sort === 'low') list.sort((a, b) => salePrice(a) - salePrice(b))
    if (sort === 'high') list.sort((a, b) => salePrice(b) - salePrice(a))
    if (sort === 'discount') list.sort((a, b) => discountPercent(b) - discountPercent(a))
    return list
  }, [matching, selectedCategory, sort])

  const countIn = (category: Category) => matching.filter((product) => product.category?.slug === category.slug || product.category_id === category.id).length
  const activeFilters = Number(Boolean(selectedCategory)) + Number(dealsOnly) + Number(inStockOnly)
  const title = dealsOnly ? t('deals') : selectedCategory ? categoryLabel(locale, categories.find((category) => category.slug === selectedCategory) ?? { slug: selectedCategory, name: t('shop') }) : t('shop')

  const filterPanel = <div className="space-y-7">
    <div>
      <h3 className="mb-3 text-[11px] font-extrabold uppercase tracking-[.16em] text-ink">{t('categories')}</h3>
      <div className="flex flex-col gap-1">
        {[{ slug: '', label: t('all'), count: matching.length }, ...categories.map((category) => ({ slug: category.slug, label: categoryLabel(locale, category), count: countIn(category) }))].map((item) =>
          <button key={item.slug || 'all'} type="button" onClick={() => setParam('category', item.slug)} aria-pressed={selectedCategory === item.slug}
            className={`flex min-h-[40px] items-center justify-between rounded-lg px-3 text-left text-sm transition ${selectedCategory === item.slug ? 'bg-brand-50 font-bold text-brand-700' : 'text-slate-600 hover:bg-canvas hover:text-ink'}`}>
            {item.label}<span className="text-xs font-semibold text-slate-400">{item.count}</span>
          </button>)}
      </div>
    </div>
    <div>
      <h3 className="mb-3 text-[11px] font-extrabold uppercase tracking-[.16em] text-ink">{t('specialOffers')}</h3>
      <label className="flex min-h-[40px] cursor-pointer items-center gap-3 px-3 text-sm text-slate-600"><input type="checkbox" checked={dealsOnly} onChange={(e) => setParam('deals', e.target.checked ? 'true' : '')} className="h-[18px] w-[18px] accent-brand-600"/> {t('onSale')}</label>
    </div>
    <div>
      <h3 className="mb-3 text-[11px] font-extrabold uppercase tracking-[.16em] text-ink">{t('availabilityLabel')}</h3>
      <label className="flex min-h-[40px] cursor-pointer items-center gap-3 px-3 text-sm text-slate-600"><input type="checkbox" checked={inStockOnly} onChange={(e) => setParam('stock', e.target.checked ? 'true' : '')} className="h-[18px] w-[18px] accent-brand-600"/> {t('inStockOnly')}</label>
    </div>
  </div>

  const sortSelect = <label className="flex items-center gap-2 text-xs font-semibold text-slate-500"><span className="hidden sm:inline">{t('sort')}</span>
    <select aria-label={t('sort')} value={sort} onChange={(e) => setParam('sort', e.target.value === 'newest' ? '' : e.target.value)} className="h-10 w-[150px] rounded-full border border-slate-200 bg-white px-3.5 text-[13px] font-bold text-ink outline-none focus:border-brand-600 sm:w-auto">
      <option value="newest">{t('newest')}</option><option value="low">{t('priceLow')}</option><option value="high">{t('priceHigh')}</option><option value="discount">{t('biggestDiscount')}</option>
    </select>
  </label>

  return <section className="container-shell min-h-[55vh] py-8 sm:py-12">
    <div className="mb-6 sm:mb-8">
      <p className="eyebrow mb-2">RAREMEDIA</p>
      <h1 className="font-display text-[32px] font-extrabold leading-tight tracking-[-.055em] text-ink sm:text-5xl">{title}</h1>
      <p className="mt-2.5 text-sm text-muted">{query ? `${t('searchResults')}: “${query}”` : t('shopIntro')}</p>
    </div>

    {/* Category chips: quick navigation on every screen size */}
    <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto lg:hidden">
      <button type="button" className="chip" data-active={!selectedCategory} onClick={() => setParam('category', '')}>{t('all')}</button>
      {categories.map((category) => <button key={category.id} type="button" className="chip" data-active={selectedCategory === category.slug} onClick={() => setParam('category', category.slug)}>{categoryLabel(locale, category)}</button>)}
    </div>

    {/* Toolbar: stays reachable while scrolling */}
    <div className="sticky top-[132px] z-30 mb-6 flex items-center justify-between gap-3 rounded-2xl border border-line bg-white/95 px-3 py-2 shadow-card backdrop-blur-md md:top-[72px] lg:static lg:rounded-none lg:border-0 lg:border-b lg:bg-transparent lg:px-0 lg:pb-4 lg:pt-0 lg:shadow-none lg:backdrop-blur-none">
      <p className="hidden min-w-0 truncate text-[13px] font-semibold text-slate-500 min-[380px]:block" data-testid="product-count">{t('productsFound', { count: filtered.length })}</p>
      <div className="ml-auto flex min-w-0 shrink-0 items-center gap-2">
        <button type="button" onClick={() => setSheetOpen(true)} className="flex h-10 items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 text-[13px] font-bold text-ink lg:hidden">
          <SlidersHorizontal size={15}/> {t('filters')}{activeFilters > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-600 px-1 text-[10px] text-white">{activeFilters}</span>}
        </button>
        {sortSelect}
      </div>
    </div>

    <div className="grid gap-10 lg:grid-cols-[230px_1fr]">
      <aside className="hidden lg:block"><div className="sticky top-[150px]">{filterPanel}
        {(activeFilters > 0 || query) && <button type="button" onClick={() => setSearchParams({})} className="mt-6 px-3 text-[13px] font-bold text-brand-600 hover:text-brand-700">{t('clearFilters')}</button>}
      </div></aside>
      <div className="min-w-0">
        {error ? <Notice tone="warning">{t('catalogueError')}</Notice> :
          loading ? <ProductGrid products={[]} loading skeletons={8} withSidebar/> :
          filtered.length ? <ProductGrid products={filtered} withSidebar/> :
          <div className="flex flex-col items-center rounded-[22px] bg-canvas px-5 py-16 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-slate-400 shadow-card"><SearchX size={26}/></span>
            <p className="mt-5 max-w-xs font-display text-lg font-extrabold text-ink">{t('noProducts')}</p>
            <button type="button" onClick={() => setSearchParams({})} className="secondary-button mt-5">{t('clearFilters')}</button>
          </div>}
      </div>
    </div>

    {/* Filters as a bottom sheet on phones */}
    {sheetOpen && <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={t('filters')}>
      <div className="absolute inset-0 animate-fade-in bg-ink/50" onClick={() => setSheetOpen(false)}/>
      <div className="absolute inset-x-0 bottom-0 flex max-h-[85vh] animate-sheet-in flex-col rounded-t-[26px] bg-white">
        <div className="flex shrink-0 items-center justify-between border-b border-line px-5 py-4">
          <h2 className="font-display text-lg font-extrabold text-ink">{t('filters')}</h2>
          <button type="button" className="icon-button -mr-2" onClick={() => setSheetOpen(false)} aria-label={t('closeMenu')}><X size={21}/></button>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-5">{filterPanel}</div>
        <div className="flex shrink-0 gap-3 border-t border-line p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
          <button type="button" onClick={() => setSearchParams(query ? { q: query } : {})} className="secondary-button flex-1">{t('clearFilters')}</button>
          <button type="button" onClick={() => setSheetOpen(false)} className="primary-button flex-[1.4]">{t('showResults', { count: filtered.length })}</button>
        </div>
      </div>
    </div>}
  </section>
}
