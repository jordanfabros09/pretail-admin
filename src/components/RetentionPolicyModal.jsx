import { useState } from 'react'
import { Shield, ShieldCheck, ShieldAlert } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { Spinner } from './ui/States'
import useQuery from '../hooks/useQuery'
import { supabase } from '../lib/supabaseClient'
import { dbMessage, unwrap } from '../lib/db'
import { formatDate, num } from '../lib/format'

// Explains how audit records are kept and lets the Super Admin prove nothing has been altered.
export default function RetentionPolicyModal({ open, onClose }) {
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const info = useQuery(async () => (open ? unwrap(await supabase.rpc('verify_audit_chain', { p_limit: 1 })) : null), [open])

  const run = async () => {
    setBusy(true); setError(''); setResult(null)
    try { setResult(unwrap(await supabase.rpc('verify_audit_chain', { p_limit: 50000 }))) } catch (e) { setError(dbMessage(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open={open} onClose={onClose} icon={Shield} title="Retention policy" width="max-w-lg"
      description="How audit records are protected and kept." footer={<Button onClick={onClose}>Close</Button>}>
      <div className="flex flex-col gap-4 text-[12px] text-ink-2">
        <ul className="list-disc space-y-1.5 pl-5">
          <li><b>Kept permanently.</b> Audit entries are never deleted or edited — not by the app, and not by administrators using normal tools.</li>
          <li><b>Tamper-evident.</b> Each entry’s fingerprint includes the one before it. Changing or removing any past entry breaks the chain and is detected below.</li>
          <li><b>Reviewable.</b> Warnings and failures stay flagged until a Super Admin reviews them; the review itself is recorded.</li>
          <li><b>Archivable.</b> Use <i>Export audit log</i> to keep an offline copy for your own records.</li>
        </ul>
        <p className="rounded-lg bg-surface p-3 text-[11px] text-ink-muted">Limit: the chain proves entries weren’t changed afterwards. Someone with full ownership of the database could rebuild it from scratch, so keep your Supabase owner access tightly controlled and export periodic archives.</p>
        {info.loading ? <Spinner /> : info.data && <p className="text-[11px] text-ink-muted">{num(info.data.total)} entries on record since {formatDate(info.data.oldest)}.</p>}
        <div className="flex flex-col gap-2">
          <Button variant="primary" icon={ShieldCheck} loading={busy} onClick={run} className="self-start">Verify integrity now</Button>
          {error && <p role="alert" className="text-danger">{error}</p>}
          {result && (result.ok
            ? <p role="status" className="flex items-center gap-2 rounded-lg bg-success-soft px-3 py-2 text-success"><ShieldCheck size={15} />All {num(result.checked)} entries checked — the chain is intact.</p>
            : <p role="alert" className="flex items-center gap-2 rounded-lg bg-danger-soft px-3 py-2 text-danger"><ShieldAlert size={15} />Mismatch found at entry #{result.first_bad_seq}. Records may have been altered — investigate immediately.</p>)}
        </div>
      </div>
    </Modal>
  )
}
