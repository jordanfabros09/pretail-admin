import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase, isSupabaseConfigured, setRemember } from '../lib/supabaseClient'
import { clearApiCache, setApiCacheOwner } from '../lib/apiCache'

const AuthContext = createContext(null)
export const useAuth = () => useContext(AuthContext)

// An error whose message is safe and friendly to show on screen.
export class AuthError extends Error {}

function friendly(error) {
  const msg = (error?.message || '').toLowerCase()
  if (error?.status === 429 || msg.includes('rate limit') || msg.includes('too many')) return 'Too many attempts. Please wait a few minutes and try again.'
  if (msg.includes('invalid login') || msg.includes('invalid credentials')) return 'Incorrect email or password.'
  if (msg.includes('email not confirmed')) return 'Your email address has not been confirmed yet.'
  if (msg.includes('failed to fetch') || msg.includes('network')) return 'Can’t reach the server. Check your internet connection and try again.'
  return 'Something went wrong while signing in. Please try again.'
}

async function fetchProfile(userId) {
  const [p, r] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase.from('user_roles').select('role').eq('user_id', userId).maybeSingle(),
  ])
  if (p.error) throw p.error
  if (r.error) throw r.error
  return p.data ? { ...p.data, role: r.data?.role ?? 'staff' } : null
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [sessionChecked, setSessionChecked] = useState(!isSupabaseConfigured)
  const [profile, setProfile] = useState(null)
  const [profileFor, setProfileFor] = useState(null)   // which user id the loaded profile belongs to
  const [aal, setAal] = useState(null)                  // 2FA level info
  const [recovery, setRecovery] = useState(false)       // arrived from a "reset password" email

  // 1) Track the Supabase session.
  useEffect(() => {
    if (!isSupabaseConfigured) return
    supabase.auth.getSession().then(({ data }) => { setApiCacheOwner(data.session?.user?.id); setSession(data.session); setSessionChecked(true) })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      // The data cache belongs to exactly one signed-in user; switch it before any screen reads it.
      setApiCacheOwner(next?.user?.id)
      setSession(next)   // (no awaiting Supabase calls in here – it can deadlock)
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (event === 'SIGNED_OUT') { clearApiCache(); setProfile(null); setProfileFor(null); setAal(null); setRecovery(false) }
    })
    return () => subscription.unsubscribe()
  }, [])

  // 2) Load the profile, role and 2FA level for the signed-in user.
  const userId = session?.user?.id ?? null
  const refreshProfile = useCallback(async () => {
    if (!userId) return null
    try {
      const [p, level] = await Promise.all([fetchProfile(userId), supabase.auth.mfa.getAuthenticatorAssuranceLevel()])
      setProfile(p); setAal(level.data ?? null)
      return p
    } catch (e) {
      console.error('Could not load profile', e)
      setProfile(null)
      return null
    } finally {
      setProfileFor(userId)
    }
  }, [userId])
  useEffect(() => { refreshProfile() }, [refreshProfile])

  const loading = !sessionChecked || (Boolean(userId) && profileFor !== userId)
  const needsMfa = aal?.nextLevel === 'aal2' && aal?.currentLevel !== 'aal2'
  const isAdmin = Boolean(profile && profile.role === 'super_admin' && profile.is_active && !needsMfa)

  // ---- actions ----
  // Last step of every sign-in: confirm this account may use the admin portal.
  const completeLogin = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    const p = user ? await fetchProfile(user.id) : null
    if (!p || p.role !== 'super_admin' || !p.is_active) {
      await supabase.auth.signOut()
      throw new AuthError('This account does not have Super Admin access.')
    }
    setProfile(p); setProfileFor(user.id)
    await supabase.rpc('record_login')            // writes "Signed in" to the audit log
    return { ok: true }
  }, [])

  const signIn = useCallback(async (email, password, remember) => {
    setRemember(remember)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) throw new AuthError(friendly(error))
    const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    setAal(level)
    if (level?.nextLevel === 'aal2' && level.currentLevel !== 'aal2') {
      const { data: factors } = await supabase.auth.mfa.listFactors()
      return { mfaRequired: true, factorId: factors?.totp?.[0]?.id }
    }
    return completeLogin()
  }, [completeLogin])

  const verifyMfa = useCallback(async (factorId, code) => {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() })
    if (error) throw new AuthError('That code is incorrect or has expired.')
    const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    setAal(level)
    return completeLogin()
  }, [completeLogin])

  const signOut = useCallback(async () => { await supabase.auth.signOut() }, [])

  // Always answer the same way so nobody can discover which emails have accounts.
  const sendReset = useCallback(async (email) => {
    await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` })
  }, [])

  const value = useMemo(() => ({
    configured: isSupabaseConfigured, session, user: session?.user ?? null, profile, loading,
    isAdmin, needsMfa, recovery, setRecovery,
    signIn, verifyMfa, completeLogin, signOut, sendReset, refreshProfile,
  }), [session, profile, loading, isAdmin, needsMfa, recovery, signIn, verifyMfa, completeLogin, signOut, sendReset, refreshProfile])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
