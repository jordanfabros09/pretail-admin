import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, Package, CreditCard, ShieldAlert, CheckCircle2 } from 'lucide-react'
import { supabase } from '../lib/supabaseClient'
import { useSettings } from '../context/SettingsContext'
import { num } from '../lib/format'

// The bell shows live alerts, limited to the kinds switched on in System Settings → Notifications.
export default function NotificationBell() {
  const { settings } = useSettings()
  const [open, setOpen] = useState(false)
  const [counts, setCounts] = useState({ stock: 0, pending: 0, exceptions: 0, review: 0 })
  const ref = useRef(null)

  const load = useCallback(async () => {
    const head = (q) => q.then((r) => (r.error ? 0 : r.count ?? 0))
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString()
    const [stock, pending, exceptions, review] = await Promise.all([
      settings.notify_low_stock ? head(supabase.from('v_products').select('id', { count: 'exact', head: true }).eq('is_active', true).in('stock_status', ['low_stock', 'out_of_stock'])) : 0,
      settings.notify_txn_exceptions ? head(supabase.from('transactions').select('id', { count: 'exact', head: true }).eq('status', 'pending')) : 0,
      settings.notify_txn_exceptions ? head(supabase.from('transactions').select('id', { count: 'exact', head: true }).in('status', ['refunded', 'cancelled']).gte('occurred_at', weekAgo)) : 0,
      settings.notify_security_alerts ? head(supabase.from('v_activity_logs').select('id', { count: 'exact', head: true }).eq('needs_review', true)) : 0,
    ])
    setCounts({ stock, pending, exceptions, review })
  }, [settings.notify_low_stock, settings.notify_txn_exceptions, settings.notify_security_alerts])

  useEffect(() => { load(); const t = setInterval(load, 5 * 60 * 1000); return () => clearInterval(t) }, [load])
  useEffect(() => {
    if (!open) return
    load()
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open, load])

  const items = [
    counts.stock > 0 && { to: '/inventory', icon: Package, text: `${num(counts.stock)} product${counts.stock === 1 ? '' : 's'} low or out of stock` },
    counts.pending > 0 && { to: '/transactions?status=pending', icon: CreditCard, text: `${num(counts.pending)} pending transaction${counts.pending === 1 ? '' : 's'}` },
    counts.exceptions > 0 && { to: '/transactions?status=refunded', icon: CreditCard, text: `${num(counts.exceptions)} refunded or cancelled in the last 7 days` },
    counts.review > 0 && { to: '/logs?review=1', icon: ShieldAlert, text: `${num(counts.review)} audit event${counts.review === 1 ? ' needs' : 's need'} review` },
  ].filter(Boolean)
  const total = counts.stock + counts.pending + counts.review

  return (
    <div ref={ref} className="relative">
      <button aria-label={total ? `Notifications (${total} need attention)` : 'Notifications'} aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="relative flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-line hover:bg-surface">
        <Bell size={16} className="text-ink-2" />
        {total > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold text-white">{total > 99 ? '99+' : total}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="absolute right-0 top-full z-30 mt-2 w-80 rounded-card border border-line bg-white shadow-modal">
          <p className="border-b border-line px-4 py-3 text-[13px] font-bold text-ink">Notifications</p>
          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center"><CheckCircle2 size={20} className="text-success" /><p className="text-[12px] text-ink">You’re all caught up</p>
              <p className="text-[10px] text-ink-muted">Alert types can be changed in System Settings.</p></div>
          ) : (
            <ul className="py-1">{items.map((i) => (
              <li key={i.to}><Link to={i.to} onClick={() => setOpen(false)} className="flex items-center gap-3 px-4 py-2.5 text-[12px] text-ink-2 hover:bg-surface">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-warning-soft text-warning"><i.icon size={14} /></span>{i.text}</Link></li>))}</ul>
          )}
          <Link to="/settings" onClick={() => setOpen(false)} className="block border-t border-line px-4 py-2.5 text-[11px] text-brand hover:underline">Notification settings</Link>
        </div>
      )}
    </div>
  )
}
