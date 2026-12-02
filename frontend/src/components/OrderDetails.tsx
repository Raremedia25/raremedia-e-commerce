import { BadgeCheck, Printer } from 'lucide-react'
import type { Order, OrderStatus, PaymentMethod, PaymentStatus } from '../types'
import type { MessageKey } from '../i18n/translations'
import { useT } from '../i18n/useT'
import { useStore } from '../context/StoreContext'
import { countryName, provinceLabel } from '../data/locations'
import { formatPrice } from '../utils/pricing'
import { describeSelection } from '../utils/options'
import { storeContact } from '../data/contact'

export const statusLabels: Record<OrderStatus, MessageKey> = {
  pending: 'statusPending', confirmed: 'statusConfirmed', processing: 'statusProcessing',
  shipped: 'statusShipped', delivered: 'statusDelivered', cancelled: 'statusCancelled',
}
export const paymentMethodLabels: Record<PaymentMethod, MessageKey> = {
  cash_on_delivery: 'payCod', mtn_momo: 'payMomo', online_gateway: 'payGateway',
}
const paymentStatusLabels: Record<PaymentStatus, MessageKey> = {
  pending: 'paymentPending', processing: 'paymentProcessing', paid: 'paymentPaid',
  failed: 'paymentFailed', cancelled: 'paymentCancelled', refunded: 'paymentRefunded',
}
const statusColours: Record<OrderStatus, string> = {
  pending: 'bg-amber-50 text-amber-700', confirmed: 'bg-brand-50 text-brand-700', processing: 'bg-brand-50 text-brand-700',
  shipped: 'bg-indigo-50 text-indigo-700', delivered: 'bg-emerald-50 text-emerald-700', cancelled: 'bg-slate-100 text-slate-500',
}
const steps: OrderStatus[] = ['pending', 'confirmed', 'processing', 'shipped', 'delivered']

export function StatusBadge({ status }: { status: OrderStatus }) {
  const t = useT()
  return <span className={`inline-flex rounded-full px-3 py-1 text-[11px] font-extrabold ${statusColours[status]}`}>{t(statusLabels[status])}</span>
}

/** Dates use day-month-year in both languages (browsers do not ship Kinyarwanda month names). */
export function formatOrderDate(iso: string, _locale?: string): string {
  try { return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) }
  catch { return iso }
}

/**
 * The receipt: shown as soon as the store has confirmed the payment. "Print or
 * save" prints the order page without the site's menus (see @media print in styles.css).
 */
function Receipt({ order }: { order: Order }) {
  const t = useT()
  const { locale } = useStore()
  const rows: [string, string][] = [
    [t('receiptNumber'), order.order_number],
    ...(order.paid_at ? [[t('receiptPaidOn'), formatOrderDate(order.paid_at, locale)] as [string, string]] : []),
    [t('receiptMethod'), t(paymentMethodLabels[order.payment_method])],
  ]
  return <div className="panel !border-success bg-emerald-50/50" data-testid="receipt">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-success text-white"><BadgeCheck size={22}/></span>
        <div>
          <h2 className="font-display text-lg font-extrabold text-ink">{t('receiptTitle')}</h2>
          <p className="text-sm text-slate-600">{t('receiptText')}</p>
        </div>
      </div>
      <button type="button" onClick={() => window.print()} className="secondary-button no-print !min-h-[42px] bg-white" data-testid="print-receipt"><Printer size={16}/> {t('printReceipt')}</button>
    </div>
    <div className="mt-5 grid gap-4 border-t border-emerald-100 pt-5 sm:grid-cols-[1fr_auto] sm:items-end">
      <dl className="space-y-1.5 text-sm">
        {rows.map(([label, value]) => <div key={label} className="flex flex-wrap gap-x-2"><dt className="text-slate-500">{label}:</dt><dd className="break-all font-bold text-ink">{value}</dd></div>)}
      </dl>
      <div className="sm:text-right">
        <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">{t('receiptAmount')}</p>
        <p className="font-display text-[28px] font-extrabold leading-tight tracking-tight text-success" data-testid="receipt-amount">{formatPrice(order.total, order.currency, order.exchange_rate)}</p>
      </div>
    </div>
    <p className="mt-4 border-t border-emerald-100 pt-3 text-xs leading-5 text-slate-500">RAREMEDIA · {storeContact.location} · {storeContact.phoneDisplay} · {storeContact.email}</p>
  </div>
}

/** Full order view. Amounts are shown in the currency and at the exchange rate recorded with the order. */
export function OrderDetails({ order }: { order: Order }) {
  const t = useT()
  const { locale } = useStore()
  const money = (amount: number) => formatPrice(amount, order.currency, order.exchange_rate)
  const address = order.address
  const stepIndex = steps.indexOf(order.status)
  const addressLines = address.country === 'RW'
    ? [[address.village, address.cell].filter(Boolean).join(', '), [address.sector, address.district].filter(Boolean).join(', '),
       address.province ? provinceLabel(address.province, locale) : '']
    : [address.address_line, [address.city, address.province, address.postal_code].filter(Boolean).join(', ')]

  return <div className="space-y-6">
    {order.payment_status === 'paid' && order.status !== 'cancelled' && <Receipt order={order}/>}
    <div className="panel">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-slate-400">{t('orderNumber')}</p>
          <p className="mt-1 break-all font-display text-xl font-extrabold tracking-tight text-ink" data-testid="order-number">{order.order_number}</p>
          <p className="mt-1 text-xs text-slate-500">{formatOrderDate(order.created_at, locale)}</p>
        </div>
        <StatusBadge status={order.status}/>
      </div>
      {order.status !== 'cancelled' && <ol className="mt-6 grid grid-cols-5 gap-1.5" aria-label={t('orderStatus')}>
        {steps.map((step, index) => <li key={step}>
          <span className={`block h-1.5 rounded-full ${index <= stepIndex ? 'bg-brand-600' : 'bg-slate-200'}`}/>
          <span className={`mt-2 block text-[10px] font-bold leading-tight sm:text-[11px] ${index <= stepIndex ? 'text-ink' : 'text-slate-400'}`}>{t(statusLabels[step])}</span>
        </li>)}
      </ol>}
    </div>

    <div className="panel">
      <h2 className="font-display text-base font-extrabold text-ink">{t('items')}</h2>
      <ul className="mt-4 divide-y divide-slate-100">
        {order.items.map((item, index) => <li key={`${item.product_id}-${index}`} className="flex gap-4 py-4 first:pt-0 last:pb-0">
          {item.product_image_url
            ? <img src={item.product_image_url} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-xl bg-slate-100 object-cover"/>
            : <span className="h-16 w-16 shrink-0 rounded-xl bg-slate-100"/>}
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm font-bold text-ink">{item.product_name}</p>
            {describeSelection(locale, item.selected_options) && <p className="mt-0.5 text-xs font-semibold text-brand-700" data-testid="order-item-options">{describeSelection(locale, item.selected_options)}</p>}
            <p className="mt-1 text-xs text-slate-500">{t('qty')} {item.quantity} × <span className={item.unit_discount > 0 ? 'font-bold text-sale' : 'font-bold text-ink'}>{money(item.unit_price)}</span>
              {item.unit_discount > 0 && <span className="ml-2 text-slate-400 line-through">{money(item.unit_original_price)}</span>}</p>
            {item.unit_discount > 0 && <p className="mt-1 text-[11px] font-semibold text-emerald-600">{t('save')} {money(item.unit_discount * item.quantity)}{item.promotion_name ? ` · ${item.promotion_name}` : ''}</p>}
          </div>
          <p className="shrink-0 text-sm font-extrabold text-ink">{money(item.line_total)}</p>
        </li>)}
      </ul>
      <dl className="mt-5 space-y-2.5 border-t border-slate-100 pt-5 text-sm">
        <div className="flex justify-between text-slate-500"><dt>{t('subtotal')}</dt><dd className="font-semibold text-ink">{money(order.subtotal_original)}</dd></div>
        {order.discount_total > 0 && <div className="flex justify-between text-emerald-600"><dt>{t('savings')}</dt><dd className="font-semibold">−{money(order.discount_total)}</dd></div>}
        <div className="flex justify-between text-slate-500"><dt>{t('delivery')} · {order.delivery_method_name}</dt><dd className="font-semibold text-ink">{order.delivery_fee > 0 ? money(order.delivery_fee) : t('free')}</dd></div>
        <div className="flex justify-between border-t border-slate-100 pt-3 text-base font-extrabold text-ink"><dt>{t('total')}</dt><dd data-testid="order-total">{money(order.total)}</dd></div>
      </dl>
      {order.currency === 'USD' && <p className="mt-3 text-xs leading-5 text-slate-400">{t('exchangeRateNote', { rate: order.exchange_rate.toLocaleString('en-US'), amount: formatPrice(order.total, 'RWF', 1) })}</p>}
    </div>

    <div className="grid gap-6 sm:grid-cols-2">
      <div className="panel">
        <h2 className="font-display text-base font-extrabold text-ink">{t('deliverTo')}</h2>
        <div className="mt-3 space-y-1 text-sm leading-6 text-slate-600">
          {address.full_name && <p className="font-bold text-ink">{address.full_name}</p>}
          {address.phone && <p>{address.phone}</p>}
          {addressLines.filter(Boolean).map((line) => <p key={line}>{line}</p>)}
          <p>{countryName(address.country)}</p>
          {address.delivery_instructions && <p className="pt-2 text-xs italic text-slate-500">“{address.delivery_instructions}”</p>}
        </div>
      </div>
      <div className="panel">
        <h2 className="font-display text-base font-extrabold text-ink">{t('payment')}</h2>
        <div className="mt-3 space-y-1 text-sm leading-6 text-slate-600">
          <p className="font-bold text-ink">{t(paymentMethodLabels[order.payment_method])}</p>
          {order.payment_status && <p>{t(paymentStatusLabels[order.payment_status])}</p>}
        </div>
        {order.customer && <>
          <h2 className="mt-5 font-display text-base font-extrabold text-ink">{t('contact')}</h2>
          <div className="mt-3 space-y-1 text-sm leading-6 text-slate-600">
            <p className="font-bold text-ink">{order.customer.full_name}</p>
            <p>{order.customer.phone}</p>
            {order.customer.email && <p className="break-all">{order.customer.email}</p>}
          </div>
        </>}
      </div>
    </div>
  </div>
}
