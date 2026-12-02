import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, Send } from 'lucide-react'
import { useT } from '../i18n/useT'
import type { MessageKey } from '../i18n/translations'
import { listConversations, listMessages, replyAsAdmin, updateConversation, type AdminConversation, type ChatMessage } from '../lib/chat'
import { errorMessageKey } from '../lib/errors'
import { ChatBubble } from '../components/ChatWidget'
import { formatOrderDate } from '../components/OrderDetails'
import { LoadingBlock, Notice } from '../components/ui'

const POLL_MS = 5000

/** Admin inbox: conversations on the left, the selected one on the right. Refreshes by itself. */
export function AdminChatPage() {
  const t = useT()
  const [conversations, setConversations] = useState<AdminConversation[] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState<MessageKey | null>(null)
  const [busy, setBusy] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const selected = conversations?.find((conversation) => conversation.id === selectedId) ?? null

  const refresh = useCallback(async () => {
    try {
      setConversations(await listConversations())
      if (selectedId) setMessages(await listMessages(selectedId))
    } catch (err) { setConversations((current) => current ?? []); setError(errorMessageKey(err)) }
  }, [selectedId])

  useEffect(() => {
    refresh()
    const timer = window.setInterval(() => { if (!document.hidden) refresh() }, POLL_MS)
    return () => window.clearInterval(timer)
  }, [refresh])

  // Opening a conversation marks it as read.
  useEffect(() => {
    setMessages([])
    if (selectedId) updateConversation(selectedId, { markRead: true }).then(refresh).catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [messages])

  const send = async (event: FormEvent) => {
    event.preventDefault()
    const body = text.trim()
    if (!body || !selectedId || busy) return
    setBusy(true); setError(null)
    try { await replyAsAdmin(selectedId, body); setText(''); await refresh() } catch (err) { setError(errorMessageKey(err)) }
    setBusy(false)
  }
  const setStatus = async (status: 'open' | 'closed') => {
    if (!selectedId) return
    try { await updateConversation(selectedId, { status }); await refresh() } catch (err) { setError(errorMessageKey(err)) }
  }

  if (!conversations) return <LoadingBlock/>
  return <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
    <aside className={`space-y-2 ${selectedId ? 'hidden lg:block' : ''}`} data-testid="admin-conversations">
      {conversations.length === 0 && <div className="rounded-2xl bg-slate-50 px-5 py-12 text-center text-sm text-slate-500">{t('noConversations')}</div>}
      {conversations.map((conversation) => <button key={conversation.id} type="button" onClick={() => setSelectedId(conversation.id)}
        className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition ${conversation.id === selectedId ? 'border-brand-600 bg-brand-50' : 'border-line bg-white hover:border-brand-500'}`}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-extrabold text-white">{conversation.customer_name.slice(0, 1).toUpperCase()}</span>
        <span className="min-w-0 flex-1">
          <b className="block truncate text-sm text-ink">{conversation.customer_name}{conversation.status === 'closed' && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-extrabold text-slate-500">{t('closedLabel')}</span>}</b>
          <span className="block truncate text-xs text-slate-500">{conversation.customer_contact || '—'} · {formatOrderDate(conversation.last_message_at)}</span>
        </span>
        {conversation.unread_for_admin > 0 && <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-sale px-1.5 text-[11px] font-bold text-white" data-testid="unread-badge">{conversation.unread_for_admin}</span>}
      </button>)}
    </aside>

    <section className={`flex h-[70vh] min-h-[420px] flex-col overflow-hidden rounded-[22px] border border-line bg-canvas ${selectedId ? '' : 'hidden lg:flex'}`}>
      {!selected ? <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-slate-500">{t('selectConversation')}</div> : <>
        <header className="flex shrink-0 items-center gap-3 border-b border-line bg-white px-4 py-3">
          <button type="button" onClick={() => setSelectedId(null)} className="icon-button -ml-2 lg:hidden" aria-label={t('backToAdminOrders')}><ArrowLeft size={19}/></button>
          <div className="min-w-0 flex-1"><p className="truncate font-display text-[15px] font-extrabold text-ink">{selected.customer_name}</p><p className="truncate text-xs text-slate-500">{selected.customer_contact || '—'}</p></div>
          <button type="button" onClick={() => setStatus(selected.status === 'open' ? 'closed' : 'open')} className="shrink-0 rounded-full border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:border-brand-600 hover:text-brand-600">
            {t(selected.status === 'open' ? 'closeConversation' : 'reopenConversation')}
          </button>
        </header>
        <div ref={list} className="flex-1 space-y-2.5 overflow-y-auto p-4" data-testid="admin-chat-messages">
          {messages.map((message) => <ChatBubble key={message.id} message={message} mine={message.sender === 'admin'}/>)}
        </div>
        {error && <div className="px-4 pb-2"><Notice tone="error">{t(error)}</Notice></div>}
        <form onSubmit={send} className="flex shrink-0 items-center gap-2 border-t border-line bg-white p-3">
          <input className="field-input !min-h-[44px] flex-1 !rounded-full" aria-label={t('replyPlaceholder')} placeholder={t('replyPlaceholder')} maxLength={2000} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} data-testid="admin-chat-input"/>
          <button type="submit" disabled={busy || !text.trim()} aria-label={t('chatSend')} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white transition hover:bg-brand-700 disabled:opacity-40" data-testid="admin-chat-send"><Send size={18}/></button>
        </form>
      </>}
    </section>
  </div>
}
