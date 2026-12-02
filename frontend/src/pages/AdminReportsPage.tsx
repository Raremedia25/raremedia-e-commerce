import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Banknote, Eye, Package, Printer, ShoppingBag, Star, TrendingUp, Users, Wallet } from 'lucide-react'
import { useT } from '../i18n/useT'
import type { MessageKey } from '../i18n/translations'
import { getReport, type Report } from '../lib/admin'
import { errorMessageKey } from '../lib/errors'
import { formatOrderDate } from '../components/OrderDetails'
import { LoadingBlock, Notice } from '../components/ui'
import { formatPrice } from '../utils/pricing'

type Period = 'today' | 'week' | 'month' | 'all' | 'custom'
const periods: { id: Period; label: MessageKey }[] = [
  { id: 'today', label: 'reportToday' }, { id: 'week', label: 'reportWeek' }, { id: 'month', label: 'reportMonth' },
  { id: 'all', label: 'reportAll' }, { id: 'custom', label: 'reportCustom' },
]
/** Today's date in Rwanda (the report counts days in Rwanda time). */
const kigaliDay = (daysAgo = 0) => new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Africa/Kigali' })
const ratingContexts: Record<string, MessageKey> = { order: 'ratingAfterOrder', payment: 'ratingAfterPayment', chat: 'ratingAfterChat', tracking: 'ratingAfterTracking', visit: 'ratingAfterVisit' }

function Tile({ icon: Icon, label, value, note, tone = 'plain', testId }: { icon: typeof Star; label: string; value: string; note?: string; tone?: 'plain' | 'good' | 'brand'; testId?: string }) {
  const colours = { plain: 'bg-slate-50 text-ink', good: 'bg-emerald-50 text-success', brand: 'bg-brand-50 text-brand-700' }[tone]
  return <div className={`rounded-2xl px-5 py-4 ${colours}`}>
    <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500"><Icon size={14}/>{label}</p>
    <p className="mt-1.5 break-words font-display text-2xl font-extrabold tracking-tight" data-testid={testId}>{value}</p>
    {note && <p className="mt-1 text-xs leading-5 text-slate-500">{note}</p>}
  </div>
}

export function AdminReportsPage() {
  const t = useT()
  const [period, setPeriod] = useState<Period>('month')
  const [from, setFrom] = useState(kigaliDay(29))
  const [to, setTo] = useState(kigaliDay())
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState<MessageKey | null>(null)

  useEffect(() => {
    const range: [string | null, string | null] =
      period === 'today' ? [kigaliDay(), kigaliDay()] : period === 'week' ? [kigaliDay(6), kigaliDay()]
      : period === 'month' ? [kigaliDay(29), kigaliDay()] : period === 'all' ? [null, null] : [from || null, to || null]
    let active = true
    setReport(null); setError(null)
    getReport(range[0], range[1]).then((data) => { if (active) setReport(data) }).catch((err) => { if (active) setError(errorMessageKey(err)) })
    return () => { active = false }
  }, [period, from, to])

  const money = (amount: number) => formatPrice(amount, 'RWF', 1)
  const count = (value: number) => value.toLocaleString('en-US')

  return <div className="space-y-6" data-testid="admin-report">
    <div className="no-print flex flex-wrap items-center gap-2">
      {periods.map(({ id, label }) => <button key={id} type="button" onClick={() => setPeriod(id)} aria-pressed={period === id}
        className={`rounded-full px-4 py-2 text-xs font-bold transition ${period === id ? 'bg-brand-600 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:border-ink'}`}>{t(label)}</button>)}
      {period === 'custom' && <span className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">
        <input type="date" aria-label={t('reportFrom')} className="field-input !min-h-[38px] !w-auto !py-1" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)}/>
        –
        <input type="date" aria-label={t('reportTo')} className="field-input !min-h-[38px] !w-auto !py-1" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)}/>
      </span>}
      <button type="button" onClick={() => window.print()} className="secondary-button ml-auto !min-h-[40px] !px-4 text-xs"><Printer size={14}/> {t('reportPrint')}</button>
    </div>

    {error ? <Notice tone="error">{t(error)}</Notice> : !report ? <LoadingBlock/> : <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile icon={Banknote} label={t('reportTotalAmount')} value={money(report.total_amount)} tone="brand" testId="report-total"
          note={t('reportTotalNote', { products: money(report.product_sales), delivery: money(report.delivery_fees) })}/>
        <Tile icon={TrendingUp} label={t('reportProfit')} value={money(report.profit)} tone="good" testId="report-profit"
          note={report.items_without_cost > 0 ? t('reportProfitMissing', { count: count(report.items_without_cost) }) : t('reportProfitNote')}/>
        <Tile icon={Wallet} label={t('reportPaid')} value={money(report.amount_paid)} note={t('reportPaidNote', { amount: money(Math.max(0, report.total_amount - report.amount_paid)) })}/>
        <Tile icon={Package} label={t('reportItemsSold')} value={count(report.items_sold)} testId="report-items"/>
        <Tile icon={ShoppingBag} label={t('reportOrders')} value={count(report.orders)} testId="report-orders" note={report.cancelled_orders > 0 ? t('reportCancelled', { count: count(report.cancelled_orders) }) : undefined}/>
        <Tile icon={Users} label={t('reportCustomers')} value={count(report.customers_total)} testId="report-customers" note={t('reportCustomersNew', { count: count(report.customers_new) })}/>
        <Tile icon={Eye} label={t('reportVisits')} value={count(report.visits)} testId="report-visits" note={t('reportVisitors', { count: count(report.visitors) })}/>
        <Tile icon={Star} label={t('reportRating')} value={report.ratings_average !== null ? `${report.ratings_average.toFixed(1)} / 5` : '—'} testId="report-rating" note={t('reportRatingsCount', { count: count(report.ratings_count) })}/>
      </div>
      {report.items_without_cost > 0 && <Notice tone="info">{t('reportCostHint')} <Link to="/admin/products" className="font-bold underline">{t('adminProducts')}</Link></Notice>}

      <div className="panel">
        <h2 className="font-display text-base font-extrabold text-ink">{t('reportProducts')}</h2>
        {report.products.length === 0 ? <p className="mt-3 text-sm text-slate-500">{t('reportNoSales')}</p> : <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm" data-testid="report-products">
            <thead><tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <th className="py-2 pr-4">{t('productName')}</th><th className="px-4 py-2 text-right">{t('reportQuantity')}</th>
              <th className="px-4 py-2 text-right">{t('reportSales')}</th><th className="py-2 pl-4 text-right">{t('reportProfit')}</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {report.products.map((row) => <tr key={row.name}>
                <td className="py-2.5 pr-4 font-semibold text-ink">{row.name}</td>
                <td className="px-4 py-2.5 text-right font-bold">{count(row.quantity)}</td>
                <td className="px-4 py-2.5 text-right">{money(row.sales)}</td>
                <td className={`py-2.5 pl-4 text-right font-bold ${row.profit === null ? 'text-slate-400' : row.profit < 0 ? 'text-sale' : 'text-success'}`}>{row.profit === null ? t('reportNoCost') : money(row.profit)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>}
      </div>

      <div className="panel">
        <h2 className="font-display text-base font-extrabold text-ink">{t('reportRatings')}</h2>
        {report.ratings.length === 0 ? <p className="mt-3 text-sm text-slate-500">{t('reportNoRatings')}</p> : <ul className="mt-3 divide-y divide-slate-100" data-testid="report-ratings">
          {report.ratings.map((item) => <li key={item.id} className="py-3.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="flex" aria-label={`${item.rating} / 5`}>{[1, 2, 3, 4, 5].map((value) => <Star key={value} size={15} className={value <= item.rating ? 'fill-accent-500 text-accent-500' : 'text-slate-200'}/>)}</span>
              <span className="text-xs font-bold text-ink">{item.customer || t('reportVisitor')}</span>
              <span className="text-xs text-slate-500">{t(ratingContexts[item.context] ?? 'ratingAfterVisit')} · {formatOrderDate(item.created_at)}</span>
            </div>
            {item.comment && <p className="mt-1.5 whitespace-pre-line text-sm leading-6 text-slate-700">“{item.comment}”</p>}
          </li>)}
        </ul>}
      </div>
    </>}
  </div>
}
