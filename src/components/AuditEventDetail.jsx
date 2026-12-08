import { useState } from 'react'
import { X, ShieldCheck, ShieldAlert, CheckCheck } from 'lucide-react'
import Card from './ui/Card'
import Badge from './ui/Badge'
import Button from './ui/Button'
import { Input } from './ui/Field'
import { Spinner } from './ui/States'
import { useToast } from './ui/Toast'
import useQuery from '../hooks/useQuery'
import { supabase } from '../lib/supabaseClient'
import { dbMessage, unwrap } from '../lib/db'
import { describeDevice, formatDateTime } from '../lib/format'

const short = (v) => { const s = typeof v === 'object' ? JSON.stringify(v) : String(v); return s.length > 48 ? `${s.slice(0, 45)}…` : s }

// One-line summary of what changed, from the details saved with the event.
export function summarizeChange(e) {
  const d = e.details ?? {}
  if (d.changes && typeof d.changes === 'object') {
    const parts = Object.entries(d.changes).slice(0, 3).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${short(v?.from)} → ${short(v?.to)}`)
    const more = Object.keys(d.changes).length - 3
    return parts.join('; ') + (more > 0 ? `; +${more} more` : '')
  }
  if (d.before !== undefined && d.after !== undefined) return `Stock ${d.before} → ${d.after}${d.reason ? ` (${d.reason})` : ''}`
  if (d.total !== undefined) return `Total ${d.total}${d.status ? ` · ${d.status}` : ''}`
  if (d.record) return 'New record created'
  return Object.keys(d).length ? 'See details below' : '—'
}

export const eventCode = (e) => `LOG-${String(e.seq).padStart(6, '0')}`

export default function AuditEventDetail({ event, onClose, onReviewed }) {
  const toast = useToast()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const verify = useQuery(async () => unwrap(await supabase.rpc('verify_log_event', { p_id: event.id })), [event.id])

  const review = async () => {
    setBusy(true)
    try {
      unwrap(await supabase.rpc('review_log', { p_log: event.id, p_note: note.trim() || null }))
      toast.success('Marked as reviewed', `${eventCode(event)} was reviewed and recorded in the audit log.`)
      onReviewed?.()
    } catch (e) { toast.error('Couldn’t save the review', dbMessage(e)) }
    finally { setBusy(false) }
  }

  const fields = [
    ['Actor', `${event.actor_name ?? 'System'}${event.actor_role ? ` · ${event.actor_role.replace('_', ' ')}` : ''}`],
    ['Action', event.action],
    ['Object', [event.entity_type, event.entity_id].filter(Boolean).join(' · ') || '—'],
    ['Change', summarizeChange(event)],
    ['Source', [event.ip_address, describeDevice(event.user_agent)].filter(Boolean).join(' · ') || '—'],
    ['Organization', event.organization_name ?? 'Company-wide'],
  ]
  return (
    <Card className="flex flex-col gap-4 p-5" aria-label="Audit event detail">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="text-[15px] font-bold text-ink">Audit event detail</h3><p className="text-[11px] text-ink-muted">{eventCode(event)} · {formatDateTime(event.created_at)} · tamper-evident record</p></div>
        <div className="flex items-center gap-2">
          {verify.loading ? <Badge>Checking…</Badge> : verify.error ? <Badge tone="warning">Check unavailable</Badge> : verify.data?.ok
            ? <Badge tone="success"><ShieldCheck size={12} className="mr-1" />Verified</Badge>
            : <Badge tone="danger"><ShieldAlert size={12} className="mr-1" />Integrity check failed</Badge>}
          <button onClick={onClose} aria-label="Close event details" className="rounded-md p-1.5 text-ink-faint hover:bg-surface hover:text-ink"><X size={16} /></button>
        </div>
      </div>
      <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(([k, v]) => (<div key={k} className="rounded-lg bg-surface px-3 py-2"><dt className="text-[10px] text-ink-muted">{k}</dt><dd className="break-words text-[12px] font-bold text-ink">{v}</dd></div>))}
      </dl>

      {(event.needs_review || event.reviewed_at) && (
        <div className="rounded-lg border border-line p-3">
          {event.reviewed_at ? (
            <p className="flex items-center gap-2 text-[12px] text-ink-2"><CheckCheck size={14} className="text-success" />Reviewed by <b>{event.reviewed_name ?? 'a Super Admin'}</b> on {formatDateTime(event.reviewed_at)}{event.review_note ? ` — “${event.review_note}”` : ''}</p>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[220px] flex-1"><label htmlFor="rv-note" className="field-label">This {event.status} event needs review. Add a note (optional)</label>
                <Input id="rv-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Confirmed with the customer" /></div>
              <Button variant="primary" icon={CheckCheck} loading={busy} onClick={review}>Mark as reviewed</Button>
            </div>)}
        </div>)}

      <details className="text-[11px] text-ink-muted">
        <summary className="cursor-pointer select-none hover:text-ink">Technical details</summary>
        <pre className="mt-2 max-h-56 overflow-auto rounded-lg bg-surface p-3 text-[10px] text-ink-2">{JSON.stringify({ id: event.id, details: event.details, fingerprint: event.row_hash, previous_fingerprint: event.prev_hash }, null, 2)}</pre>
      </details>
    </Card>
  )
}
