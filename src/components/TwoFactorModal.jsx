import { useEffect, useState } from 'react'
import { Smartphone, ShieldCheck, ShieldOff } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { Field, Input } from './ui/Field'
import { Spinner } from './ui/States'
import { supabase } from '../lib/supabaseClient'
import { useToast } from './ui/Toast'

/**
 * Manage two-factor authentication (authenticator app / TOTP).
 * Once enabled, the database requires the 6-digit step before it treats you as Super Admin.
 */
export default function TwoFactorModal({ open, onClose, onChanged }) {
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [factor, setFactor] = useState(null)        // verified factor, if any
  const [enroll, setEnroll] = useState(null)        // { id, qr, secret } while setting up
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = async () => {
    setLoading(true); setError('')
    const { data, error: e } = await supabase.auth.mfa.listFactors()
    if (e) setError('Couldn’t load your two-factor settings.')
    setFactor(data?.totp?.[0] ?? null)
    setLoading(false)
  }
  useEffect(() => { if (open) { setEnroll(null); setCode(''); load() } }, [open])

  const start = async () => {
    setBusy(true); setError('')
    // remove abandoned, unverified set-ups first so enrolment never collides with an old one
    const { data: all } = await supabase.auth.mfa.listFactors()
    for (const f of all?.all ?? []) if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id })
    const { data, error: e } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` })
    setBusy(false)
    if (e) return setError('Couldn’t start set-up. Please try again.')
    setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
  }

  const verify = async (ev) => {
    ev.preventDefault()
    if (!/^\d{6}$/.test(code)) return setError('Enter the 6-digit code shown in your authenticator app.')
    setBusy(true); setError('')
    const { error: e } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.id, code })
    setBusy(false)
    if (e) return setError('That code is incorrect or has expired. Try the next one.')
    toast.success('Two-factor authentication enabled', 'You’ll be asked for a code each time you sign in.')
    supabase.rpc('log_activity', { p_action: 'Enabled two-factor authentication', p_module: 'Authentication' })
    setEnroll(null); setCode(''); onChanged?.(); load()
  }

  const disable = async () => {
    setBusy(true); setError('')
    const { error: e } = await supabase.auth.mfa.unenroll({ factorId: factor.id })
    setBusy(false)
    if (e) return setError('Couldn’t turn off two-factor authentication. Sign out, sign in again with your code, then retry.')
    toast.info('Two-factor authentication turned off')
    supabase.rpc('log_activity', { p_action: 'Disabled two-factor authentication', p_module: 'Authentication', p_status: 'warning' })
    onChanged?.(); load()
  }

  return (
    <Modal open={open} onClose={onClose} icon={Smartphone} title="Two-factor authentication"
      description="Protect your Super Admin account with a code from an authenticator app." width="max-w-md"
      footer={<Button onClick={onClose}>Close</Button>}>
      {loading ? <Spinner /> : (
        <div className="flex flex-col gap-4">
          {error && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger">{error}</p>}

          {enroll ? (
            <form onSubmit={verify} className="flex flex-col gap-3">
              <p className="text-[12px] text-ink-2">1. Scan this QR code with Google Authenticator, 1Password, Authy or similar.</p>
              <img src={enroll.qr} alt="QR code for your authenticator app" className="mx-auto h-40 w-40 rounded-lg border border-line p-2" />
              <p className="text-[11px] text-ink-muted">Can’t scan? Enter this key manually: <code className="select-all break-all rounded bg-surface px-1.5 py-0.5 text-ink">{enroll.secret}</code></p>
              <Field label="2. Enter the 6-digit code" htmlFor="tfa">
                <Input id="tfa" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className="tracking-[0.3em]" />
              </Field>
              <div className="flex gap-2">
                <Button type="submit" variant="primary" loading={busy}>Turn on</Button>
                <Button type="button" onClick={() => setEnroll(null)}>Cancel</Button>
              </div>
            </form>
          ) : factor ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2 rounded-lg bg-success-soft px-3 py-2.5 text-[12px] text-success"><ShieldCheck size={15} /> Two-factor authentication is on.</div>
              <p className="text-[12px] text-ink-muted">Turning it off makes your account easier to break into. Only do this if you’ve lost your device and plan to set it up again.</p>
              <Button variant="danger" icon={ShieldOff} loading={busy} onClick={disable} className="self-start">Turn off 2FA</Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-[12px] text-ink-muted">Two-factor authentication is currently <b>off</b>. We strongly recommend turning it on.</p>
              <Button variant="primary" loading={busy} onClick={start} className="self-start">Set up 2FA</Button>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
