import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { Bot, Headset, MessageCircle, Send, X } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useStore } from '../context/StoreContext'
import { useT } from '../i18n/useT'
import type { MessageKey } from '../i18n/translations'
import { whatsappLink } from '../data/contact'
import { fetchChat, hasGuestChat, openChat, sendChat, type ChatMessage } from '../lib/chat'
import { errorMessageKey } from '../lib/errors'
import { askForRating } from '../lib/feedback'
import { isValidPhone } from '../lib/validation'
import { Notice } from './ui'

const POLL_MS = 4000

/** Opens the chat panel from anywhere on the page (header, footer, mobile menu). */
export const OPEN_CHAT_EVENT = 'rm-open-chat'
export const openChatPanel = () => window.dispatchEvent(new Event(OPEN_CHAT_EVENT))

/** One chat bubble. Customer messages sit on the right; team and assistant on the left with a label. */
export function ChatBubble({ message, mine }: { message: ChatMessage; mine: boolean }) {
  const t = useT()
  const label = message.sender === 'assistant' ? t('chatAssistant') : message.sender === 'admin' ? t('chatTeam') : t('customer')
  const Icon = message.sender === 'assistant' ? Bot : Headset
  return <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`} data-sender={message.sender}>
    <div className={`max-w-[84%] rounded-2xl px-3.5 py-2.5 text-sm leading-6 ${mine ? 'rounded-br-md bg-brand-600 text-white' : 'rounded-bl-md bg-white text-ink shadow-card'}`}>
      {!mine && <p className={`mb-0.5 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider ${message.sender === 'assistant' ? 'text-accent-600' : 'text-brand-600'}`}>{message.sender !== 'customer' && <Icon size={12}/>}{label}</p>}
      <p className="whitespace-pre-wrap break-words">{message.body}</p>
    </div>
  </div>
}

/** Floating chat for customers. Answers come from the team, or from the automatic assistant while the team is busy. */
export function ChatWidget() {
  const t = useT()
  const location = useLocation()
  const { available, user, profile } = useAuth()
  const { locale } = useStore()
  const [open, setOpen] = useState(false)
  const [started, setStarted] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [name, setName] = useState('')
  const [contact, setContact] = useState('')
  const [text, setText] = useState('')
  const [error, setError] = useState<MessageKey | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const lastId = useRef(0)
  /** The customer wrote something in this chat: ask for a rating when they close it. */
  const usedChat = useRef(false)
  const list = useRef<HTMLDivElement>(null)

  const append = useCallback((incoming: ChatMessage[]) => {
    if (!incoming.length) return
    lastId.current = Math.max(lastId.current, ...incoming.map((message) => message.id))
    setMessages((current) => [...current, ...incoming.filter((message) => !current.some((known) => known.id === message.id))])
  }, [])

  const poll = useCallback(async () => {
    const thread = await fetchChat(lastId.current)
    if (thread) { setStarted(true); append(thread.messages) }
    return thread
  }, [append])

  // A different person signed in or out: start from an empty panel.
  const userId = user?.id ?? null
  useEffect(() => { setStarted(false); setMessages([]); lastId.current = 0 }, [userId])

  // When the panel opens, load the conversation if this visitor already has one; then keep it fresh.
  useEffect(() => {
    if (!open || !available) return
    let active = true
    if (!started && (userId || hasGuestChat())) {
      setLoading(true)
      poll().catch(() => undefined).finally(() => { if (active) setLoading(false) })
    }
    const timer = window.setInterval(() => { if (!document.hidden) poll().catch(() => undefined) }, POLL_MS)
    return () => { active = false; window.clearInterval(timer) }
  }, [open, available, started, userId, poll])

  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [messages, open])
  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener(OPEN_CHAT_EVENT, show)
    return () => window.removeEventListener(OPEN_CHAT_EVENT, show)
  }, [])

  if (location.pathname.startsWith('/admin')) return null

  const start = async (event: FormEvent) => {
    event.preventDefault()
    const customerName = user ? (profile?.full_name ?? '') : name
    if (!user && customerName.trim().length < 2) return setError('errName')
    if (!user && contact.trim() && !isValidPhone(contact)) return setError('errPhone')
    setBusy(true); setError(null)
    try { const thread = await openChat(customerName, user ? '' : contact, locale); setStarted(true); append(thread.messages) }
    catch (err) { setError(errorMessageKey(err)) }
    setBusy(false)
  }
  const send = async (event: FormEvent) => {
    event.preventDefault()
    const body = text.trim()
    if (!body || busy) return
    setBusy(true); setError(null)
    try { await sendChat(body); setText(''); usedChat.current = true; await poll() } catch (err) { setError(errorMessageKey(err)) }
    setBusy(false)
  }

  return <>
    {!open && <button type="button" onClick={() => setOpen(true)} aria-label={t('chatOpen')} data-testid="chat-open"
      className="chat-dock fixed bottom-[152px] right-3 z-40 flex h-14 items-center justify-center gap-2.5 rounded-full bg-brand-600 px-4 text-white shadow-lift ring-4 ring-white transition hover:bg-brand-700 active:scale-95 lg:bottom-6 lg:right-6 lg:px-5">
      <MessageCircle size={24}/><span className="hidden text-sm font-bold lg:inline">{t('chatTitle')}</span>
    </button>}

    {open && <section role="dialog" aria-label={t('chatTitle')} data-testid="chat-panel"
      className="chat-dock fixed inset-x-0 bottom-0 z-[60] flex h-[78vh] max-h-[620px] animate-sheet-in flex-col overflow-hidden rounded-t-[24px] bg-canvas shadow-lift sm:inset-x-auto sm:bottom-6 sm:right-6 sm:h-[560px] sm:w-[380px] sm:animate-toast-in sm:rounded-[24px]">
      <header className="flex shrink-0 items-center gap-3 bg-ink px-4 py-3.5 text-white">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10"><Headset size={19}/></span>
        <div className="min-w-0 flex-1"><p className="font-display text-[15px] font-extrabold">{t('chatTitle')}</p><p className="truncate text-xs text-slate-300">{t('chatSubtitle')}</p></div>
        <button type="button" onClick={() => { setOpen(false); if (usedChat.current) { usedChat.current = false; askForRating('chat', 1500) } }} aria-label={t('chatClose')} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"><X size={19}/></button>
      </header>

      {!available ? <div className="space-y-4 p-4">
        <Notice tone="info">{t('chatUnavailable')}</Notice>
        <a href={whatsappLink} target="_blank" rel="noopener noreferrer" className="primary-button w-full !bg-success"><MessageCircle size={17}/> {t('chatOnWhatsApp')}</a>
      </div> : !started ? (loading ? <div className="p-4"><div className="skeleton h-40 rounded-2xl"/></div> : <form onSubmit={start} noValidate className="space-y-4 overflow-y-auto p-4">
        <p className="text-sm leading-6 text-slate-600">{t('chatIntro')}</p>
        {error && <Notice tone="error">{t(error)}</Notice>}
        {!user && <>
          <div><label htmlFor="chat-name" className="field-label">{t('chatName')}</label><input id="chat-name" className="field-input" maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)}/></div>
          <div><label htmlFor="chat-contact" className="field-label">{t('phone')} <span className="ml-1 font-medium text-slate-400">({t('optional')})</span></label>
            <input id="chat-contact" className="field-input" type="tel" inputMode="tel" maxLength={20} autoComplete="tel" value={contact} onChange={(e) => setContact(e.target.value)}/><p className="field-hint">{t('chatContactHint')}</p></div>
        </>}
        <button type="submit" disabled={busy} className="primary-button w-full" data-testid="chat-start">{busy ? t('loading') : t('chatStart')}</button>
      </form>) : <>
        <div ref={list} className="flex-1 space-y-2.5 overflow-y-auto p-3.5" data-testid="chat-messages" aria-live="polite">
          {messages.map((message) => <ChatBubble key={message.id} message={message} mine={message.sender === 'customer'}/>)}
        </div>
        {error && <div className="px-3.5 pb-2"><Notice tone="error">{t(error)}</Notice></div>}
        <form onSubmit={send} className="flex shrink-0 items-center gap-2 border-t border-line bg-white p-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
          <input className="field-input !min-h-[44px] flex-1 !rounded-full" aria-label={t('chatPlaceholder')} placeholder={t('chatPlaceholder')} maxLength={2000} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} data-testid="chat-input"/>
          <button type="submit" disabled={busy || !text.trim()} aria-label={t('chatSend')} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white transition hover:bg-brand-700 disabled:opacity-40" data-testid="chat-send"><Send size={18}/></button>
        </form>
      </>}
    </section>}
  </>
}
