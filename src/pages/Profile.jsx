import { useEffect, useRef, useState } from 'react'
import { Camera, Save, Pencil, ShieldCheck, KeyRound, Smartphone, Monitor, LogOut, CheckCircle2 } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Card, { CardHeader } from '../components/ui/Card'
import Button from '../components/ui/Button'
import Badge from '../components/ui/Badge'
import { Field, Input } from '../components/ui/Field'
import { Spinner } from '../components/ui/States'
import { initials } from '../components/layout/Topbar'
import TwoFactorModal from '../components/TwoFactorModal'
import ChangePasswordModal from '../components/ChangePasswordModal'
import { useToast } from '../components/ui/Toast'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabaseClient'
import { describeDevice, formatDate, formatDateTime, isMobileUA, ROLE_LABELS } from '../lib/format'

const MAX_PHOTO = 2 * 1024 * 1024
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp']

export default function Profile() {
  const toast = useToast()
  const { profile, refreshProfile } = useAuth()
  const fileRef = useRef(null)

  const [first, setFirst] = useState('')
  const [last, setLast] = useState('')
  const [phone, setPhone] = useState('')
  const [editing, setEditing] = useState(false)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)
  const [tfaOpen, setTfaOpen] = useState(false)
  const [tfaOn, setTfaOn] = useState(null)
  const [logins, setLogins] = useState(null)

  const fillForm = () => {
    const parts = (profile?.full_name || '').trim().split(/\s+/)
    setFirst(parts[0] || ''); setLast(parts.slice(1).join(' ')); setPhone(profile?.phone || '')
  }
  useEffect(() => { if (profile) fillForm() }, [profile]) // eslint-disable-line react-hooks/exhaustive-deps

  const loadSecurity = async () => {
    const [{ data: f }, { data: l }] = await Promise.all([
      supabase.auth.mfa.listFactors(),
      supabase.from('activity_logs').select('id, created_at, user_agent, ip_address')
        .eq('actor_id', profile.id).eq('module', 'Authentication').eq('action', 'Signed in')
        .order('created_at', { ascending: false }).limit(5),
    ])
    setTfaOn((f?.totp?.length ?? 0) > 0)
    setLogins(l ?? [])
  }
  useEffect(() => { if (profile?.id) loadSecurity() }, [profile?.id])   // eslint-disable-line react-hooks/exhaustive-deps

  if (!profile) return <Spinner />

  const dirty = editing && (`${first} ${last}`.trim() !== (profile.full_name || '') || phone.trim() !== (profile.phone || ''))

  const save = async () => {
    const e = {}
    if (first.trim().length < 1) e.first = 'Enter your first name.'
    if (phone && !/^[+()\d\s-]{7,20}$/.test(phone.trim())) e.phone = 'Enter a valid phone number.'
    setErrors(e)
    if (Object.keys(e).length) return
    setSaving(true)
    const { error } = await supabase.from('profiles')
      .update({ full_name: `${first.trim()} ${last.trim()}`.trim(), phone: phone.trim() || null }).eq('id', profile.id)
    setSaving(false)
    if (error) return toast.error('Couldn’t save your profile', error.message)
    await refreshProfile()
    setEditing(false)
    toast.success('Profile saved', 'Your details were updated.')
  }

  const uploadPhoto = async (ev) => {
    const file = ev.target.files?.[0]
    ev.target.value = ''
    if (!file) return
    if (!PHOTO_TYPES.includes(file.type)) return toast.error('Unsupported file', 'Use a PNG, JPG or WebP image.')
    if (file.size > MAX_PHOTO) return toast.error('File too large', 'The photo must be 2 MB or smaller.')
    setUploading(true)
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
    const path = `${profile.id}/avatar.${ext}`
    const { error: upErr } = await supabase.storage.from('avatars').upload(path, file, { upsert: true, contentType: file.type })
    if (upErr) { setUploading(false); return toast.error('Upload failed', upErr.message) }
    const { data } = supabase.storage.from('avatars').getPublicUrl(path)
    const { error } = await supabase.from('profiles').update({ avatar_url: `${data.publicUrl}?v=${Date.now()}` }).eq('id', profile.id)
    setUploading(false)
    if (error) return toast.error('Couldn’t save the photo', error.message)
    await refreshProfile()
    toast.success('Profile photo updated')
  }

  const signOutOthers = async () => {
    const { error } = await supabase.auth.signOut({ scope: 'others' })
    if (error) return toast.error('Couldn’t sign out other sessions', error.message)
    supabase.rpc('log_activity', { p_action: 'Signed out all other sessions', p_module: 'Authentication' })
    toast.success('Other sessions signed out', 'Only this device is signed in now.')
  }

  const name = profile.full_name || profile.email
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone

  return (
    <>
      <PageHeader crumb="Account / Profile" title="Super Admin profile"
        description="Manage your identity, authentication settings, and recent account access."
        actions={<Button variant="primary" icon={Save} onClick={save} loading={saving} disabled={!dirty}>Save profile</Button>} />

      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        {/* Left column */}
        <div className="flex flex-col gap-4">
          <Card className="flex flex-col items-center gap-3 p-5">
            {profile.avatar_url
              ? <img src={profile.avatar_url} alt={`${name}’s photo`} className="h-[110px] w-[110px] rounded-full object-cover" />
              : <div className="flex h-[110px] w-[110px] items-center justify-center rounded-full bg-brand-soft text-[34px] font-bold text-brand-dark">{initials(name)}</div>}
            <h2 className="text-[19px] text-ink">{name}</h2>
            <Badge tone="violet">{ROLE_LABELS[profile.role]}</Badge>
            <p className="text-[12px] text-ink-muted">{profile.email}</p>
            <dl className="mt-1 w-full divide-y divide-line border-t border-line text-[11px]">
              {[['Account ID', profile.staff_code], ['Phone', profile.phone || '—'], ['Time zone', tz], ['Member since', formatDate(profile.created_at)]].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 py-2"><dt className="text-ink-muted">{k}</dt><dd className="text-right text-ink">{v}</dd></div>
              ))}
            </dl>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={uploadPhoto} />
            <Button icon={Camera} loading={uploading} onClick={() => fileRef.current?.click()} className="w-full">Change profile photo</Button>
          </Card>
          <Card className="flex flex-col gap-3 p-5">
            <h3 className="text-[15px] font-bold text-ink">Account status</h3>
            <div className="flex items-center justify-between text-[12px]">
              <span className="flex items-center gap-2 text-ink"><CheckCircle2 size={15} className="text-success" /> {profile.is_active ? 'Active & verified' : 'Deactivated'}</span>
              <Badge tone="success">Full access</Badge>
            </div>
            <p className="text-[11px] text-ink-muted">Owner access to all organizations and system settings.</p>
          </Card>
        </div>

        {/* Right column */}
        <div className="flex flex-col gap-4">
          <Card className="p-5">
            <CardHeader title="Personal information" subtitle="Visible to managers in your company directory"
              action={<Button icon={Pencil} onClick={() => { if (editing) fillForm(); setEditing(!editing); setErrors({}) }}>{editing ? 'Cancel' : 'Edit'}</Button>} />
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Field label="First name" htmlFor="fn" error={errors.first}><Input id="fn" value={first} disabled={!editing} onChange={(e) => setFirst(e.target.value)} error={errors.first} /></Field>
              <Field label="Last name" htmlFor="ln"><Input id="ln" value={last} disabled={!editing} onChange={(e) => setLast(e.target.value)} /></Field>
              <Field label="Email address" htmlFor="em"><Input id="em" value={profile.email} disabled readOnly /></Field>
              <Field label="Phone number" htmlFor="ph" error={errors.phone}><Input id="ph" value={phone} disabled={!editing} onChange={(e) => setPhone(e.target.value)} error={errors.phone} placeholder="+1 312 555 0148" /></Field>
            </div>
            <p className="mt-2 text-[11px] text-ink-faint">To change your email address, contact the system administrator.</p>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="flex flex-col gap-3 p-5">
              <div><h3 className="text-[15px] font-bold text-ink">Password</h3><p className="text-[11px] text-ink-muted">Use 12+ characters with an uppercase letter, number and symbol.</p></div>
              <div className="flex items-center gap-2 rounded-lg bg-success-soft px-3 py-2 text-[11px] text-success"><ShieldCheck size={14} /> Passwords are stored encrypted and never visible to anyone</div>
              <Button variant="primary" icon={KeyRound} onClick={() => setPwOpen(true)} className="self-start">Change password</Button>
            </Card>
            <Card className="flex flex-col gap-3 p-5">
              <div><h3 className="text-[15px] font-bold text-ink">Security settings</h3><p className="text-[11px] text-ink-muted">Protect your Super Admin account</p></div>
              <div className="flex items-center justify-between gap-2">
                <div><p className="text-[12px] text-ink">Two-factor authentication</p><p className="text-[10px] text-ink-muted">Authenticator app (TOTP)</p></div>
                {tfaOn === null ? <Badge>…</Badge> : <Badge tone={tfaOn ? 'success' : 'warning'}>{tfaOn ? 'Enabled' : 'Not enabled'}</Badge>}
              </div>
              <Button icon={Smartphone} onClick={() => setTfaOpen(true)} className="self-start">Manage 2FA</Button>
            </Card>
          </div>

          <Card className="p-5">
            <CardHeader title="Recent login activity" subtitle="Unfamiliar access can be reported to your administrator"
              action={<Button icon={LogOut} onClick={signOutOthers}>Sign out other sessions</Button>} />
            <ul className="mt-3">
              {logins === null && <Spinner />}
              {logins?.length === 0 && <li className="py-6 text-center text-[12px] text-ink-muted">No sign-ins recorded yet.</li>}
              {logins?.map((l, i) => (
                <li key={l.id} className="flex items-center gap-3 border-b border-line py-3 last:border-0">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface text-ink-muted">{isMobileUA(l.user_agent) ? <Smartphone size={15} /> : <Monitor size={15} />}</div>
                  <div className="min-w-0 flex-1"><p className="text-[12px] text-ink">{i === 0 ? 'Latest sign-in' : 'Previous sign-in'}</p>
                    <p className="truncate text-[10px] text-ink-muted">{describeDevice(l.user_agent)}{l.ip_address ? ` · ${l.ip_address}` : ''}</p></div>
                  <span className="hidden text-[10px] text-ink-faint sm:block">{formatDateTime(l.created_at)}</span>
                  <Badge tone={i === 0 ? 'info' : 'success'}>{i === 0 ? 'Latest' : 'Successful'}</Badge>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />
      <TwoFactorModal open={tfaOpen} onClose={() => setTfaOpen(false)} onChanged={loadSecurity} />
    </>
  )
}
