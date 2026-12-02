import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, Banknote, CreditCard, Lock, Smartphone, Truck } from 'lucide-react'
import type { Address, CheckoutConfig, Currency, OrderRequest, PaymentMethod, Quote } from '../types'
import { useAuth } from '../context/AuthContext'
import { useStore } from '../context/StoreContext'
import { useT } from '../i18n/useT'
import type { MessageKey } from '../i18n/translations'
import { createOrder, getCheckoutConfig, isOrderableProductId, listAddresses, quoteCart, saveAddress } from '../lib/checkout'
import { errorMessageKey, toAppError } from '../lib/errors'
import { paymentProviders } from '../lib/payments'
import { isValidEmail, isValidPhone } from '../lib/validation'
import { countryName } from '../data/locations'
import { formatPrice } from '../utils/pricing'
import { describeSelection } from '../utils/options'
import { cartLineKey } from '../context/StoreContext'
import { AddressForm, addressSummary, emptyAddress, validateAddress, type AddressErrors } from '../components/AddressForm'
import { Field, LoadingBlock, Notice, PageHeading } from '../components/ui'

const paymentChoices: { method: PaymentMethod; title: MessageKey; text: MessageKey; icon: typeof Banknote }[] = [
  { method: 'cash_on_delivery', title: 'payCod', text: 'payCodText', icon: Banknote },
  { method: 'mtn_momo', title: 'payMomo', text: 'payMomoText', icon: Smartphone },
  { method: 'online_gateway', title: 'payGateway', text: 'payGatewayText', icon: CreditCard },
]

const ATTEMPT_KEY = 'rm-checkout-attempt'

function newUuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // crypto.randomUUID needs HTTPS or localhost; build a v4 UUID from random bytes elsewhere.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * One idempotency key per distinct checkout attempt. Submitting the same
 * order again (double click, retry after a dropped connection, page reload)
 * reuses the key, so the database returns the order it already created.
 */
function idempotencyKeyFor(fingerprint: string): string {
  try {
    const stored = JSON.parse(sessionStorage.getItem(ATTEMPT_KEY) || 'null')
    if (stored?.fingerprint === fingerprint && typeof stored.key === 'string') return stored.key
  } catch { /* ignore unreadable storage */ }
  const key = newUuid()
  try { sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify({ fingerprint, key })) } catch { /* private mode */ }
  return key
}

export function CheckoutPage() {
  const t = useT()
  const navigate = useNavigate()
  const { available, loading: authLoading, user, profile } = useAuth()
  const { cart, currency, setCurrency, locale, refreshCart, removeManyFromCart } = useStore()

  const [config, setConfig] = useState<CheckoutConfig | null>(null)
  const [loadError, setLoadError] = useState<MessageKey | null>(null)
  const [contact, setContact] = useState({ full_name: '', phone: '', email: '' })
  const [contactErrors, setContactErrors] = useState<Partial<Record<'full_name' | 'phone' | 'email', MessageKey>>>({})
  const [savedAddresses, setSavedAddresses] = useState<Address[]>([])
  const [addressChoice, setAddressChoice] = useState('new')   // a saved address id, or 'new'
  const [address, setAddress] = useState<Address>(emptyAddress)
  const [addressErrors, setAddressErrors] = useState<AddressErrors>({})
  const [saveNewAddress, setSaveNewAddress] = useState(true)
  const [deliveryMethodId, setDeliveryMethodId] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | ''>('')
  const [quote, setQuote] = useState<Quote | null>(null)
  const [quoting, setQuoting] = useState(false)
  const [quoteVersion, setQuoteVersion] = useState(0)
  const [submitError, setSubmitError] = useState<MessageKey | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const inFlight = useRef(false)
  const placed = useRef(false)
  const prefilled = useRef(false)

  const items = useMemo(() => cart.map((line) => ({ product_id: line.product.id, quantity: line.quantity, options: line.options ?? {} })), [cart])
  const orderedKeys = useMemo(() => cart.map(cartLineKey), [cart])
  const itemsKey = JSON.stringify(items)
  const orderable = items.every((item) => isOrderableProductId(item.product_id))

  // Delivery methods and payment switches.
  useEffect(() => {
    if (!available) return
    getCheckoutConfig().then(setConfig).catch((err) => setLoadError(errorMessageKey(err)))
  }, [available])

  // Signed-in customers: prefill contact details and load saved addresses.
  useEffect(() => {
    if (!user || !profile || prefilled.current) return
    prefilled.current = true
    setContact((current) => ({
      full_name: current.full_name || profile.full_name || '',
      phone: current.phone || profile.phone || '',
      email: user.email ?? '',
    }))
  }, [user, profile])
  const userId = user?.id ?? null
  useEffect(() => {
    if (!userId) { setSavedAddresses([]); setAddressChoice('new'); return }
    let active = true
    listAddresses().then((list) => {
      if (!active) return
      setSavedAddresses(list)
      if (list.length) setAddressChoice(list.find((item) => item.is_default)?.id ?? list[0].id ?? 'new')
    }).catch(() => { /* checkout still works with a new address */ })
    return () => { active = false }
  }, [userId])

  // The address the order will be delivered to.
  const shipping: Address = useMemo(() => {
    const saved = savedAddresses.find((item) => item.id === addressChoice)
    return saved ?? { ...address, full_name: contact.full_name, phone: contact.phone }
  }, [savedAddresses, addressChoice, address, contact.full_name, contact.phone])

  // Delivery methods valid for that destination (the database enforces the same rule).
  const deliveryMethods = useMemo(() => {
    if (!config) return []
    const inRwanda = shipping.country === 'RW'
    return config.deliveryMethods.filter((method) => {
      if (method.zone !== (inRwanda ? 'rwanda' : 'international')) return false
      if (!inRwanda || !method.province_scope) return true
      if (!shipping.province) return false
      return (method.province_scope === 'kigali') === (shipping.province === 'Kigali City')
    })
  }, [config, shipping.country, shipping.province])
  useEffect(() => {
    if (!deliveryMethods.some((method) => method.id === deliveryMethodId)) setDeliveryMethodId(deliveryMethods[0]?.id ?? '')
  }, [deliveryMethods, deliveryMethodId])
  const deliveryMethod = deliveryMethods.find((method) => method.id === deliveryMethodId)

  // Payment methods the store has switched on for this delivery method.
  const paymentOptions = useMemo(() => {
    if (!config || !deliveryMethod) return []
    return paymentChoices.filter((choice) => config.paymentMethods[choice.method]
      && (choice.method !== 'cash_on_delivery' || deliveryMethod.allows_cash_on_delivery))
  }, [config, deliveryMethod])
  useEffect(() => {
    if (!paymentOptions.some((option) => option.method === paymentMethod)) setPaymentMethod(paymentOptions[0]?.method ?? '')
  }, [paymentOptions, paymentMethod])

  // Server-calculated prices. Re-run whenever the cart or the delivery method changes.
  useEffect(() => {
    if (!available || !items.length || !orderable) { setQuote(null); return }
    let active = true
    setQuoting(true)
    quoteCart(items, deliveryMethodId || null)
      .then((result) => { if (active) { setQuote(result); setLoadError(null) } })
      .catch((err) => { if (active) setLoadError(errorMessageKey(err)) })
      .finally(() => { if (active) setQuoting(false) })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [available, itemsKey, deliveryMethodId, orderable, quoteVersion])

  if (!cart.length && !placed.current) return <Navigate to="/cart" replace/>

  const backLink = <Link to="/cart" className="mb-6 inline-flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-brand-600"><ArrowLeft size={15}/> {t('cartTitle')}</Link>
  if (!available || !orderable) {
    return <section className="container-page min-h-[50vh] py-10 sm:py-14">{backLink}<PageHeading title={t('checkoutTitle')}/><Notice tone="warning">{t('accountsUnavailable')}</Notice></section>
  }
  if (authLoading || (!config && !loadError)) {
    return <section className="container-page min-h-[50vh] py-10 sm:py-14">{backLink}<PageHeading title={t('checkoutTitle')}/><LoadingBlock className="h-96"/></section>
  }
  if (!config) {
    return <section className="container-page min-h-[50vh] py-10 sm:py-14">{backLink}<PageHeading title={t('checkoutTitle')}/>
      <Notice tone="error">{t(loadError ?? 'errGeneric')}</Notice>
      <button onClick={() => window.location.reload()} className="secondary-button mt-5">{t('tryAgain')}</button>
    </section>
  }

  const rate = quote?.exchange_rate ?? 1400
  const money = (amount: number) => formatPrice(amount, currency, rate)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (inFlight.current) return

    const foundContact: typeof contactErrors = {}
    if (contact.full_name.trim().length < 2) foundContact.full_name = 'required'
    if (!contact.phone.trim()) foundContact.phone = 'required'; else if (!isValidPhone(contact.phone)) foundContact.phone = 'invalidPhone'
    if (!user && contact.email.trim() && !isValidEmail(contact.email)) foundContact.email = 'invalidEmail'
    const foundAddress = validateAddress(shipping)
    delete foundAddress.full_name; delete foundAddress.phone   // reported in the contact section
    setContactErrors(foundContact); setAddressErrors(addressChoice === 'new' ? foundAddress : {})

    let problem: MessageKey | null = null
    if (Object.keys(foundContact).length) problem = foundContact.full_name ? 'errName' : foundContact.phone ? 'errPhone' : 'errEmail'
    else if (Object.keys(foundAddress).length) problem = 'errAddress'
    else if (!deliveryMethod) problem = 'errDeliveryMethod'
    else if (!paymentMethod) problem = 'errPaymentMethod'
    else if (quote && !quote.all_available) problem = 'errStock'
    setSubmitError(problem)
    if (problem || !deliveryMethod || !paymentMethod) {
      if (problem === 'errStock') { await refreshCart().catch(() => undefined); setQuoteVersion((v) => v + 1) }
      document.getElementById('checkout-error')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }

    const details = {
      items,
      currency: currency as Currency,
      locale,
      customer: { full_name: contact.full_name.trim(), phone: contact.phone.trim(), email: contact.email.trim() },
      address: shipping,
      delivery_method_id: deliveryMethod.id,
      payment_method: paymentMethod,
    }
    const request: OrderRequest = { idempotency_key: idempotencyKeyFor(JSON.stringify(details)), ...details }

    inFlight.current = true
    setSubmitting(true)
    try {
      const order = await createOrder(request)
      placed.current = true
      try { sessionStorage.removeItem(ATTEMPT_KEY) } catch { /* ignore */ }

      // Online methods: hand over to the provider through trusted server code. The order stays unpaid until the provider confirms.
      let paymentNotStarted = false
      if (order.payment_method !== 'cash_on_delivery') {
        try {
          const started = await paymentProviders[order.payment_method].initiate(order, { phone: request.customer.phone })
          if (started.status === 'redirect') {
            removeManyFromCart(orderedKeys)
            window.location.assign(started.url)
            return
          }
        } catch { paymentNotStarted = true }
      }

      if (user && addressChoice === 'new' && saveNewAddress) {
        saveAddress({ ...shipping, is_default: savedAddresses.length === 0 }).catch(() => { /* the order is placed; saving the address is optional */ })
      }
      removeManyFromCart(orderedKeys)
      navigate(`/order/${order.order_number}`, { replace: true, state: { order, paymentNotStarted } })
    } catch (err) {
      const code = toAppError(err).code
      setSubmitError(errorMessageKey(err))
      if (code === 'stock_unavailable' || code === 'product_unavailable' || code === 'option_required') await refreshCart().catch(() => undefined)
      setQuoteVersion((v) => v + 1)
      inFlight.current = false
      setSubmitting(false)
      document.getElementById('checkout-error')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }

  const stepTitle = (number: number, title: string) =>
    <h2 className="flex items-center gap-3 font-display text-lg font-extrabold text-ink"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-ink text-xs text-white">{number}</span>{title}</h2>

  return <section className="container-page py-10 sm:py-14">
    {backLink}
    <PageHeading title={t('checkoutTitle')}/>
    <form onSubmit={submit} noValidate className="grid items-start gap-8 lg:grid-cols-[1fr_390px]">
      <div className="space-y-6">
        <div id="checkout-error">{submitError && <Notice tone="error">{t(submitError)}</Notice>}</div>
        {!user && <Notice tone="info">{t('guestCheckoutNote')} <Link to="/login?next=/checkout" className="font-extrabold underline">{t('signInFaster')}</Link></Notice>}

        <div className="panel space-y-5">
          {stepTitle(1, t('contactDetails'))}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="checkout-name" label={t('fullName')} autoComplete="name" maxLength={120} value={contact.full_name} error={contactErrors.full_name && t(contactErrors.full_name)} onChange={(e) => setContact({ ...contact, full_name: e.target.value })}/>
            <Field id="checkout-phone" label={t('phone')} type="tel" inputMode="tel" autoComplete="tel" maxLength={20} hint={t('phoneHint')} value={contact.phone} error={contactErrors.phone && t(contactErrors.phone)} onChange={(e) => setContact({ ...contact, phone: e.target.value })}/>
            <Field id="checkout-email" label={t('email')} type="email" inputMode="email" autoComplete="email" maxLength={254} className="sm:col-span-2"
              optionalLabel={user ? undefined : t('optional')} hint={t('emailForUpdates')} disabled={Boolean(user)} readOnly={Boolean(user)}
              value={contact.email} error={contactErrors.email && t(contactErrors.email)} onChange={(e) => setContact({ ...contact, email: e.target.value })}/>
          </div>
        </div>

        <div className="panel space-y-5">
          {stepTitle(2, t('deliveryAddress'))}
          {savedAddresses.length > 0 && <div className="space-y-3" role="radiogroup" aria-label={t('useSavedAddress')}>
            {savedAddresses.map((saved) => <label key={saved.id} className="choice-card" data-selected={addressChoice === saved.id}>
              <input type="radio" name="address-choice" className="mt-1 h-4 w-4 accent-brand-600" checked={addressChoice === saved.id} onChange={() => setAddressChoice(saved.id ?? 'new')}/>
              <span className="min-w-0 text-sm leading-6 text-slate-600"><b className="block text-ink">{saved.full_name} · {saved.phone}</b>{addressSummary(saved)}, {countryName(saved.country)}</span>
            </label>)}
            <label className="choice-card" data-selected={addressChoice === 'new'}>
              <input type="radio" name="address-choice" className="mt-1 h-4 w-4 accent-brand-600" checked={addressChoice === 'new'} onChange={() => setAddressChoice('new')}/>
              <span className="text-sm font-bold text-ink">{t('useNewAddress')}</span>
            </label>
          </div>}
          {addressChoice === 'new' && <>
            <AddressForm idPrefix="checkout-address" value={address} onChange={setAddress} errors={addressErrors} showRecipient={false}/>
            {user && <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={saveNewAddress} onChange={(e) => setSaveNewAddress(e.target.checked)}/> {t('saveThisAddress')}
            </label>}
          </>}
        </div>

        <div className="panel space-y-5">
          {stepTitle(3, t('deliveryMethod'))}
          {deliveryMethods.length === 0
            ? <Notice tone="info">{shipping.country === 'RW' && !shipping.province ? t('chooseAddressFirst') : t('noDeliveryMethods')}</Notice>
            : <div className="space-y-3" role="radiogroup" aria-label={t('deliveryMethod')}>
              {deliveryMethods.map((method) => <label key={method.id} className="choice-card" data-selected={deliveryMethodId === method.id}>
                <input type="radio" name="delivery-method" className="mt-1 h-4 w-4 accent-brand-600" checked={deliveryMethodId === method.id} onChange={() => setDeliveryMethodId(method.id)}/>
                <span className="min-w-0 flex-1 text-sm leading-6 text-slate-600"><b className="flex items-center gap-2 text-ink"><Truck size={15}/>{locale === 'rw' ? method.name_rw : method.name_en}</b>{locale === 'rw' ? method.description_rw : method.description_en}</span>
                <b className="shrink-0 text-sm text-ink">{method.fee > 0 ? money(method.fee) : t('free')}</b>
              </label>)}
            </div>}
        </div>

        <div className="panel space-y-5">
          {stepTitle(4, t('paymentMethod'))}
          {paymentOptions.length === 0
            ? <Notice tone={deliveryMethod ? 'warning' : 'info'}>{deliveryMethod ? t('noPaymentMethods') : t('chooseAddressFirst')}</Notice>
            : <div className="space-y-3" role="radiogroup" aria-label={t('paymentMethod')}>
              {paymentOptions.map(({ method, title, text, icon: Icon }) => <label key={method} className="choice-card" data-selected={paymentMethod === method}>
                <input type="radio" name="payment-method" className="mt-1 h-4 w-4 accent-brand-600" checked={paymentMethod === method} onChange={() => setPaymentMethod(method)}/>
                <span className="min-w-0 text-sm leading-6 text-slate-600"><b className="flex items-center gap-2 text-ink"><Icon size={15}/>{t(title)}</b>{t(text)}</span>
              </label>)}
            </div>}
        </div>
      </div>

      <aside className="rounded-2xl bg-slate-50 p-5 sm:p-6 lg:sticky lg:top-28">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-extrabold text-ink">{t('reviewOrder')}</h2>
          <label className="flex items-center gap-2 text-[11px] font-bold text-slate-500">{t('displayCurrency')}
            <select aria-label={t('displayCurrency')} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} className="rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-ink outline-none">
              <option value="RWF">RWF</option><option value="USD">USD</option>
            </select>
          </label>
        </div>

        {!quote ? <LoadingBlock className="mt-5 h-48"/> : <>
          <ul className="mt-5 divide-y divide-slate-200" data-testid="checkout-lines">
            {quote.lines.map((line) => <li key={`${line.product_id}|${JSON.stringify(line.options)}`} className="flex gap-3 py-3.5 first:pt-0">
              {line.image_url ? <img src={line.image_url} alt="" className="h-14 w-14 shrink-0 rounded-xl bg-slate-200 object-cover"/> : <span className="h-14 w-14 shrink-0 rounded-xl bg-slate-200"/>}
              <div className="min-w-0 flex-1">
                <p className="font-display text-[13px] font-bold leading-5 text-ink">{line.name}</p>
                {describeSelection(locale, line.options) && <p className="text-xs font-semibold text-brand-700">{describeSelection(locale, line.options)}</p>}
                <p className="mt-0.5 text-xs text-slate-500">{t('qty')} {line.quantity} × <span className={line.unit_price < line.unit_original_price ? 'font-bold text-sale' : 'font-bold text-ink'}>{money(line.unit_price)}</span>
                  {line.unit_price < line.unit_original_price && <span className="ml-1.5 text-slate-400 line-through">{money(line.unit_original_price)}</span>}</p>
                {!line.is_available && <p className="mt-1 text-[11px] font-bold text-sale">{t('itemUnavailable')}</p>}
              </div>
              <p className="shrink-0 text-[13px] font-extrabold text-ink">{money(line.line_total)}</p>
            </li>)}
          </ul>
          {!quote.all_available && <div className="mt-3"><Notice tone="warning">{t('cartHasUnavailable')} <Link to="/cart" className="font-extrabold underline">{t('cartTitle')}</Link></Notice></div>}
          <dl className="mt-4 space-y-2.5 border-t border-slate-200 pt-4 text-sm">
            <div className="flex justify-between text-slate-500"><dt>{t('subtotal')}</dt><dd className="font-semibold text-ink" data-testid="checkout-subtotal">{money(quote.subtotal_original)}</dd></div>
            {quote.discount_total > 0 && <div className="flex justify-between text-emerald-600"><dt>{t('savings')}</dt><dd className="font-semibold" data-testid="checkout-savings">−{money(quote.discount_total)}</dd></div>}
            <div className="flex justify-between text-slate-500"><dt>{t('delivery')}</dt><dd className="font-semibold text-ink" data-testid="checkout-delivery">{deliveryMethod ? (quote.delivery_fee > 0 ? money(quote.delivery_fee) : t('free')) : '—'}</dd></div>
            <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-extrabold text-ink"><dt>{t('total')}</dt><dd data-testid="checkout-total">{money(quote.total)}</dd></div>
          </dl>
          {currency === 'USD' && <p className="mt-3 text-xs leading-5 text-slate-500">{t('exchangeRateNote', { rate: rate.toLocaleString('en-US'), amount: formatPrice(quote.total, 'RWF', 1) })}</p>}
        </>}

        <button type="submit" disabled={submitting} className="primary-button mt-6 w-full" data-testid="place-order">
          <Lock size={15}/> {submitting ? t('placingOrder') : t('placeOrder')}
        </button>
        <p className="mt-3 text-center text-[11px] leading-5 text-slate-400">{quoting ? t('updatingTotals') : t('priceUpdated')} {t('termsNote')}</p>
      </aside>
    </form>
  </section>
}
