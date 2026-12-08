import { Link, useLocation } from 'react-router-dom'
import { ShieldAlert, KeyRound } from 'lucide-react'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import { useSettings } from '../context/SettingsContext'
import useQuery from '../hooks/useQuery'

// Reminders driven by System Settings → Security (two-factor required, password age).
export default function SecurityBanners() {
  const { profile } = useAuth()
  const { settings } = useSettings()
  const { pathname } = useLocation()

  const factors = useQuery(async () => (settings.require_2fa ? (await supabase.auth.mfa.listFactors()).data?.totp?.length ?? 0 : 1), [settings.require_2fa, pathname])
  const pwAge = useQuery(async () => {
    if (!profile?.id || !settings.password_expiry_days) return null
    const { data } = await supabase.from('activity_logs').select('created_at').eq('actor_id', profile.id).eq('action', 'Changed account password').order('created_at', { ascending: false }).limit(1)
    const since = data?.[0]?.created_at ?? profile.created_at
    return since ? Math.floor((Date.now() - new Date(since).getTime()) / 86400000) : null
  }, [profile?.id, settings.password_expiry_days, pathname])

  const onProfile = pathname.startsWith('/profile')
  const need2fa = settings.require_2fa && factors.data === 0 && !onProfile
  const days = pwAge.data
  const oldPassword = settings.password_expiry_days > 0 && days !== null && days >= settings.password_expiry_days && !onProfile
  if (!need2fa && !oldPassword) return null
  return (
    <div className="flex flex-col gap-2 px-4 pt-4 sm:px-7">
      {need2fa && (
        <div role="alert" className="flex items-center gap-3 rounded-lg border border-warning/30 bg-warning-soft px-4 py-2.5 text-[12px] text-warning">
          <ShieldAlert size={16} className="shrink-0" /><span className="flex-1">Two-factor authentication is required by your security settings, but it isn’t turned on for your account.</span>
          <Link to="/profile" className="shrink-0 font-bold underline">Set it up</Link></div>)}
      {oldPassword && (
        <div role="alert" className="flex items-center gap-3 rounded-lg border border-warning/30 bg-warning-soft px-4 py-2.5 text-[12px] text-warning">
          <KeyRound size={16} className="shrink-0" /><span className="flex-1">Your password is {days} days old. Your policy asks for a change every {settings.password_expiry_days} days.</span>
          <Link to="/profile" className="shrink-0 font-bold underline">Change password</Link></div>)}
    </div>
  )
}
