import { Link } from 'react-router-dom'
import { useT } from '../i18n/useT'

export function NotFoundPage() {
  const t = useT()
  return <div className="container-page py-28 text-center"><p className="text-sm font-bold text-brand-600">404</p><h1 className="mt-3 font-display text-4xl font-extrabold text-ink">{t('pageNotFound')}</h1><p className="mt-3 text-sm text-slate-500">{t('pageNotFoundText')}</p><Link to="/" className="primary-button mt-7">{t('returnHome')}</Link></div>
}
