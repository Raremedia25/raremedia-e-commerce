import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import type { Locale, Profile } from '../types'
import { AppError, toAppError } from '../lib/errors'
import { isSupabaseConfigured, supabase } from '../lib/supabase'

interface SignUpInput { email: string; password: string; fullName: string; phone: string; locale: Locale }
type ProfileChanges = Partial<Pick<Profile, 'full_name' | 'phone' | 'preferred_language' | 'preferred_currency'>>

interface AuthContextValue {
  /** False when Supabase is not configured (demo catalogue mode): accounts are unavailable. */
  available: boolean
  /** True until the stored session has been restored. */
  loading: boolean
  user: User | null
  profile: Profile | null
  /** True after the customer opened a password-reset link in this tab. */
  recovering: boolean
  signIn: (email: string, password: string) => Promise<void>
  /** Resolves with `needsEmailConfirmation: true` when the project requires the email to be confirmed first. */
  signUp: (input: SignUpInput) => Promise<{ needsEmailConfirmation: boolean }>
  signOut: () => Promise<void>
  requestPasswordReset: (email: string) => Promise<void>
  updatePassword: (password: string) => Promise<void>
  updateProfile: (changes: ProfileChanges) => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

function client() {
  if (!supabase) throw new AppError('not_configured')
  return supabase
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(isSupabaseConfigured)
  const [recovering, setRecovering] = useState(false)

  useEffect(() => {
    if (!supabase) return
    let active = true
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setUser(data.session?.user ?? null)
      setLoading(false)
    })
    // Keep this callback synchronous: supabase-js holds a lock while it runs.
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      setUser((current) => {
        const next = session?.user ?? null
        return current?.id === next?.id ? (next ? current : null) : next
      })
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      if (event === 'SIGNED_OUT') setRecovering(false)
      setLoading(false)
    })
    return () => { active = false; listener.subscription.unsubscribe() }
  }, [])

  const userId = user?.id ?? null
  useEffect(() => {
    if (!supabase || !userId) { setProfile(null); return }
    let active = true
    supabase.from('profiles').select('id,full_name,phone,role,preferred_language,preferred_currency').eq('id', userId).maybeSingle()
      .then(({ data }) => { if (active) setProfile((data as Profile | null) ?? null) })
    return () => { active = false }
  }, [userId])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await client().auth.signInWithPassword({ email: email.trim(), password })
    if (error) throw toAppError(error)
  }, [])

  const signUp = useCallback(async ({ email, password, fullName, phone, locale }: SignUpInput) => {
    const { data, error } = await client().auth.signUp({
      email: email.trim(),
      password,
      options: {
        // Copied into public.profiles by the handle_new_user() database trigger.
        data: { full_name: fullName.trim(), phone: phone.trim(), preferred_language: locale },
        emailRedirectTo: `${window.location.origin}${import.meta.env.BASE_URL}login`,
      },
    })
    if (error) throw toAppError(error)
    // With email confirmation on, Supabase answers a repeat sign-up with a user that has no identities.
    if (data.user && data.user.identities && data.user.identities.length === 0) throw new AppError('user_already_exists')
    return { needsEmailConfirmation: !data.session }
  }, [])

  const signOut = useCallback(async () => {
    const { error } = await client().auth.signOut()
    if (error) throw toAppError(error)
  }, [])

  const requestPasswordReset = useCallback(async (email: string) => {
    const { error } = await client().auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}reset-password`,
    })
    if (error) throw toAppError(error)
  }, [])

  const updatePassword = useCallback(async (password: string) => {
    const { error } = await client().auth.updateUser({ password })
    if (error) throw toAppError(error)
    setRecovering(false)
  }, [])

  const updateProfile = useCallback(async (changes: ProfileChanges) => {
    if (!userId) throw new AppError('not_authenticated')
    const { data, error } = await client().from('profiles').update(changes).eq('id', userId)
      .select('id,full_name,phone,role,preferred_language,preferred_currency').single()
    if (error) throw toAppError(error)
    setProfile(data as Profile)
  }, [userId])

  const value = useMemo<AuthContextValue>(() => ({
    available: isSupabaseConfigured, loading, user, profile, recovering,
    signIn, signUp, signOut, requestPasswordReset, updatePassword, updateProfile,
  }), [loading, user, profile, recovering, signIn, signUp, signOut, requestPasswordReset, updatePassword, updateProfile])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}

