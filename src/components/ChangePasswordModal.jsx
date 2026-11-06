import { useState } from 'react'
import { KeyRound, Check, Circle } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { Field, Input } from './ui/Field'
import { supabase } from '../lib/supabaseClient'
import { useToast } from './ui/Toast'
import { PASSWORD_RULES, unmetPasswordRules } from '../lib/password'

export default function ChangePasswordModal({ open, onClose, onChanged }) {
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [nonce, setNonce] = useState('')
  const [needNonce, setNeedNonce] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const reset = () => { setPassword(''); setConfirm(''); setNonce(''); setNeedNonce(false); setError('') }
  const close = () => { reset(); onClose() }

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (unmetPasswordRules(password).length) return setError('Your new password doesn’t meet all the requirements.')
    if (password !== confirm) return setError('The two passwords don’t match.')
    setBusy(true)
    const { error: err } = await supabase.auth.updateUser(needNonce ? { password, nonce: nonce.trim() } : { password })
    if (err) {
      setBusy(false)
      if (/reauthenticat/i.test(err.message)) {          // Supabase asks us to confirm it's really you
        await supabase.auth.reauthenticate()
        setNeedNonce(true)
        return setError('For your security we emailed you a verification code. Enter it below.')
      }
      if (/same/i.test(err.message)) return setError('Choose a password you haven’t used before.')
      return setError(needNonce ? 'That verification code is incorrect or expired.' : 'Couldn’t change the password. Please try again.')
    }
    setBusy(false)
    supabase.rpc('log_activity', { p_action: 'Changed account password', p_module: 'Authentication' })
    toast.success('Password changed', 'Use your new password next time you sign in.')
    onChanged?.(); close()
  }

  return (
    <Modal open={open} onClose={close} icon={KeyRound} title="Change password" description="Choose a strong password you don’t use anywhere else." width="max-w-md"
      footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Update password</Button></>}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        {error && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger">{error}</p>}
        <Field label="New password" htmlFor="pw1"><Input id="pw1" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Field label="Confirm new password" htmlFor="pw2"><Input id="pw2" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
        {needNonce && <Field label="Verification code from your email" htmlFor="pw3"><Input id="pw3" value={nonce} onChange={(e) => setNonce(e.target.value)} /></Field>}
        <ul className="grid grid-cols-2 gap-1 text-[11px]">
          {PASSWORD_RULES.map((r) => { const ok = r.test(password); return (
            <li key={r.id} className={ok ? 'flex items-center gap-1.5 text-success' : 'flex items-center gap-1.5 text-ink-muted'}>
              {ok ? <Check size={12} /> : <Circle size={10} />} {r.label}</li>) })}
        </ul>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  )
}
