import { Link } from 'react-router-dom'
import { Menu } from 'lucide-react'
import NotificationBell from '../NotificationBell'
import ThemeModeMenu from './ThemeModeMenu'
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
    <header className="sticky top-0 z-20 flex h-[72px] shrink-0 items-center justify-between gap-3 border-b border-line bg-panel/90 px-4 backdrop-blur-xl sm:px-7">
      <div className="flex min-w-0 items-center gap-3">
        <button onClick={onMenu} aria-label="Open menu" className="rounded-md p-1.5 text-ink-2 hover:bg-surface lg:hidden"><Menu size={20} /></button>
        <div className="min-w-0 leading-tight">
          <p className="hidden truncate text-[10px] uppercase text-ink-faint sm:block">{settings.company_name} / Super Admin</p>
          <p className="truncate text-[19px] text-ink">{title}</p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <ThemeModeMenu />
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
