import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, LogOut, MapPin, Package, Pencil, Plus, ShieldCheck, Trash2, UserRound } from 'lucide-react'
import type { Address, Currency, Locale, Order, OrderSummary } from '../types'
import { useAuth } from '../context/AuthContext'
import { useStore } from '../context/StoreContext'
import { useT } from '../i18n/useT'
import type { MessageKey } from '../i18n/translations'
import { deleteAddress, getMyOrder, listAddresses, listMyOrders, saveAddress } from '../lib/checkout'
import { errorMessageKey } from '../lib/errors'
import { isValidPhone } from '../lib/validation'
import { countryName } from '../data/locations'
import { formatPrice } from '../utils/pricing'
import { AddressForm, addressSummary, emptyAddress, validateAddress, type AddressErrors } from '../components/AddressForm'
import { OrderDetails, StatusBadge, formatOrderDate } from '../components/OrderDetails'
import { MomoPayment } from '../components/MomoPayment'
import { Field, LoadingBlock, Notice, PageHeading, SelectField } from '../components/ui'

/** Wraps every /account page: requires a signed-in customer and shows the section tabs. */
export function AccountLayout() {
  const t = useT()
  const navigate = useNavigate()
  const location = useLocation()
  const { available, loading, user, profile, signOut } = useAuth()

  if (!available) return <section className="container-page min-h-[50vh] py-12"><PageHeading title={t('myAccount')}/><Notice tone="warning">{t('accountsUnavailable')}</Notice></section>
  if (loading) return <section className="container-page min-h-[50vh] py-12"><LoadingBlock/></section>
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace/>

  const tab = ({ isActive }: { isActive: boolean }) =>
    `flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-xs font-bold transition ${isActive ? 'bg-ink text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`
  return <section className="container-page min-h-[55vh] py-10 sm:py-14">
    <PageHeading title={t('myAccount')} text={t('signedInAs', { email: user.email ?? '' })}/>
    <div className="mb-8 flex items-center gap-2 overflow-x-auto pb-1">
      <NavLink to="/account" end className={tab}><UserRound size={14}/> {t('profile')}</NavLink>
      <NavLink to="/account/orders" className={tab}><Package size={14}/> {t('orders')}</NavLink>
      <NavLink to="/account/addresses" className={tab}><MapPin size={14}/> {t('addresses')}</NavLink>
      {profile?.role === 'admin' && <NavLink to="/admin" className={tab} data-testid="admin-link"><ShieldCheck size={14}/> {t('admin')}</NavLink>}
      <button onClick={() => { signOut().finally(() => navigate('/')) }} className="ml-auto flex shrink-0 items-center gap-2 rounded-full border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600 hover:border-sale hover:text-sale">
        <LogOut size={14}/> {t('signOut')}
      </button>
    </div>
    <Outlet/>
  </section>
}

export function ProfilePage() {
  const t = useT()
  const { user, profile, updateProfile } = useAuth()
  const { setLocale, setCurrency } = useStore()
  const [form, setForm] = useState({ full_name: '', phone: '', preferred_language: 'en' as Locale, preferred_currency: 'RWF' as Currency })
  const [errors, setErrors] = useState<{ full_name?: MessageKey; phone?: MessageKey }>({})
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; key: MessageKey } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (profile) setForm({
      full_name: profile.full_name ?? '', phone: profile.phone ?? '',
      preferred_language: profile.preferred_language, preferred_currency: profile.preferred_currency,
    })
  }, [profile])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const found: typeof errors = {}
    if (form.full_name.trim().length < 2) found.full_name = 'required'
    if (form.phone.trim() && !isValidPhone(form.phone)) found.phone = 'invalidPhone'
    setErrors(found); setMessage(null)
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      await updateProfile({ full_name: form.full_name.trim(), phone: form.phone.trim() || null, preferred_language: form.preferred_language, preferred_currency: form.preferred_currency })
      setLocale(form.preferred_language); setCurrency(form.preferred_currency)
      setMessage({ tone: 'success', key: 'saved' })
    } catch (err) { setMessage({ tone: 'error', key: errorMessageKey(err) }) }
    setBusy(false)
  }

  if (!profile) return <LoadingBlock className="h-72"/>
  return <form onSubmit={submit} noValidate className="panel max-w-2xl space-y-4">
    <p className="text-sm text-slate-500">{t('profileText')}</p>
    {message && <Notice tone={message.tone}>{t(message.key)}</Notice>}
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="profile-name" label={t('fullName')} autoComplete="name" maxLength={120} value={form.full_name} error={errors.full_name && t(errors.full_name)} onChange={(e) => setForm({ ...form, full_name: e.target.value })}/>
      <Field id="profile-phone" label={t('phone')} type="tel" inputMode="tel" autoComplete="tel" maxLength={20} hint={t('phoneHint')} value={form.phone} error={errors.phone && t(errors.phone)} onChange={(e) => setForm({ ...form, phone: e.target.value })}/>
      <Field id="profile-email" label={t('email')} value={user?.email ?? ''} disabled readOnly className="sm:col-span-2"/>
      <SelectField id="profile-language" label={t('preferredLanguage')} value={form.preferred_language} onChange={(value) => setForm({ ...form, preferred_language: value as Locale })}>
        <option value="en">English</option><option value="rw">Kinyarwanda</option>
      </SelectField>
      <SelectField id="profile-currency" label={t('preferredCurrency')} value={form.preferred_currency} onChange={(value) => setForm({ ...form, preferred_currency: value as Currency })}>
        <option value="RWF">RWF</option><option value="USD">USD</option>
      </SelectField>
    </div>
    <div className="flex flex-wrap items-center gap-4 pt-2">
      <button type="submit" disabled={busy} className="primary-button">{busy ? t('loading') : t('saveChanges')}</button>
      <Link to="/reset-password" className="text-xs font-bold text-brand-600">{t('changePassword')}</Link>
    </div>
  </form>
}

export function AddressesPage() {
  const t = useT()
  const [addresses, setAddresses] = useState<Address[] | null>(null)
  const [editing, setEditing] = useState<Address | null>(null)
  const [errors, setErrors] = useState<AddressErrors>({})
  const [error, setError] = useState<MessageKey | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => listAddresses().then(setAddresses).catch((err) => { setAddresses([]); setError(errorMessageKey(err)) }), [])
  useEffect(() => { load() }, [load])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!editing) return
    const found = validateAddress(editing)
    setErrors(found); setError(null)
    if (Object.keys(found).length) return
    setBusy(true)
    try { await saveAddress(editing); setEditing(null); await load() } catch (err) { setError(errorMessageKey(err)) }
    setBusy(false)
  }
  const remove = async (address: Address) => {
    if (!address.id || !window.confirm(t('confirmDeleteAddress'))) return
    setError(null)
    try { await deleteAddress(address.id); await load() } catch (err) { setError(errorMessageKey(err)) }
  }

  if (!addresses) return <LoadingBlock/>
  return <div className="max-w-3xl space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-slate-500">{t('addressesText')}</p>
      {!editing && <button onClick={() => { setErrors({}); setEditing({ ...emptyAddress(), is_default: addresses.length === 0 }) }} className="secondary-button"><Plus size={15}/> {t('addAddress')}</button>}
    </div>
    {error && <Notice tone="error">{t(error)}</Notice>}

    {editing && <form onSubmit={submit} noValidate className="panel space-y-5">
      <h2 className="font-display text-lg font-extrabold text-ink">{editing.id ? t('editAddress') : t('newAddress')}</h2>
      <AddressForm idPrefix="address" value={editing} onChange={setEditing} errors={errors}/>
      <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600">
        <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={Boolean(editing.is_default)} onChange={(e) => setEditing({ ...editing, is_default: e.target.checked })}/> {t('makeDefault')}
      </label>
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className="primary-button">{busy ? t('loading') : t('saveAddress')}</button>
        <button type="button" onClick={() => setEditing(null)} className="secondary-button">{t('cancel')}</button>
      </div>
    </form>}

    {!editing && addresses.length === 0 && <div className="rounded-2xl bg-slate-50 px-5 py-12 text-center text-sm text-slate-500">{t('noAddresses')}</div>}
    {!editing && addresses.map((address) => <article key={address.id} className="panel flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 text-sm leading-6 text-slate-600">
        <p className="font-bold text-ink">{address.full_name} {address.is_default && <span className="ml-2 rounded-full bg-brand-50 px-2.5 py-1 text-[10px] font-extrabold text-brand-700">{t('defaultAddress')}</span>}</p>
        <p>{address.phone}</p>
        <p>{addressSummary(address)}</p>
        <p>{countryName(address.country)}</p>
      </div>
      <div className="flex gap-2">
        <button onClick={() => { setErrors({}); setEditing(address) }} className="flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:border-brand-600 hover:text-brand-600"><Pencil size={13}/> {t('edit')}</button>
        <button onClick={() => remove(address)} className="flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:border-sale hover:text-sale"><Trash2 size={13}/> {t('delete')}</button>
      </div>
    </article>)}
  </div>
}

export function OrdersPage() {
  const t = useT()
  const { locale } = useStore()
  const [orders, setOrders] = useState<OrderSummary[] | null>(null)
  const [error, setError] = useState<MessageKey | null>(null)

  useEffect(() => { listMyOrders().then(setOrders).catch((err) => { setOrders([]); setError(errorMessageKey(err)) }) }, [])

  if (!orders) return <LoadingBlock/>
  return <div className="max-w-3xl space-y-4">
    {error && <Notice tone="error">{t(error)}</Notice>}
    {!error && orders.length === 0 && <div className="rounded-2xl bg-slate-50 px-5 py-14 text-center">
      <p className="text-sm text-slate-500">{t('noOrders')}</p>
      <Link to="/shop" className="primary-button mt-5">{t('continueShopping')} <ArrowRight size={16}/></Link>
    </div>}
    {orders.map((order) => <Link key={order.order_number} to={`/account/orders/${order.order_number}`} className="panel flex flex-wrap items-center justify-between gap-4 transition hover:border-brand-500">
      <div className="min-w-0">
        <p className="break-all font-display text-sm font-extrabold text-ink">{order.order_number}</p>
        <p className="mt-1 text-xs text-slate-500">{formatOrderDate(order.created_at, locale)} · {order.item_count} {t('items').toLowerCase()}</p>
      </div>
      <div className="flex items-center gap-4">
        <StatusBadge status={order.status}/>
        <span className="text-sm font-extrabold text-ink">{formatPrice(order.total, order.currency, order.exchange_rate)}</span>
        <ArrowRight size={16} className="text-slate-400"/>
      </div>
    </Link>)}
  </div>
}

export function OrderPage() {
  const t = useT()
  const { orderNumber = '' } = useParams()
  const [order, setOrder] = useState<Order | null | undefined>(undefined)
  const [error, setError] = useState<MessageKey | null>(null)

  useEffect(() => {
    setOrder(undefined); setError(null)
    getMyOrder(orderNumber).then(setOrder).catch((err) => { setOrder(null); setError(errorMessageKey(err)) })
  }, [orderNumber])

  return <div className="max-w-3xl">
    <Link to="/account/orders" className="mb-6 inline-flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-brand-600"><ArrowLeft size={15}/> {t('backToOrders')}</Link>
    {order === undefined ? <LoadingBlock/> : order ? <><div className="mb-6"><MomoPayment order={order} contact="" onStatusChange={(payment_status) => setOrder({ ...order, payment_status })}/></div><OrderDetails order={order}/></> : <Notice tone="error">{t(error ?? 'orderNotFound')}</Notice>}
  </div>
}
