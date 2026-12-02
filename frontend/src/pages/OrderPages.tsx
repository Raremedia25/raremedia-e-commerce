import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { ArrowRight, CheckCircle2, PackageSearch } from 'lucide-react'
import type { Order } from '../types'
import { useAuth } from '../context/AuthContext'
import { useT } from '../i18n/useT'
import type { MessageKey } from '../i18n/translations'
import { getMyOrder, trackOrder } from '../lib/checkout'
import { askForRating } from '../lib/feedback'
import { errorMessageKey } from '../lib/errors'
import { formatPrice } from '../utils/pricing'
import { OrderDetails } from '../components/OrderDetails'
import { MomoPayment } from '../components/MomoPayment'
import { Field, LoadingBlock, Notice, PageHeading } from '../components/ui'

/** Shown right after checkout. The order arrives through router state; signed-in customers can also reload it. */
export function OrderConfirmationPage() {
  const t = useT()
  const { orderNumber = '' } = useParams()
  const location = useLocation()
  const { user, loading: authLoading } = useAuth()
  const state = location.state as { order?: Order; paymentNotStarted?: boolean } | null
  const fromCheckout = state?.order?.order_number === orderNumber ? state.order : null
  const [order, setOrder] = useState<Order | null | undefined>(fromCheckout ?? undefined)

  useEffect(() => {
    if (fromCheckout || authLoading) return
    if (!user) { setOrder(null); return }
    getMyOrder(orderNumber).then(setOrder).catch(() => setOrder(null))
  }, [fromCheckout, authLoading, user, orderNumber])

  // The order has just been placed: ask how it went.
  useEffect(() => { if (fromCheckout) askForRating('order', 4000) }, [fromCheckout])

  if (order === undefined) return <section className="container-page min-h-[50vh] py-12"><LoadingBlock className="h-96"/></section>
  if (!order) {
    return <section className="container-page min-h-[50vh] max-w-2xl py-12 sm:py-16">
      <PageHeading title={t('orderNumber')} text={orderNumber}/>
      <Notice tone="info">{t('orderConfirmationGone')}</Notice>
      <Link to={`/track?order=${encodeURIComponent(orderNumber)}`} className="primary-button mt-6">{t('trackOrder')} <ArrowRight size={16}/></Link>
    </section>
  }

  return <section className="container-page py-10 sm:py-14">
    <div className="mx-auto max-w-3xl">
      <div className="mb-8 flex flex-col items-center text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><CheckCircle2 size={32}/></span>
        <h1 className="mt-5 font-display text-2xl font-extrabold tracking-[-.045em] text-ink sm:text-3xl">{t('orderPlacedTitle')}</h1>
        {order.customer && <p className="mt-3 max-w-md text-sm leading-6 text-slate-500">{t('orderPlacedText', { phone: order.customer.phone })}</p>}
      </div>
      <div className="mb-6 space-y-3">
        {state?.paymentNotStarted && <Notice tone="warning">{t('paymentNotStarted')}</Notice>}
        {order.payment_method === 'cash_on_delivery' && <Notice tone="info">{t('payOnDelivery', { amount: formatPrice(order.total, 'RWF', 1) })}</Notice>}
        {!user && <Notice tone="warning">{t('keepOrderNumber')}</Notice>}
      </div>
      <div className="mb-6"><MomoPayment order={order} contact={order.customer?.phone ?? ''} onStatusChange={(payment_status) => setOrder({ ...order, payment_status })}/></div>
      <OrderDetails order={order}/>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link to="/shop" className="primary-button">{t('continueShopping')} <ArrowRight size={16}/></Link>
        {user
          ? <Link to="/account/orders" className="secondary-button">{t('myOrders')}</Link>
          : <Link to={`/track?order=${encodeURIComponent(order.order_number)}`} className="secondary-button">{t('trackOrder')}</Link>}
      </div>
    </div>
  </section>
}

/** Guest order tracking: order number + the phone number or email used at checkout. */
export function TrackOrderPage() {
  const t = useT()
  const { available } = useAuth()
  const [params] = useSearchParams()
  const [orderNumber, setOrderNumber] = useState(params.get('order') ?? '')
  const [contact, setContact] = useState('')
  const [order, setOrder] = useState<Order | null>(null)
  const [error, setError] = useState<MessageKey | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!orderNumber.trim() || !contact.trim()) return setError('required')
    setBusy(true); setError(null)
    try {
      const found = await trackOrder(orderNumber, contact)
      if (found) { setOrder(found); askForRating('tracking', 6000) } else setError('trackNotFound')
    } catch (err) { setError(errorMessageKey(err)) }
    setBusy(false)
  }

  return <section className="container-page min-h-[55vh] py-10 sm:py-14">
    <div className="mx-auto max-w-3xl">
      <PageHeading title={t('trackTitle')} text={order ? undefined : t('trackText')}/>
      {!available ? <Notice tone="warning">{t('accountsUnavailable')}</Notice> : order ? <>
        <div className="mb-6"><MomoPayment order={order} contact={contact} onStatusChange={(payment_status) => setOrder({ ...order, payment_status })}/></div>
        <OrderDetails order={order}/>
        <button onClick={() => { setOrder(null); setContact('') }} type="button" className="secondary-button mt-8"><PackageSearch size={16}/> {t('trackAnother')}</button>
      </> : <form onSubmit={submit} noValidate className="panel max-w-lg space-y-4">
        {error && <Notice tone="error">{t(error)}</Notice>}
        <Field id="track-number" label={t('orderNumber')} placeholder="RM-000000-XXXXXXXXXX" autoCapitalize="characters" autoComplete="off" maxLength={40} value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)}/>
        <Field id="track-contact" label={t('phoneOrEmail')} autoComplete="off" maxLength={254} value={contact} onChange={(e) => setContact(e.target.value)}/>
        <button type="submit" disabled={busy} className="primary-button w-full"><PackageSearch size={16}/> {busy ? t('loading') : t('trackButton')}</button>
      </form>}
    </div>
  </section>
}
