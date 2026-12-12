import { Link } from 'react-router-dom'
import { Menu, Search } from 'lucide-react'
import NotificationBell from '../NotificationBell'
import { useSettings } from '../../context/SettingsContext'
import { ROLE_LABELS } from '../../lib/format'

export function initials(name = '') {
  return name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?'
}

/** White 76px top bar: page title on the left, search + bell + signed-in user on the right. */
export default function Topbar({ title, profile, onMenu }) {
  const { settings } = useSettings()
  const name = profile?.full_name || profile?.email || 'Super Admin'
  return (
    <header className="flex h-[76px] shrink-0 items-center justify-between gap-3 sticky top-0 z-20 border-b border-line bg-white/90 px-4 backdrop-blur sm:px-7">
      <div className="flex min-w-0 items-center gap-3">
        <button onClick={onMenu} aria-label="Open menu" className="rounded-md p-1.5 text-ink-2 hover:bg-surface lg:hidden"><Menu size={20} /></button>
        <div className="min-w-0 leading-tight">
          <p className="hidden truncate text-[10px] uppercase text-ink-faint sm:block">{settings.company_name} / Super Admin</p>
          <p className="truncate text-[19px] text-ink">{title}</p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {/* Global search UI is in place; it is wired to real data in a later stage. */}
        <label className="relative hidden h-[38px] w-[250px] items-center gap-2 rounded-lg border border-line bg-surface px-3 md:flex">
          <Search size={16} className="text-ink-2" />
          <input placeholder="Search records, IDs, people…" aria-label="Global search"
            className="min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:text-ink-faint" />
          <span className="text-[10px] text-ink-faint">⌘K</span>
        </label>
        <NotificationBell />
        <Link to="/profile" className="flex items-center gap-2.5 rounded-lg p-1 hover:bg-surface" aria-label="Open my profile">
          {profile?.avatar_url
            ? <img src={profile.avatar_url} alt="" className="h-[34px] w-[34px] rounded-full object-cover" />
            : <div className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-brand-soft text-[11px] font-bold text-brand-dark">{initials(name)}</div>}
          <div className="hidden leading-tight sm:block">
            <p className="text-[12px] text-ink">{name}</p>
            <p className="text-[10px] text-ink-muted">{ROLE_LABELS[profile?.role] ?? ''}</p>
          </div>
        </Link>
      </div>
    </header>
  )
}
