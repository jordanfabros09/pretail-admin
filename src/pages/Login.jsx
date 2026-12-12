import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Mail, LockKeyhole, Eye, EyeOff, Check, ArrowRight, Info, ShieldCheck, AlertCircle, CheckCircle2, KeyRound, ArrowLeft } from 'lucide-react'
import { BrandMark } from '../components/layout/Sidebar'
import { Field, Input } from '../components/ui/Field'
import Button from '../components/ui/Button'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabaseClient'

const ORGS = ['Electronics', 'Clothing', 'Furniture']

export default function Login() {
  const navigate = useNavigate()
  const location = useLocation()
  const { configured, loading: authLoading, session, isAdmin, needsMfa, signIn, verifyMfa, sendReset } = useAuth()

  const [step, setStep] = useState('credentials')          // 'credentials' | 'mfa' | 'forgot'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [remember, setRemember] = useState(true)
  const [code, setCode] = useState('')
  const [factorId, setFactorId] = useState(null)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState(location.state?.notice || '')
  const [loading, setLoading] = useState(false)

  const goNext = () => navigate(location.state?.from && location.state.from !== '/login' ? location.state.from : '/dashboard', { replace: true })

  // Already signed in (e.g. opened /login again) → go to the app. Half-signed-in (password OK, 2FA pending) → ask for the code.
  useEffect(() => {
    if (authLoading || !session) return
    if (isAdmin) goNext()
    else if (needsMfa && step !== 'mfa') {
      supabase.auth.mfa.listFactors().then(({ data }) => { setFactorId(data?.totp?.[0]?.id ?? null); setStep('mfa') })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, session, isAdmin, needsMfa])

  const validate = () => {
    const e = {}
    if (!email.trim()) e.email = 'Enter your email address.'
    else if (!/^\S+@\S+\.\S+$/.test(email.trim())) e.email = 'Enter a valid email address.'
    if (step === 'credentials' && !password) e.password = 'Enter your password.'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const onSubmit = async (ev) => {
    ev.preventDefault()
    setFormError(''); setNotice('')
    if (!validate()) return
    setLoading(true)
    try {
      const result = await signIn(email, password, remember)
      if (result.mfaRequired) { setFactorId(result.factorId); setStep('mfa'); setPassword('') }
      else goNext()
    } catch (err) {
      setFormError(err.message || 'Something went wrong. Please try again.')
    } finally { setLoading(false) }
  }

  const onVerify = async (ev) => {
    ev.preventDefault()
    setFormError('')
    if (!/^\d{6}$/.test(code.trim())) { setErrors({ code: 'Enter the 6-digit code from your authenticator app.' }); return }
    setErrors({}); setLoading(true)
    try { await verifyMfa(factorId, code); goNext() }
    catch (err) { setFormError(err.message); setCode('') }
    finally { setLoading(false) }
  }

  const onForgot = async (ev) => {
    ev.preventDefault()
    setFormError('')
    if (!validate()) return
    setLoading(true)
    try { await sendReset(email) } catch { /* same answer either way */ }
    setLoading(false)
    setStep('credentials')
    setNotice('If that email belongs to an account, we’ve sent a link to reset the password.')
  }

  const heading = step === 'mfa' ? 'Two-factor verification' : step === 'forgot' ? 'Reset your password' : 'Super Admin Portal'
  const blurb = step === 'mfa' ? 'Open your authenticator app and enter the 6-digit code for P Retail Company.'
    : step === 'forgot' ? 'Enter your account email and we’ll send you a reset link.'
    : 'Sign in to manage operations, teams, and performance across your retail organizations.'

  return (
    <div className="flex min-h-full bg-panel text-ink transition-colors">
      {/* Left: authentication */}
      <section className="flex w-full flex-col justify-between px-6 pb-11 pt-[54px] sm:px-12 lg:w-[620px] lg:shrink-0 lg:px-[92px]">
        <div className="flex items-center gap-3">
          <BrandMark size={42} />
          <div className="leading-tight">
            <p className="text-[16px] text-ink">P Retail Company</p>
            <p className="text-[10px] uppercase text-ink-muted">Management Suite</p>
          </div>
        </div>

        <div className="my-10 flex flex-col gap-[22px]">
          <div className="flex flex-col items-start gap-[9px]">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-[9px] py-[5px] text-[10px] font-bold text-success">
              <ShieldCheck size={13} /> SECURE ADMIN ACCESS
            </span>
            <h1 className="text-[36px] leading-tight text-ink">{heading}</h1>
            <p className="text-[14px] leading-[1.55] text-ink-muted">{blurb}</p>
          </div>

          {!configured && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2.5 text-[12px] text-warning">
              <AlertCircle size={15} className="mt-px shrink-0" />
              <span>Supabase isn’t connected. Copy <code>.env.example</code> to <code>.env</code>, add your project URL and key, then restart. See SUPABASE_SETUP.md.</span>
            </div>
          )}
          {notice && (
            <div role="status" className="flex items-start gap-2 rounded-lg border border-success/20 bg-success-soft px-3 py-2.5 text-[12px] text-success">
              <CheckCircle2 size={15} className="mt-px shrink-0" /> <span>{notice}</span>
            </div>
          )}
          {formError && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger/20 bg-danger-soft px-3 py-2.5 text-[12px] text-danger">
              <AlertCircle size={15} className="mt-px shrink-0" /> <span>{formError}</span>
            </div>
          )}

          {step === 'credentials' && (
            <form onSubmit={onSubmit} noValidate className="flex flex-col gap-[15px]">
              <Field label="Email address" htmlFor="email" error={errors.email}>
                <div className="relative">
                  <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
                  <Input id="email" type="email" autoComplete="username" placeholder="name@pretail.co"
                    value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} className="pl-9" />
                </div>
              </Field>
              <Field label="Password" htmlFor="password" error={errors.password}>
                <div className="relative">
                  <LockKeyhole size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
                  <Input id="password" type={show ? 'text' : 'password'} autoComplete="current-password"
                    value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password}
                    className="h-11 border-line-strong pl-9 pr-10" />
                  <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink">
                    {show ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </Field>
              <div className="flex items-center justify-between text-[12px]">
                <label className="flex cursor-pointer items-center gap-2 text-ink-2">
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="peer sr-only" />
                  <span className="flex h-4 w-4 items-center justify-center rounded-[3px] border border-line-strong bg-panel text-panel peer-checked:border-brand peer-checked:bg-brand peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-brand">
                    {remember && <Check size={11} strokeWidth={3} />}
                  </span>
                  Remember me for 30 days
                </label>
                <button type="button" onClick={() => { setStep('forgot'); setFormError(''); setNotice('') }} className="text-brand hover:underline">Forgot password?</button>
              </div>
              <Button type="submit" variant="primary" loading={loading} disabled={!configured} className="h-[46px] w-full text-[14px] font-bold shadow-card">
                Login securely {!loading && <ArrowRight size={16} />}
              </Button>
            </form>
          )}

          {step === 'mfa' && (
            <form onSubmit={onVerify} noValidate className="flex flex-col gap-[15px]">
              <Field label="Authentication code" htmlFor="code" error={errors.code}>
                <div className="relative">
                  <KeyRound size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
                  <Input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456" autoFocus
                    value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} error={errors.code}
                    className="h-11 pl-9 tracking-[0.3em]" />
                </div>
              </Field>
              <Button type="submit" variant="primary" loading={loading} className="h-[46px] w-full text-[14px] font-bold shadow-card">Verify and continue</Button>
              <button type="button" onClick={async () => { await supabase.auth.signOut(); setStep('credentials'); setCode(''); setFormError('') }}
                className="flex items-center justify-center gap-1.5 text-[12px] text-ink-muted hover:text-ink"><ArrowLeft size={13} /> Back to sign in</button>
            </form>
          )}

          {step === 'forgot' && (
            <form onSubmit={onForgot} noValidate className="flex flex-col gap-[15px]">
              <Field label="Email address" htmlFor="reset-email" error={errors.email}>
                <div className="relative">
                  <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
                  <Input id="reset-email" type="email" placeholder="name@pretail.co" value={email}
                    onChange={(e) => setEmail(e.target.value)} error={errors.email} className="pl-9" />
                </div>
              </Field>
              <Button type="submit" variant="primary" loading={loading} disabled={!configured} className="h-[46px] w-full text-[14px] font-bold shadow-card">Send reset link</Button>
              <button type="button" onClick={() => { setStep('credentials'); setErrors({}); setFormError('') }}
                className="flex items-center justify-center gap-1.5 text-[12px] text-ink-muted hover:text-ink"><ArrowLeft size={13} /> Back to sign in</button>
            </form>
          )}

          <div className="flex items-start gap-2.5 rounded-lg border border-line bg-surface p-[13px]">
            <Info size={16} className="mt-px shrink-0 text-brand" />
            <p className="text-[10px] leading-normal text-ink-muted">
              Authorized owners only. Access is encrypted, monitored, and retained in the audit log under our privacy and security policy.
            </p>
          </div>
        </div>

        <div className="flex justify-between text-[10px]">
          <span className="text-ink-faint">© 2026 P Retail Company</span>
          <span className="text-ink-muted">Privacy · Security</span>
        </div>
      </section>

      {/* Right: introduction panel (hidden below 1024px) */}
      <section className="relative hidden flex-1 flex-col justify-between overflow-hidden bg-[#101d32] p-[54px] lg:flex">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-70" style={{ background: 'radial-gradient(ellipse at 82% 18%, rgba(62,115,194,.28), transparent 34%), radial-gradient(ellipse at 12% 88%, rgba(27,120,112,.16), transparent 35%)' }} />
        <div aria-hidden="true" className="pointer-events-none absolute -right-28 top-1/4 h-[460px] w-[460px] rounded-full border border-white/[0.07]" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-12 top-[31%] h-[320px] w-[320px] rounded-full border border-white/[0.07]" />
        <div className="relative inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-3 py-[7px] text-[10px] text-white">
          <span className="h-[7px] w-[7px] rounded-full bg-[#34d399]" /> SUPER ADMIN WORKSPACE
        </div>
        <div className="relative flex max-w-[650px] flex-col gap-6">
          <h2 className="text-[40px] leading-[1.15] text-white">One command center for every retail operation.</h2>
          <p className="max-w-[560px] text-[15px] leading-[1.6] text-[#dce6f5]">
            Monitor sales, protect inventory, support teams, and compare performance across the company.
          </p>
          <div className="grid grid-cols-3 gap-3">
            {ORGS.map((o) => (
              <div key={o} className="rounded-xl border border-white/[0.14] bg-white/[0.07] p-3.5">
                <p className="text-[12px] font-bold text-white">{o}</p>
                <p className="text-[10px] text-[#c7d4e8]">Retail organization</p>
              </div>
            ))}
          </div>
        </div>
        <p className="relative text-[10px] text-[#dce6f5]">256-bit encryption · 24/7 access monitoring</p>
      </section>
    </div>
  )
}
