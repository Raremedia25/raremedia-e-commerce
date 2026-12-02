import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Banknote, BarChart3, MessageCircle, Package, Percent, Search, Settings, ShoppingBag } from 'lucide-react'
import type { OrderStatus } from '../types'
import { useAuth } from '../context/AuthContext'
import { useT } from '../i18n/useT'
import type { MessageKey } from '../i18n/translations'
import { getOrder, getOrderStats, listOrders, listPaymentProofs, ORDER_PAGE_SIZE, recordPaymentReceived, updateOrder, type AdminOrder, type AdminOrderRow, type OrderStats, type PaymentProof } from '../lib/admin'
import { countUnreadConversations } from '../lib/chat'
import { errorMessageKey } from '../lib/errors'
import { formatPrice } from '../utils/pricing'
import { OrderDetails, StatusBadge, formatOrderDate, paymentMethodLabels, statusLabels } from '../components/OrderDetails'
import { LoadingBlock, Notice, PageHeading } from '../components/ui'

const statuses: OrderStatus[] = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled']

/**
 * Wraps every /admin page. The check here only decides what to SHOW: the
 * database refuses admin reads and writes from anyone whose profile role is
 * not 'admin', whatever the browser does.
 */
export function AdminLayout() {
  const t = useT()
  const location = useLocation()
  const { available, loading, user, profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const [unreadChats, setUnreadChats] = useState(0)
  // Show waiting customer messages on the Chat tab from any admin page.
  useEffect(() => {
    if (!isAdmin) return
    const check = () => { if (!document.hidden) countUnreadConversations().then(setUnreadChats) }
    check()
    const timer = window.setInterval(check, 15000)
    return () => window.clearInterval(timer)
  }, [isAdmin, location.pathname])

  if (!available) return <section className="container-page min-h-[50vh] py-12"><PageHeading title={t('adminTitle')}/><Notice tone="warning">{t('accountsUnavailable')}</Notice></section>
  if (loading || (user && !profile)) return <section className="container-page min-h-[50vh] py-12"><LoadingBlock/></section>
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace/>
  if (profile?.role !== 'admin') {
    return <section className="container-page min-h-[50vh] py-12"><PageHeading title={t('adminTitle')}/><Notice tone="error">{t('adminOnly')}</Notice><Link to="/" className="secondary-button mt-6">{t('returnHome')}</Link></section>
  }

  const tab = ({ isActive }: { isActive: boolean }) =>
    `flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-xs font-bold transition ${isActive ? 'bg-ink text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`
  return <section className="container-page min-h-[60vh] py-10 sm:py-14">
    <PageHeading eyebrow="RAREMEDIA" title={t('adminTitle')}/>
    <nav className="no-print mb-8 flex items-center gap-2 overflow-x-auto pb-1" aria-label={t('adminTitle')}>
      <NavLink to="/admin" end className={({ isActive }) => tab({ isActive: isActive || location.pathname.startsWith('/admin/orders') })}><ShoppingBag size={14}/> {t('adminOrders')}</NavLink>
      <NavLink to="/admin/chat" className={tab} data-testid="admin-chat-tab"><MessageCircle size={14}/> {t('adminChat')}{unreadChats > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-sale px-1 text-[10px] text-white">{unreadChats}</span>}</NavLink>
      <NavLink to="/admin/products" className={tab}><Package size={14}/> {t('adminProducts')}</NavLink>
      <NavLink to="/admin/promotions" className={tab}><Percent size={14}/> {t('adminPromotions')}</NavLink>
      <NavLink to="/admin/reports" className={tab} data-testid="admin-reports-tab"><BarChart3 size={14}/> {t('adminReports')}</NavLink>
      <NavLink to="/admin/settings" className={tab}><Settings size={14}/> {t('adminSettings')}</NavLink>
    </nav>
    <Outlet/>
  </section>
}

function StatTile({ label, value }: { label: string; value: string }) {
  return <div className="rounded-2xl bg-slate-50 px-5 py-4">
    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
    <p className="mt-1.5 font-display text-2xl font-extrabold tracking-tight text-ink">{value}</p>
  </div>
}

export function AdminOrdersPage() {
  const t = useT()
  const [stats, setStats] = useState<OrderStats | null>(null)
  const [orders, setOrders] = useState<AdminOrderRow[] | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [status, setStatus] = useState<OrderStatus | ''>('')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [error, setError] = useState<MessageKey | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => { getOrderStats().then(setStats).catch(() => undefined) }, [])
  useEffect(() => {
    let active = true
    setOrders(null); setError(null)
    listOrders({ status, search, offset: 0 })
      .then((rows) => { if (active) { setOrders(rows); setHasMore(rows.length === ORDER_PAGE_SIZE) } })
      .catch((err) => { if (active) { setOrders([]); setError(errorMessageKey(err)) } })
    return () => { active = false }
  }, [status, search])

  const loadMore = async () => {
    if (!orders) return
    setLoadingMore(true)
    try {
      const rows = await listOrders({ status, search, offset: orders.length })
      setOrders([...orders, ...rows]); setHasMore(rows.length === ORDER_PAGE_SIZE)
    } catch (err) { setError(errorMessageKey(err)) }
    setLoadingMore(false)
  }

  return <div className="space-y-6">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="admin-stats">
      <StatTile label={t('ordersToday')} value={stats ? String(stats.today) : '–'}/>
      <StatTile label={t('awaitingAction')} value={stats ? String(stats.awaitingAction) : '–'}/>
      <StatTile label={t('statusDelivered')} value={stats ? String(stats.byStatus.delivered) : '–'}/>
      <StatTile label={t('salesTotal')} value={stats ? formatPrice(stats.sales, 'RWF', 1) : '–'}/>
    </div>

    <div className="flex flex-col gap-3 sm:flex-row">
      <form className="relative flex-1" onSubmit={(event: FormEvent) => { event.preventDefault(); setSearch(searchInput) }}>
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={17}/>
        <input className="field-input !pl-11" type="search" aria-label={t('searchOrders')} placeholder={t('searchOrders')} value={searchInput}
          onChange={(e) => { setSearchInput(e.target.value); if (!e.target.value) setSearch('') }}/>
      </form>
      <select className="field-input sm:w-52" aria-label={t('orderStatus')} value={status} onChange={(e) => setStatus(e.target.value as OrderStatus | '')}>
        <option value="">{t('allStatuses')}</option>
        {statuses.map((value) => <option key={value} value={value}>{t(statusLabels[value])}{stats ? ` (${stats.byStatus[value]})` : ''}</option>)}
      </select>
    </div>

    {error && <Notice tone="error">{t(error)}</Notice>}
    {!orders ? <LoadingBlock/> : orders.length === 0 ? !error && <div className="rounded-2xl bg-slate-50 px-5 py-14 text-center text-sm text-slate-500">{t('noOrdersFound')}</div> :
      <div className="space-y-3" data-testid="admin-orders">
        {orders.map((order) => <Link key={order.id} to={`/admin/orders/${order.order_number}`} className="panel flex flex-wrap items-center justify-between gap-x-6 gap-y-3 !py-4 transition hover:border-brand-500">
          <div className="min-w-0">
            <p className="break-all font-display text-sm font-extrabold text-ink">{order.order_number}</p>
            <p className="mt-1 text-xs text-slate-500">{formatOrderDate(order.created_at)}</p>
          </div>
          <div className="min-w-0 flex-1 text-xs leading-5 text-slate-600 sm:min-w-[180px]">
            <p className="font-bold text-ink">{order.customer_full_name}</p>
            <p>{order.customer_phone} · {order.destination}</p>
          </div>
          <div className="flex items-center gap-4">
            <StatusBadge status={order.status}/>
            <span className="text-right text-sm font-extrabold text-ink">{formatPrice(order.total, 'RWF', 1)}<span className="block text-[10px] font-semibold text-slate-400">{t(paymentMethodLabels[order.payment_method])}</span></span>
            <ArrowRight size={16} className="text-slate-400"/>
          </div>
        </Link>)}
        {hasMore && <button onClick={loadMore} disabled={loadingMore} className="secondary-button w-full">{loadingMore ? t('loading') : t('loadMore')}</button>}
      </div>}
  </div>
}

export function AdminOrderPage() {
  const t = useT()
  const { orderNumber = '' } = useParams()
  const [data, setData] = useState<AdminOrder | null | undefined>(undefined)
  const [status, setStatus] = useState<OrderStatus>('pending')
  const [notes, setNotes] = useState('')
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; key: MessageKey } | null>(null)
  const [busy, setBusy] = useState(false)
  const [proofs, setProofs] = useState<PaymentProof[]>([])

  const load = useCallback(async () => {
    try {
      const found = await getOrder(orderNumber)
      setData(found)
      if (found) { setStatus(found.order.status); setNotes(found.admin_notes); listPaymentProofs(found.id).then(setProofs).catch(() => setProofs([])) }
    } catch (err) { setData(null); setMessage({ tone: 'error', key: errorMessageKey(err) }) }
  }, [orderNumber])
  useEffect(() => { setData(undefined); load() }, [load])

  /** Run one change, reload the order from the database and report the outcome. */
  const run = async (change: () => Promise<void>) => {
    setBusy(true); setMessage(null)
    try { await change(); await load(); setMessage({ tone: 'success', key: 'orderUpdated' }) }
    catch (err) { await load(); setMessage({ tone: 'error', key: errorMessageKey(err) }) }
    setBusy(false)
  }

  if (data === undefined) return <LoadingBlock className="h-96"/>
  const back = <Link to="/admin" className="mb-6 inline-flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-brand-600"><ArrowLeft size={15}/> {t('backToAdminOrders')}</Link>
  if (!data) return <div>{back}<Notice tone="error">{t(message?.key ?? 'orderNotFound')}</Notice></div>

  const { order, payment } = data
  const cancelled = order.status === 'cancelled'
  const submitStatus = (event: FormEvent) => {
    event.preventDefault()
    if (status === order.status) return
    if (status === 'cancelled' && !window.confirm(t('cancelOrderConfirm'))) return
    run(() => updateOrder(data.id, { status }))
  }
  const canRecordPayment = payment && !cancelled && (payment.status === 'pending' || payment.status === 'processing')

  return <div>
    {back}
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px]">
      <OrderDetails order={order}/>
      <aside className="space-y-5 lg:sticky lg:top-28">
        {message && <Notice tone={message.tone}>{t(message.key)}</Notice>}

        <form onSubmit={submitStatus} className="panel space-y-4">
          <h2 className="font-display text-base font-extrabold text-ink">{t('changeStatus')}</h2>
          <select className="field-input" aria-label={t('orderStatus')} value={status} disabled={cancelled || busy} onChange={(e) => setStatus(e.target.value as OrderStatus)}>
            {statuses.map((value) => <option key={value} value={value}>{t(statusLabels[value])}</option>)}
          </select>
          {cancelled
            ? <p className="text-xs leading-5 text-slate-500">{t('errCannotReopen')}</p>
            : <button type="submit" disabled={busy || status === order.status} className="primary-button w-full">{t('updateStatus')}</button>}
        </form>

        {(order.payment_method === 'mtn_momo' || proofs.length > 0) && <div className="panel space-y-3" data-testid="payment-proofs">
          <h2 className="font-display text-base font-extrabold text-ink">{t('paymentProofs')}</h2>
          {proofs.length === 0 ? <p className="text-sm text-slate-500">{t('noProofs')}</p> : proofs.map((proof) => <div key={proof.id} className="space-y-2">
            {proof.url && <a href={proof.url} target="_blank" rel="noopener noreferrer" title={t('openImage')}><img src={proof.url} alt={t('paymentProofs')} className="max-h-72 w-full rounded-xl border border-line bg-canvas object-contain"/></a>}
            <p className="text-xs text-slate-500">{formatOrderDate(proof.created_at)}{proof.note ? <> · {t('transactionId')}: <b className="text-ink">{proof.note}</b></> : null}</p>
          </div>)}
        </div>}

        {canRecordPayment && <div className="panel space-y-3">
          <h2 className="font-display text-base font-extrabold text-ink">{t('payment')}</h2>
          <p className="text-sm text-slate-600">{t(paymentMethodLabels[order.payment_method])} · <b className="text-ink">{formatPrice(payment.amount, 'RWF', 1)}</b></p>
          <button type="button" disabled={busy} className="secondary-button w-full"
            onClick={() => { if (window.confirm(t('recordPaymentConfirm', { amount: formatPrice(payment.amount, 'RWF', 1) }))) run(() => recordPaymentReceived(payment.id)) }}>
            <Banknote size={16}/> {t('recordPayment')}
          </button>
        </div>}

        <form onSubmit={(event) => { event.preventDefault(); run(() => updateOrder(data.id, { admin_notes: notes.trim() })) }} className="panel space-y-3">
          <label htmlFor="admin-notes" className="block font-display text-base font-extrabold text-ink">{t('adminNotes')}</label>
          <textarea id="admin-notes" className="field-input" rows={4} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)}/>
          <p className="field-hint">{t('adminNotesHint')}</p>
          <button type="submit" disabled={busy || notes.trim() === data.admin_notes} className="secondary-button w-full">{t('saveNotes')}</button>
        </form>
      </aside>
    </div>
  </div>
}
