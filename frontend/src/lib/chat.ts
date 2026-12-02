// Customer chat.
//
// A signed-in customer has one conversation tied to their account. A guest is
// recognised by a random secret kept in this browser, so the same person sees
// their conversation again when they come back, and nobody else can read it.
// All reads and writes go through database functions (see migration 0007).
import type { Locale } from '../types'
import { AppError, toAppError } from './errors'
import { supabase } from './supabase'
import { newUuid } from './uuid'

export interface ChatMessage {
  id: number
  sender: 'customer' | 'admin' | 'assistant'
  body: string
  created_at: string
}
export interface ChatThread {
  conversation_id: string
  status: 'open' | 'closed'
  customer_name: string
  messages: ChatMessage[]
}

const TOKEN_KEY = 'rm-chat-token'
function client() {
  if (!supabase) throw new AppError('not_configured')
  return supabase
}

/** The guest secret for this browser (created on first use). */
function guestToken(): string {
  try {
    const stored = localStorage.getItem(TOKEN_KEY)
    if (stored && stored.length >= 32) return stored
    const created = newUuid() + newUuid()
    localStorage.setItem(TOKEN_KEY, created)
    return created
  } catch { return newUuid() + newUuid() }
}
export const hasGuestChat = () => { try { return Boolean(localStorage.getItem(TOKEN_KEY)) } catch { return false } }

/** Messages newer than `after`, or null when this visitor has not started a chat. */
export async function fetchChat(after = 0): Promise<ChatThread | null> {
  const { data, error } = await client().rpc('chat_fetch', { p_token: guestToken(), p_after: after })
  if (error) throw toAppError(error)
  return (data as ChatThread | null) ?? null
}

export async function openChat(name: string, contact: string, locale: Locale): Promise<ChatThread> {
  const { data, error } = await client().rpc('chat_open', { p_token: guestToken(), p_name: name, p_contact: contact, p_locale: locale })
  if (error) throw toAppError(error)
  return data as ChatThread
}

export async function sendChat(body: string): Promise<void> {
  const { error } = await client().rpc('chat_send', { p_token: guestToken(), p_body: body })
  if (error) throw toAppError(error)
}

// --- Admin side (allowed only for admins by the database) --------------------

export interface AdminConversation {
  id: string
  customer_name: string
  customer_contact: string | null
  status: 'open' | 'closed'
  unread_for_admin: number
  last_message_at: string
}

export async function listConversations(): Promise<AdminConversation[]> {
  const { data, error } = await client().from('chat_conversations')
    .select('id,customer_name,customer_contact,status,unread_for_admin,last_message_at').order('last_message_at', { ascending: false }).limit(100)
  if (error) throw toAppError(error)
  return (data ?? []) as AdminConversation[]
}

export async function countUnreadConversations(): Promise<number> {
  const { data, error } = await client().from('chat_conversations').select('unread_for_admin').limit(200)
  if (error) return 0
  return (data ?? []).filter((row) => Number(row.unread_for_admin) > 0).length
}

export async function listMessages(conversationId: string): Promise<ChatMessage[]> {
  const { data, error } = await client().from('chat_messages').select('id,sender,body,created_at').eq('conversation_id', conversationId).order('id')
  if (error) throw toAppError(error)
  return (data ?? []) as ChatMessage[]
}

export async function replyAsAdmin(conversationId: string, body: string): Promise<void> {
  const { error } = await client().rpc('chat_admin_reply', { p_conversation_id: conversationId, p_body: body })
  if (error) throw toAppError(error)
}

export async function updateConversation(conversationId: string, changes: { markRead?: boolean; status?: 'open' | 'closed' }): Promise<void> {
  const { error } = await client().rpc('chat_admin_update', { p_conversation_id: conversationId, p_mark_read: changes.markRead ?? true, p_status: changes.status ?? null })
  if (error) throw toAppError(error)
}
