import { Link } from 'react-router-dom'
import { Mail, MapPin, MessageCircle, Phone } from 'lucide-react'
import { useT } from '../i18n/useT'
import { mailLink, phoneLink, storeContact, whatsappLink } from '../data/contact'
import { Logo } from './Header'
import { openChatPanel } from './ChatWidget'

export function Footer() {
  const t = useT()
  const link = 'transition hover:text-white'
  return <footer className="mt-16 bg-ink text-white sm:mt-24">
    <div className="container-shell grid gap-10 py-12 sm:grid-cols-2 sm:py-16 lg:grid-cols-[1.5fr_1fr_1fr_1.2fr]">
      <div>
        <Logo light/>
        <p className="mt-5 max-w-xs text-sm leading-6 text-slate-400">{t('footerText')} {t('footerAbout')}</p>
      </div>
      <div>
        <h3 className="footer-heading">{t('footerExplore')}</h3>
        <div className="mt-4 flex flex-col gap-3 text-sm text-slate-400">
          <Link to="/shop" className={link}>{t('all')}</Link>
          <Link to="/shop?deals=true" className={link}>{t('specialOffers')}</Link>
          <Link to="/cart" className={link}>{t('cartTitle')}</Link>
        </div>
      </div>
      <div>
        <h3 className="footer-heading">{t('footerCare')}</h3>
        <div className="mt-4 flex flex-col gap-3 text-sm text-slate-400">
          <Link to="/track" className={link}>{t('trackOrder')}</Link>
          <Link to="/account" className={link}>{t('myAccount')}</Link>
          <button type="button" onClick={openChatPanel} className={`text-left ${link}`}>{t('chatTitle')}</button>
          <a href={mailLink} className={link}>{t('contactUs')}</a>
        </div>
      </div>
      <div>
        <h3 className="footer-heading">{t('footerContact')}</h3>
        <div className="mt-4 flex flex-col gap-3 text-sm text-slate-400">
          <a href={phoneLink} className={`flex items-center gap-2 ${link}`} data-testid="footer-phone"><Phone size={15} className="shrink-0"/> {storeContact.phoneDisplay}</a>
          <a href={mailLink} className={`flex items-center gap-2 break-all ${link}`} data-testid="footer-email"><Mail size={15} className="shrink-0"/> {storeContact.email}</a>
          <span className="flex items-center gap-2"><MapPin size={15} className="shrink-0"/> {storeContact.location}</span>
        </div>
        <a href={whatsappLink} target="_blank" rel="noopener noreferrer" data-testid="footer-whatsapp"
          className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-success px-5 text-sm font-bold text-white transition hover:bg-emerald-500">
          <MessageCircle size={17}/> {t('chatOnWhatsApp')}
        </a>
      </div>
    </div>
    <div className="border-t border-white/10">
      <div className="container-shell flex flex-col justify-between gap-2 py-5 text-xs text-slate-500 sm:flex-row">
        <span>© {new Date().getFullYear()} RAREMEDIA. {t('allRights')}</span><span>{t('footerTagline')}</span>
      </div>
    </div>
  </footer>
}
