import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import type { Category } from '../types'
import { useStore } from '../context/StoreContext'
import { useT } from '../i18n/useT'
import type { MessageKey } from '../i18n/translations'
import {
  addCategory, deletePromotion, getStoreSettings, listCategories, listDeliveryMethods, listProducts, listPromotions,
  saveDeliveryMethod, saveProduct, savePromotion, saveStoreSettings,
  type AdminDeliveryMethod, type AdminProduct, type AdminPromotion, type StoreSettings,
} from '../lib/admin'
import { errorMessageKey } from '../lib/errors'
import { formatPrice } from '../utils/pricing'
import { formatOptions, parseOptions } from '../utils/options'
import { Field, LoadingBlock, Notice, SelectField } from '../components/ui'

type Message = { tone: 'success' | 'error'; key: MessageKey } | null
const rwf = (amount: number) => formatPrice(amount, 'RWF', 1)
/** "1,200" or " 1200 " -> 1200; anything that is not a number -> NaN. */
const toNumber = (text: string) => (text.trim() === '' ? NaN : Number(text.replace(/[,\s]/g, '')))

function Toggle({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label htmlFor={id} className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-600">
    <input id={id} type="checkbox" className="h-4 w-4 accent-brand-600" checked={checked} onChange={(e) => onChange(e.target.checked)}/> {label}
  </label>
}

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------
const newProduct = (): AdminProduct => ({
  name: '', slug: '', sku: '', description: '', price: 0, stock_quantity: 0, image_url: '', gallery: [], options: [], category_id: '', is_featured: false, is_active: true, cost_price: null,
})

export function AdminProductsPage() {
  const t = useT()
  const [products, setProducts] = useState<AdminProduct[] | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [filter, setFilter] = useState('')
  const [editing, setEditing] = useState<AdminProduct | null>(null)
  const [price, setPrice] = useState('')
  const [stock, setStock] = useState('')
  const [cost, setCost] = useState('')
  const [optionsText, setOptionsText] = useState('')
  const [errors, setErrors] = useState<Partial<Record<'name' | 'price' | 'stock' | 'cost' | 'options', MessageKey>>>({})
  const [message, setMessage] = useState<Message>(null)
  const [busy, setBusy] = useState(false)
  const [categoryName, setCategoryName] = useState('')

  const load = useCallback(async () => {
    try { const [list, cats] = await Promise.all([listProducts(), listCategories()]); setProducts(list); setCategories(cats) }
    catch (err) { setProducts([]); setMessage({ tone: 'error', key: errorMessageKey(err) }) }
  }, [])
  useEffect(() => { load() }, [load])

  const open = (product: AdminProduct) => {
    setEditing(product); setPrice(product.id ? String(product.price) : ''); setStock(product.id ? String(product.stock_quantity) : ''); setCost(product.cost_price === null ? '' : String(product.cost_price)); setOptionsText(formatOptions(product.options))
    setErrors({}); setMessage(null); window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!editing) return
    const priceValue = toNumber(price), stockValue = toNumber(stock)
    const found: typeof errors = {}
    if (editing.name.trim().length < 2) found.name = 'required'
    if (!Number.isFinite(priceValue) || priceValue < 0) found.price = 'invalidNumber'
    if (!Number.isInteger(stockValue) || stockValue < 0) found.stock = 'invalidNumber'
    const costValue = cost.trim() ? toNumber(cost) : null
    if (costValue !== null && (!Number.isFinite(costValue) || costValue < 0)) found.cost = 'invalidNumber'
    const options = parseOptions(optionsText)
    if (!options) found.options = 'errOptionsFormat'
    setErrors(found); setMessage(null)
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      await saveProduct({ ...editing, price: priceValue, stock_quantity: stockValue, options: options ?? [], cost_price: costValue })
      setEditing(null); await load(); setMessage({ tone: 'success', key: 'saved' })
    } catch (err) { setMessage({ tone: 'error', key: errorMessageKey(err) }) }
    setBusy(false)
  }
  const submitCategory = async (event: FormEvent) => {
    event.preventDefault()
    if (categoryName.trim().length < 2) return
    try { await addCategory(categoryName); setCategoryName(''); setCategories(await listCategories()) }
    catch (err) { setMessage({ tone: 'error', key: errorMessageKey(err) }) }
  }

  const visible = useMemo(() => (products ?? []).filter((product) =>
    `${product.name} ${product.sku}`.toLowerCase().includes(filter.trim().toLowerCase())), [products, filter])
  const categoryNameOf = (id: string) => categories.find((category) => category.id === id)?.name ?? t('noCategory')

  if (!products) return <LoadingBlock/>
  return <div className="space-y-5">
    {message && <Notice tone={message.tone}>{t(message.key)}</Notice>}

    {editing ? <form onSubmit={submit} noValidate className="panel space-y-5">
      <h2 className="font-display text-lg font-extrabold text-ink">{editing.id ? t('editProduct') : t('addProduct')}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="product-name" label={t('productName')} maxLength={150} className="sm:col-span-2" value={editing.name} error={errors.name && t(errors.name)} onChange={(e) => setEditing({ ...editing, name: e.target.value })}/>
        <Field id="product-price" label={t('priceRwf')} inputMode="decimal" value={price} error={errors.price && t(errors.price)} onChange={(e) => setPrice(e.target.value)}/>
        <Field id="product-cost" label={t('costPrice')} optionalLabel={t('optional')} hint={t('costPriceHint')} inputMode="decimal" value={cost} error={errors.cost && t(errors.cost)} onChange={(e) => setCost(e.target.value)}/>
        <Field id="product-stock" label={t('stock')} inputMode="numeric" value={stock} error={errors.stock && t(errors.stock)} onChange={(e) => setStock(e.target.value)}/>
        <SelectField id="product-category" label={t('category')} value={editing.category_id} onChange={(category_id) => setEditing({ ...editing, category_id })}>
          <option value="">{t('noCategory')}</option>
          {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </SelectField>
        <Field id="product-sku" label={t('sku')} optionalLabel={t('optional')} maxLength={60} value={editing.sku} onChange={(e) => setEditing({ ...editing, sku: e.target.value })}/>
        <Field id="product-image" label={t('imageUrl')} optionalLabel={t('optional')} type="url" inputMode="url" placeholder="https://" className="sm:col-span-2" value={editing.image_url} onChange={(e) => setEditing({ ...editing, image_url: e.target.value })}/>
        <div className="sm:col-span-2">
          <label htmlFor="product-gallery" className="field-label">{t('additionalImages')} <span className="ml-1 font-medium text-slate-400">({t('optional')})</span></label>
          <textarea id="product-gallery" className="field-input" rows={3} placeholder="https://" value={editing.gallery.join('\n')} onChange={(e) => setEditing({ ...editing, gallery: e.target.value.split('\n') })}/>
          <p className="field-hint">{t('additionalImagesHint')}</p>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="product-options" className="field-label">{t('optionsLabel')} <span className="ml-1 font-medium text-slate-400">({t('optional')})</span></label>
          <textarea id="product-options" className="field-input font-mono !text-[13px]" rows={3} placeholder={'Size: S, M, L, XL\nStorage: 128GB, 256GB (+60000)'} aria-invalid={Boolean(errors.options)} value={optionsText} onChange={(e) => setOptionsText(e.target.value)}/>
          {errors.options ? <p className="field-error">{t(errors.options)}</p> : <p className="field-hint">{t('optionsHint')}</p>}
        </div>
        <Field id="product-slug" label={t('slugLabel')} optionalLabel={t('optional')} hint={t('slugHint')} maxLength={80} className="sm:col-span-2" value={editing.slug} onChange={(e) => setEditing({ ...editing, slug: e.target.value })}/>
        <div className="sm:col-span-2">
          <label htmlFor="product-description" className="field-label">{t('description')}</label>
          <textarea id="product-description" className="field-input" rows={4} maxLength={4000} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })}/>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-8 gap-y-3">
        <Toggle id="product-active" label={t('activeLabel')} checked={editing.is_active} onChange={(is_active) => setEditing({ ...editing, is_active })}/>
        <Toggle id="product-featured" label={t('featuredLabel')} checked={editing.is_featured} onChange={(is_featured) => setEditing({ ...editing, is_featured })}/>
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className="primary-button">{busy ? t('loading') : t('saveProduct')}</button>
        <button type="button" onClick={() => setEditing(null)} className="secondary-button">{t('cancel')}</button>
      </div>
    </form> : <>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input className="field-input flex-1" type="search" aria-label={t('searchProducts')} placeholder={t('searchProducts')} value={filter} onChange={(e) => setFilter(e.target.value)}/>
        <button onClick={() => open(newProduct())} className="primary-button shrink-0"><Plus size={16}/> {t('addProduct')}</button>
      </div>
      <div className="space-y-3" data-testid="admin-products">
        {visible.map((product) => <article key={product.id} className="panel flex flex-wrap items-center gap-x-5 gap-y-3 !py-4">
          {product.image_url ? <img src={product.image_url} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-xl bg-slate-100 object-cover"/> : <span className="h-14 w-14 shrink-0 rounded-xl bg-slate-100"/>}
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm font-extrabold text-ink">{product.name}
              {!product.is_active && <span className="ml-2 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-extrabold text-slate-500">{t('hiddenLabel')}</span>}</p>
            <p className="mt-1 text-xs text-slate-500">{categoryNameOf(product.category_id)}{product.sku ? ` · ${product.sku}` : ''}</p>
          </div>
          <div className="text-right text-sm">
            <p className="font-extrabold text-ink">{rwf(product.price)}</p>
            <p className={`text-xs font-semibold ${product.stock_quantity <= 5 ? 'text-sale' : 'text-slate-500'}`}>{t('stock')}: {product.stock_quantity}{product.stock_quantity <= 5 ? ` · ${t('lowStock')}` : ''}</p>
          </div>
          <button onClick={() => open(product)} className="flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:border-brand-600 hover:text-brand-600"><Pencil size={13}/> {t('edit')}</button>
        </article>)}
        {visible.length === 0 && <div className="rounded-2xl bg-slate-50 px-5 py-12 text-center text-sm text-slate-500">{t('noProducts')}</div>}
      </div>
      <form onSubmit={submitCategory} className="panel flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field id="category-name" label={t('categoryName')} maxLength={80} className="flex-1" value={categoryName} onChange={(e) => setCategoryName(e.target.value)}/>
        <button type="submit" className="secondary-button shrink-0"><Plus size={15}/> {t('addCategory')}</button>
      </form>
    </>}
  </div>
}

// ---------------------------------------------------------------------------
// Promotions
// ---------------------------------------------------------------------------
/** ISO timestamp <-> the value of an <input type="datetime-local"> in the admin's own time zone. */
const toLocalInput = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) }
const fromLocalInput = (value: string) => new Date(value).toISOString()

function promotionState(promotion: AdminPromotion): MessageKey {
  const now = Date.now()
  if (!promotion.is_active) return 'promoOff'
  if (new Date(promotion.ends_at).getTime() < now) return 'promoEnded'
  if (new Date(promotion.starts_at).getTime() > now) return 'promoScheduled'
  return 'promoLive'
}

export function AdminPromotionsPage() {
  const t = useT()
  const [promotions, setPromotions] = useState<AdminPromotion[] | null>(null)
  const [products, setProducts] = useState<AdminProduct[]>([])
  const [editing, setEditing] = useState<AdminPromotion | null>(null)
  const [value, setValue] = useState('')
  const [formError, setFormError] = useState<MessageKey | null>(null)
  const [message, setMessage] = useState<Message>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try { const [list, items] = await Promise.all([listPromotions(), listProducts()]); setPromotions(list); setProducts(items) }
    catch (err) { setPromotions([]); setMessage({ tone: 'error', key: errorMessageKey(err) }) }
  }, [])
  useEffect(() => { load() }, [load])

  const open = (promotion: AdminPromotion) => { setEditing(promotion); setValue(promotion.id ? String(promotion.discount_value) : ''); setFormError(null); setMessage(null) }
  const create = () => open({
    name: '', discount_type: 'percentage', discount_value: 0, is_active: true, product_ids: [],
    starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 7 * 86400000).toISOString(),
  })
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!editing) return
    const amount = toNumber(value)
    let problem: MessageKey | null = null
    if (editing.name.trim().length < 2) problem = 'required'
    else if (!Number.isFinite(amount) || amount <= 0) problem = 'invalidNumber'
    else if (editing.discount_type === 'percentage' && amount > 100) problem = 'errPercent'
    else if (new Date(editing.ends_at) <= new Date(editing.starts_at)) problem = 'errDates'
    else if (!editing.product_ids.length) problem = 'errChooseProducts'
    setFormError(problem)
    if (problem) return
    setBusy(true)
    try { await savePromotion({ ...editing, discount_value: amount }); setEditing(null); await load(); setMessage({ tone: 'success', key: 'saved' }) }
    catch (err) { setFormError(errorMessageKey(err)) }
    setBusy(false)
  }
  const remove = async (promotion: AdminPromotion) => {
    if (!promotion.id || !window.confirm(t('deletePromotionConfirm'))) return
    try { await deletePromotion(promotion.id); await load() } catch (err) { setMessage({ tone: 'error', key: errorMessageKey(err) }) }
  }
  const toggleProduct = (id: string) => editing && setEditing({
    ...editing, product_ids: editing.product_ids.includes(id) ? editing.product_ids.filter((item) => item !== id) : [...editing.product_ids, id],
  })

  if (!promotions) return <LoadingBlock/>
  return <div className="space-y-5">
    {message && <Notice tone={message.tone}>{t(message.key)}</Notice>}
    {editing ? <form onSubmit={submit} noValidate className="panel space-y-5">
      <h2 className="font-display text-lg font-extrabold text-ink">{editing.id ? t('editPromotion') : t('addPromotion')}</h2>
      {formError && <Notice tone="error">{t(formError)}</Notice>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="promotion-name" label={t('promotionName')} maxLength={120} className="sm:col-span-2" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })}/>
        <SelectField id="promotion-type" label={t('discountType')} value={editing.discount_type} onChange={(type) => setEditing({ ...editing, discount_type: type as AdminPromotion['discount_type'] })}>
          <option value="percentage">{t('percentage')}</option><option value="fixed">{t('fixedAmount')}</option>
        </SelectField>
        <Field id="promotion-value" label={t('discountValue')} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)}/>
        <Field id="promotion-start" label={t('startsAt')} type="datetime-local" value={toLocalInput(editing.starts_at)} onChange={(e) => e.target.value && setEditing({ ...editing, starts_at: fromLocalInput(e.target.value) })}/>
        <Field id="promotion-end" label={t('endsAt')} type="datetime-local" value={toLocalInput(editing.ends_at)} onChange={(e) => e.target.value && setEditing({ ...editing, ends_at: fromLocalInput(e.target.value) })}/>
      </div>
      <fieldset>
        <legend className="field-label">{t('promoProducts')}</legend>
        <div className="grid max-h-72 gap-2 overflow-y-auto rounded-xl border border-slate-200 p-3 sm:grid-cols-2">
          {products.map((product) => <label key={product.id} className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-600">
            <input type="checkbox" className="h-4 w-4 shrink-0 accent-brand-600" checked={editing.product_ids.includes(product.id!)} onChange={() => toggleProduct(product.id!)}/>
            <span className="min-w-0 truncate">{product.name} <span className="text-slate-400">· {rwf(product.price)}</span></span>
          </label>)}
        </div>
      </fieldset>
      <Toggle id="promotion-active" label={t('promoActive')} checked={editing.is_active} onChange={(is_active) => setEditing({ ...editing, is_active })}/>
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className="primary-button">{busy ? t('loading') : t('savePromotion')}</button>
        <button type="button" onClick={() => setEditing(null)} className="secondary-button">{t('cancel')}</button>
      </div>
    </form> : <>
      <div className="flex justify-end"><button onClick={create} className="primary-button"><Plus size={16}/> {t('addPromotion')}</button></div>
      {promotions.length === 0 && <div className="rounded-2xl bg-slate-50 px-5 py-12 text-center text-sm text-slate-500">{t('noPromotions')}</div>}
      <div className="space-y-3" data-testid="admin-promotions">
        {promotions.map((promotion) => {
          const state = promotionState(promotion)
          return <article key={promotion.id} className="panel flex flex-wrap items-center justify-between gap-x-5 gap-y-3 !py-4">
            <div className="min-w-0">
              <p className="font-display text-sm font-extrabold text-ink">{promotion.name}
                <span className={`ml-2 rounded-full px-2.5 py-1 text-[10px] font-extrabold ${state === 'promoLive' ? 'bg-emerald-50 text-emerald-700' : state === 'promoScheduled' ? 'bg-brand-50 text-brand-700' : 'bg-slate-100 text-slate-500'}`}>{t(state)}</span></p>
              <p className="mt-1 text-xs text-slate-500">
                {promotion.discount_type === 'percentage' ? `−${promotion.discount_value}%` : `−${rwf(promotion.discount_value)}`} · {t('productsCount', { count: promotion.product_ids.length })} · {toLocalInput(promotion.starts_at).replace('T', ' ')} → {toLocalInput(promotion.ends_at).replace('T', ' ')}
              </p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => open(promotion)} className="flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:border-brand-600 hover:text-brand-600"><Pencil size={13}/> {t('edit')}</button>
              <button onClick={() => remove(promotion)} className="flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:border-sale hover:text-sale"><Trash2 size={13}/> {t('delete')}</button>
            </div>
          </article>
        })}
      </div>
    </>}
  </div>
}

// ---------------------------------------------------------------------------
// Delivery methods and store settings
// ---------------------------------------------------------------------------
export function AdminSettingsPage() {
  const t = useT()
  const { locale } = useStore()
  const [methods, setMethods] = useState<AdminDeliveryMethod[] | null>(null)
  const [fees, setFees] = useState<Record<string, string>>({})
  const [settings, setSettings] = useState<StoreSettings | null>(null)
  const [rate, setRate] = useState('')
  const [message, setMessage] = useState<Message>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const [list, current] = await Promise.all([listDeliveryMethods(), getStoreSettings()])
      setMethods(list); setFees(Object.fromEntries(list.map((method) => [method.id, String(method.fee)])))
      setSettings(current); setRate(String(current.rwf_per_usd))
    } catch (err) { setMethods([]); setMessage({ tone: 'error', key: errorMessageKey(err) }) }
  }, [])
  useEffect(() => { load() }, [load])

  const run = async (change: () => Promise<void>) => {
    setBusy(true); setMessage(null)
    try { await change(); await load(); setMessage({ tone: 'success', key: 'saved' }) }
    catch (err) { setMessage({ tone: 'error', key: errorMessageKey(err) }) }
    setBusy(false)
  }
  const saveMethod = (method: AdminDeliveryMethod) => (event: FormEvent) => {
    event.preventDefault()
    const fee = toNumber(fees[method.id] ?? '')
    if (!Number.isFinite(fee) || fee < 0) return setMessage({ tone: 'error', key: 'invalidNumber' })
    run(() => saveDeliveryMethod({ id: method.id, fee, allows_cash_on_delivery: method.allows_cash_on_delivery, is_active: method.is_active }))
  }
  const saveSettings = (event: FormEvent) => {
    event.preventDefault()
    if (!settings) return
    const value = toNumber(rate)
    if (!Number.isFinite(value) || value <= 0) return setMessage({ tone: 'error', key: 'invalidNumber' })
    const { online_gateway_enabled: _gateway, ...editable } = settings
    run(() => saveStoreSettings({ ...editable, rwf_per_usd: value, whatsapp_number: settings.whatsapp_number.replace(/\D/g, '') }))
  }
  const patchMethod = (id: string, changes: Partial<AdminDeliveryMethod>) =>
    setMethods((current) => (current ?? []).map((method) => (method.id === id ? { ...method, ...changes } : method)))

  if (!methods) return <LoadingBlock/>
  return <div className="max-w-3xl space-y-6">
    {message && <Notice tone={message.tone}>{t(message.key)}</Notice>}

    <div className="space-y-3">
      <h2 className="font-display text-lg font-extrabold text-ink">{t('deliveryMethod')}</h2>
      {methods.map((method) => <form key={method.id} onSubmit={saveMethod(method)} className="panel space-y-4" data-testid={`delivery-${method.code}`}>
        <div>
          <p className="font-display text-sm font-extrabold text-ink">{locale === 'rw' ? method.name_rw : method.name_en}</p>
          <p className="mt-1 text-xs text-slate-500">{locale === 'rw' ? method.description_rw : method.description_en}</p>
        </div>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <Field id={`fee-${method.code}`} label={t('feeRwf')} inputMode="decimal" className="sm:w-44" value={fees[method.id] ?? ''} onChange={(e) => setFees({ ...fees, [method.id]: e.target.value })}/>
          <div className="flex flex-1 flex-col gap-2.5 pb-1">
            <Toggle id={`active-${method.code}`} label={t('methodActive')} checked={method.is_active} onChange={(is_active) => patchMethod(method.id, { is_active })}/>
            <Toggle id={`cod-${method.code}`} label={t('allowCod')} checked={method.allows_cash_on_delivery} onChange={(allows_cash_on_delivery) => patchMethod(method.id, { allows_cash_on_delivery })}/>
          </div>
          <button type="submit" disabled={busy} className="secondary-button shrink-0">{t('saveButton')}</button>
        </div>
      </form>)}
    </div>

    {settings && <form onSubmit={saveSettings} className="panel space-y-5" data-testid="store-settings">
      <h2 className="font-display text-lg font-extrabold text-ink">{t('paymentSettings')}</h2>
      <Field id="setting-rate" label={`${t('exchangeRate')} — ${t('rwfPerUsd')}`} inputMode="decimal" className="sm:w-64" value={rate} onChange={(e) => setRate(e.target.value)}/>
      <Toggle id="setting-cod" label={t('codSwitch')} checked={settings.cod_enabled} onChange={(cod_enabled) => setSettings({ ...settings, cod_enabled })}/>

      <div className="space-y-4 border-t border-line pt-5">
        <h3 className="font-display text-base font-extrabold text-ink">{t('momoSettings')}</h3>
        <Toggle id="setting-momo" label={t('momoSwitch')} checked={settings.mtn_momo_enabled} onChange={(mtn_momo_enabled) => setSettings({ ...settings, mtn_momo_enabled })}/>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="setting-momo-number" label={t('momoNumberLabel')} inputMode="tel" maxLength={20} value={settings.momo_number} onChange={(e) => setSettings({ ...settings, momo_number: e.target.value })}/>
          <Field id="setting-momo-name" label={t('momoNameLabel')} maxLength={80} value={settings.momo_name} onChange={(e) => setSettings({ ...settings, momo_name: e.target.value })}/>
          <Field id="setting-momo-code" label={t('momoCodeLabel')} inputMode="numeric" maxLength={12} value={settings.momo_pay_code} onChange={(e) => setSettings({ ...settings, momo_pay_code: e.target.value })}/>
          <Field id="setting-momo-code-name" label={t('momoCodeNameLabel')} maxLength={80} value={settings.momo_pay_name} onChange={(e) => setSettings({ ...settings, momo_pay_name: e.target.value })}/>
          <Field id="setting-whatsapp" label={t('whatsappLabel')} inputMode="tel" maxLength={20} className="sm:col-span-2" value={settings.whatsapp_number} onChange={(e) => setSettings({ ...settings, whatsapp_number: e.target.value })}/>
        </div>
      </div>

      <div className="space-y-3 border-t border-line pt-5">
        <h3 className="font-display text-base font-extrabold text-ink">{t('adminChat')}</h3>
        <Toggle id="setting-assistant" label={t('assistantSwitch')} checked={settings.chat_assistant_enabled} onChange={(chat_assistant_enabled) => setSettings({ ...settings, chat_assistant_enabled })}/>
      </div>

      <div className="rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-600">
        <p>{t('payGateway')}: <b className="text-ink">{t(settings.online_gateway_enabled ? 'connected' : 'notConnected')}</b></p>
        <p className="mt-2 text-xs text-slate-500">{t('onlinePaymentsNote')}</p>
      </div>
      <button type="submit" disabled={busy} className="primary-button">{t('saveButton')}</button>
    </form>}
  </div>
}
