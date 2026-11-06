import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LockKeyhole, Check, Circle, AlertCircle } from 'lucide-react'
import { BrandMark } from '../components/layout/Sidebar'
import { Field, Input } from '../components/ui/Field'
import Button from '../components/ui/Button'
import { Spinner } from '../components/ui/States'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabaseClient'
import { PASSWORD_RULES, unmetPasswordRules } from '../lib/password'

// Opened from the link in the "reset password" email. Supabase signs the person in briefly so they can set a new password.
export default function ResetPassword() {
  const navigate = useNavigate()
  const { loading, session, setRecovery } = useAuth()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const onSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (unmetPasswordRules(password).length) return setError('Your password doesn’t meet all the requirements below.')
    if (password !== confirm) return setError('The two passwords don’t match.')
    setSaving(true)
    const { error: err } = await supabase.auth.updateUser({ password })
    if (err) { setSaving(false); return setError(err.message.includes('same') ? 'Choose a password you haven’t used before.' : 'Couldn’t update the password. The link may have expired – request a new one.') }
    await supabase.auth.signOut()
    setRecovery(false)
    navigate('/login', { replace: true, state: { notice: 'Password updated. Please sign in with your new password.' } })
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md rounded-card border border-line bg-white p-7 shadow-card">
        <div className="mb-5 flex items-center gap-3"><BrandMark size={38} /><p className="text-[15px] text-ink">P Retail Company</p></div>
        {loading ? <Spinner /> : !session ? (
          <div className="flex flex-col gap-3">
            <h1 className="text-[20px] text-ink">This link is invalid or has expired</h1>
            <p className="text-[13px] text-ink-muted">Request a new reset link from the sign-in page.</p>
            <Button variant="primary" onClick={() => navigate('/login')}>Back to sign in</Button>
          </div>
        ) : (
          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
            <div>
              <h1 className="text-[20px] text-ink">Choose a new password</h1>
              <p className="text-[13px] text-ink-muted">You’ll be asked to sign in again afterwards.</p>
            </div>
            {error && <div role="alert" className="flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2.5 text-[12px] text-danger"><AlertCircle size={15} className="mt-px shrink-0" />{error}</div>}
            <Field label="New password" htmlFor="np">
              <div className="relative"><LockKeyhole size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
                <Input id="np" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="pl-9" /></div>
            </Field>
            <Field label="Confirm new password" htmlFor="cp">
              <Input id="cp" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </Field>
            <ul className="grid grid-cols-2 gap-1 text-[11px]">
              {PASSWORD_RULES.map((r) => { const ok = r.test(password); return (
                <li key={r.id} className={ok ? 'flex items-center gap-1.5 text-success' : 'flex items-center gap-1.5 text-ink-muted'}>
                  {ok ? <Check size={12} /> : <Circle size={10} />} {r.label}</li>) })}
            </ul>
            <Button type="submit" variant="primary" loading={saving} className="h-11">Update password</Button>
          </form>
        )}
      </div>
    </div>
  )
}
