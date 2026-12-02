import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronDown, ChevronRight, Globe2, MessageCircle, Home, Menu, PackageSearch, Search, ShoppingBag, Store, Tag, UserRound, X } from 'lucide-react'
import type { Category, Currency, Locale } from '../types'
import { useStore } from '../context/StoreContext'
import { useAuth } from '../context/AuthContext'
import { useT } from '../i18n/useT'
import { getCatalogue } from '../lib/catalogue'
import { categoryLabel } from '../utils/catalogue'
import { categoryIcon, categoryImage } from '../data/categories'
import { openChatPanel } from './ChatWidget'
import { formatPrice, salePrice } from '../utils/pricing'

export function Logo({ light = false }: { light?: boolean }) {
  return <Link to="/" className="flex min-w-0 shrink items-center gap-2 min-[360px]:gap-2.5" aria-label="RAREMEDIA home">
    <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[13px] min-[360px]:h-10 min-[360px]:w-10 bg-brand-600 font-display text-lg font-extrabold text-white shadow-lg shadow-blue-600/25">
      R<span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-accent-500"/>
    </span>
    <span className={`min-w-0 font-display text-[17px] font-extrabold leading-none tracking-[-.05em] min-[360px]:text-[19px] ${light ? 'text-white' : 'text-ink'}`}>
      RAREMEDIA<span className="text-accent-500">.</span>
      <span className={`mt-1 block text-[9px] font-bold tracking-[.24em] ${light ? 'text-slate-400' : 'text-slate-400'}`}>ONLINE STORE</span>
    </span>
  </Link>
}

function SearchForm({ className = '', onDone }: { className?: string; onDone?: () => void }) {
  const t = useT()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const location = useLocation()
  const [query, setQuery] = useState('')
  // Show the active search term while browsing its results.
  useEffect(() => { setQuery(location.pathname === '/shop' ? params.get('q') ?? '' : '') }, [location.pathname, params])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const term = query.trim()
    navigate(term ? `/shop?q=${encodeURIComponent(term)}` : '/shop')
    onDone?.()
  }
  return <form onSubmit={submit} role="search" className={`relative ${className}`}>
    <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18}/>
    <input value={query} onChange={(e) => setQuery(e.target.value)} type="search" enterKeyHint="search" aria-label={t('searchButton')} placeholder={t('search')}
      className="h-12 w-full rounded-full border border-slate-200 bg-canvas pl-11 pr-[104px] text-[15px] outline-none transition placeholder:text-slate-400 focus:border-brand-600 focus:bg-white focus:ring-4 focus:ring-brand-100 [&::-webkit-search-cancel-button]:hidden"/>
    <button type="submit" className="absolute right-1.5 top-1/2 h-9 -translate-y-1/2 rounded-full bg-ink px-4 text-xs font-bold text-white transition hover:bg-brand-600">{t('searchButton')}</button>
  </form>
}

function Preferences({ dark = false }: { dark?: boolean }) {
  const t = useT()
  const { currency, setCurrency, locale, setLocale } = useStore()
  const box = dark
    ? 'flex items-center gap-1.5 rounded-full border border-white/15 px-2.5 py-1 text-[11px] font-bold text-slate-200'
    : 'flex flex-1 items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-ink'
  const select = `cursor-pointer bg-transparent outline-none ${dark ? '[&>option]:text-ink' : 'flex-1'}`
  return <>
    <label className={box}><Globe2 size={dark ? 13 : 16}/>
      <select aria-label={t('language')} value={locale} onChange={(e) => setLocale(e.target.value as Locale)} className={select}>
        <option value="en">{dark ? 'EN' : 'English'}</option><option value="rw">{dark ? 'RW' : 'Kinyarwanda'}</option>
      </select>
    </label>
    <label className={box}>
      <select aria-label={t('currency')} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} className={select}>
        <option value="RWF">RWF</option><option value="USD">USD</option>
      </select>
    </label>
  </>
}

export function Header() {
  const t = useT()
  const { locale, cart, cartCount, currency, usdRate } = useStore()
  const { user } = useAuth()
  const location = useLocation()
  const [params] = useSearchParams()
  const [categories, setCategories] = useState<Category[]>([])
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const navRef = useRef<HTMLElement>(null)
  const accountPath = user ? '/account' : '/login'
  const accountLabel = t(user ? 'myAccount' : 'signIn')
  const cartTotal = cart.reduce((sum, line) => sum + salePrice(line.product, line.options) * line.quantity, 0)
  const activeCategory = location.pathname === '/shop' ? params.get('category') ?? '' : null
  const dealsActive = location.pathname === '/shop' && params.get('deals') === 'true'

  useEffect(() => { getCatalogue().then((data) => setCategories(data.categories)).catch(() => undefined) }, [])
  useEffect(() => { setDrawerOpen(false); setPanelOpen(false) }, [location.pathname, location.search])
  useEffect(() => {
    if (!panelOpen) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setPanelOpen(false) }
    const onPointer = (event: MouseEvent) => { if (!navRef.current?.contains(event.target as Node)) setPanelOpen(false) }
    window.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onPointer)
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onPointer) }
  }, [panelOpen])
  useEffect(() => {
    document.body.style.overflow = drawerOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [drawerOpen])

  const navLink = (active: boolean) => `relative shrink-0 py-3 text-[13px] font-bold transition after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:transition ${active ? 'text-brand-600 after:bg-brand-600' : 'text-slate-600 hover:text-ink after:bg-transparent'}`

  return <>
    {/* Utility bar (desktop) */}
    <div className="hidden bg-ink text-white lg:block">
      <div className="container-shell flex h-10 items-center justify-between gap-6 text-xs">
        <p className="font-semibold tracking-wide text-slate-200"><span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-accent-500 align-middle"/>{t('announce')}</p>
        <div className="flex items-center gap-3">
          <button type="button" onClick={openChatPanel} className="flex items-center gap-1.5 font-semibold text-slate-200 transition hover:text-white" data-testid="header-chat"><MessageCircle size={14}/> {t('chatTitle')}</button>
          <Link to="/track" className="flex items-center gap-1.5 font-semibold text-slate-200 transition hover:text-white"><PackageSearch size={14}/> {t('trackOrder')}</Link>
          <Preferences dark/>
        </div>
      </div>
    </div>

    <header className="sticky top-0 z-40 border-b border-line bg-white/95 backdrop-blur-md">
      <div className="container-shell">
        <div className="flex h-16 items-center gap-1.5 min-[360px]:gap-3 lg:h-[76px] lg:gap-8">
          <button className="icon-button -ml-2 lg:hidden" aria-label={t('openMenu')} aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)}><Menu size={22}/></button>
          <Logo/>
          <SearchForm className="hidden flex-1 md:block lg:max-w-[560px] 2xl:max-w-[760px]"/>
          <div className="ml-auto flex shrink-0 items-center gap-1 lg:gap-2">
            <Link to={accountPath} aria-label={accountLabel} title={accountLabel} data-testid="account-link"
              className="flex h-11 items-center gap-2.5 rounded-full px-2.5 text-ink transition hover:bg-brand-50 hover:text-brand-600 xl:px-3.5">
              <UserRound size={21}/><b className="hidden text-[13px] xl:block">{accountLabel}</b>
            </Link>
            <Link to="/cart" aria-label={t('shoppingCart')} className="relative flex h-11 items-center gap-2.5 rounded-full px-2.5 text-ink transition hover:bg-brand-50 hover:text-brand-600 xl:bg-canvas xl:px-4">
              <ShoppingBag size={21}/>
              {cartCount > 0 && <span key={cartCount} className="absolute left-6 top-0.5 flex h-[19px] min-w-[19px] animate-pop items-center justify-center rounded-full bg-sale px-1 text-[10px] font-bold text-white ring-2 ring-white">{cartCount}</span>}
              <b className="hidden text-[13px] xl:block">{cartCount > 0 ? formatPrice(cartTotal, currency, usdRate) : t('cart')}</b>
            </Link>
          </div>
        </div>
        <SearchForm className="pb-3 md:hidden"/>

        {/* Category navigation (desktop) */}
        <nav ref={navRef} className="relative hidden items-center gap-6 lg:flex xl:gap-7" aria-label={t('allCategories')}>
          <button type="button" onClick={() => setPanelOpen((open) => !open)} aria-expanded={panelOpen} aria-controls="all-categories"
            className={`flex shrink-0 items-center gap-2 py-3 text-[13px] font-bold transition ${panelOpen ? 'text-brand-600' : 'text-ink hover:text-brand-600'}`}>
            <Menu size={16}/> {t('allCategories')} <ChevronDown size={14} className={`transition-transform ${panelOpen ? 'rotate-180' : ''}`}/>
          </button>
          <span className="h-4 w-px bg-slate-200"/>
          <NavLink to="/" end className={({ isActive }) => navLink(isActive)}>{t('home')}</NavLink>
          <Link to="/shop" className={navLink(activeCategory === '' && !dealsActive)}>{t('all')}</Link>
          {categories.slice(0, 9).map((category) => <Link key={category.id} to={`/shop?category=${category.slug}`} className={`${navLink(activeCategory === category.slug)} hidden [&:nth-of-type(-n+4)]:block xl:[&:nth-of-type(-n+7)]:block 2xl:block`}>{categoryLabel(locale, category)}</Link>)}
          <Link to="/shop?deals=true" className={`${navLink(dealsActive)} ml-auto flex items-center gap-1.5 !text-sale`}><Tag size={14}/> {t('deals')}</Link>

          {panelOpen && <div id="all-categories" className="absolute left-0 right-0 top-full z-20 animate-fade-in rounded-b-[22px] border border-t-0 border-line bg-white p-4 shadow-lift">
              <div className="grid grid-cols-3 gap-1 xl:grid-cols-4">
                {categories.map((category) => {
                  const Icon = categoryIcon(category.slug)
                  const image = categoryImage(category)
                  return <Link key={category.id} to={`/shop?category=${category.slug}`} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-semibold transition hover:bg-brand-50 hover:text-brand-700 ${activeCategory === category.slug ? 'bg-brand-50 text-brand-700' : 'text-slate-700'}`}>
                    <span className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-canvas text-brand-600"><Icon size={17}/>{image && <img src={image} alt="" loading="lazy" onError={(event) => { event.currentTarget.style.display = 'none' }} className="absolute inset-0 h-full w-full object-cover"/>}</span>{categoryLabel(locale, category)}
                  </Link>
                })}
              </div>
            </div>}
        </nav>
      </div>
    </header>

    {/* Mobile drawer */}
    {drawerOpen && <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={t('menu')}>
      <div className="absolute inset-0 animate-fade-in bg-ink/50" onClick={() => setDrawerOpen(false)}/>
      <div className="absolute inset-y-0 left-0 flex w-[86%] max-w-[340px] animate-drawer-in flex-col bg-white shadow-lift">
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-line px-4">
          <Logo/>
          <button className="icon-button" aria-label={t('closeMenu')} onClick={() => setDrawerOpen(false)}><X size={22}/></button>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 py-3">
          {[{ to: '/', label: t('home'), icon: Home }, { to: '/shop', label: t('all'), icon: Store }, { to: '/shop?deals=true', label: t('deals'), icon: Tag }].map(({ to, label, icon: Icon }) =>
            <Link key={to} to={to} className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 text-[15px] font-bold text-ink active:bg-canvas"><Icon size={19} className={to.includes('deals') ? 'text-sale' : 'text-slate-400'}/>{label}</Link>)}
          <p className="px-3 pb-1 pt-5 text-[10px] font-extrabold uppercase tracking-[.18em] text-slate-400">{t('categories')}</p>
          {categories.map((category) => {
            const Icon = categoryIcon(category.slug)
            return <Link key={category.id} to={`/shop?category=${category.slug}`} className="flex min-h-[46px] items-center gap-3 rounded-xl px-3 text-[15px] font-semibold text-slate-700 active:bg-canvas"><Icon size={18} className="shrink-0 text-brand-600"/><span className="min-w-0 flex-1">{categoryLabel(locale, category)}</span><ChevronRight size={16} className="shrink-0 text-slate-300"/></Link>
          })}
          <p className="px-3 pb-1 pt-5 text-[10px] font-extrabold uppercase tracking-[.18em] text-slate-400">{t('account')}</p>
          <Link to={accountPath} className="flex min-h-[46px] items-center gap-3 rounded-xl px-3 text-[15px] font-semibold text-slate-700 active:bg-canvas"><UserRound size={19} className="text-slate-400"/>{accountLabel}</Link>
          <Link to="/track" className="flex min-h-[46px] items-center gap-3 rounded-xl px-3 text-[15px] font-semibold text-slate-700 active:bg-canvas"><PackageSearch size={19} className="text-slate-400"/>{t('trackOrder')}</Link>
          <button type="button" onClick={() => { setDrawerOpen(false); openChatPanel() }} className="flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-semibold text-slate-700 active:bg-canvas"><MessageCircle size={19} className="text-brand-600"/>{t('chatTitle')}</button>
        </nav>
        <div className="flex shrink-0 gap-2 border-t border-line p-4"><Preferences/></div>
      </div>
    </div>}
  </>
}

/** Fixed bottom navigation on phones and small tablets. */
export function MobileTabBar() {
  const t = useT()
  const { cartCount } = useStore()
  const { user } = useAuth()
  const location = useLocation()
  const [params] = useSearchParams()
  const deals = location.pathname === '/shop' && params.get('deals') === 'true'
  const tabs = [
    { to: '/', label: t('home'), icon: Home, active: location.pathname === '/' },
    { to: '/shop', label: t('shop'), icon: Store, active: (location.pathname === '/shop' && !deals) || location.pathname.startsWith('/product') },
    { to: '/shop?deals=true', label: t('deals'), icon: Tag, active: deals },
    { to: '/cart', label: t('cart'), icon: ShoppingBag, active: location.pathname === '/cart' || location.pathname === '/checkout', badge: cartCount },
    { to: user ? '/account' : '/login', label: t('account'), icon: UserRound, active: /^\/(account|login|register|admin)/.test(location.pathname) },
  ]
  return <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-bar backdrop-blur-md lg:hidden" aria-label={t('menu')} data-testid="mobile-tab-bar">
    <div className="mx-auto grid h-16 max-w-lg grid-cols-5">
      {tabs.map(({ to, label, icon: Icon, active, badge }) => <Link key={to} to={to} aria-current={active ? 'page' : undefined}
        className={`relative flex flex-col items-center justify-center gap-1 text-[10px] font-bold transition ${active ? 'text-brand-600' : 'text-slate-500'}`}>
        <span className="relative"><Icon size={21} strokeWidth={active ? 2.4 : 2}/>
          {Boolean(badge) && <b key={badge} className="absolute -right-2.5 -top-1.5 flex h-[17px] min-w-[17px] animate-pop items-center justify-center rounded-full bg-sale px-1 text-[9px] text-white ring-2 ring-white">{badge}</b>}
        </span>
        <span className="max-w-full truncate px-1">{label}</span>
      </Link>)}
    </div>
  </nav>
}
