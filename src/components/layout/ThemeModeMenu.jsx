import { useState } from 'react'
import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from '../../context/ThemeContext'
import { cn } from '../../lib/cn'

const MODES = [
  { id: 'light', label: 'Light', description: 'Bright workspace', Icon: Sun },
  { id: 'dark', label: 'Dark', description: 'Low-light workspace', Icon: Moon },
  { id: 'system', label: 'System', description: 'Follow your device', Icon: Monitor },
]

export default function ThemeModeMenu() {
  const [open, setOpen] = useState(false)
  const { theme, resolvedTheme, setTheme } = useTheme()
  const CurrentIcon = resolvedTheme === 'dark' ? Moon : Sun
  return (
    <div className="relative">
      <button type="button" aria-label="Choose appearance" aria-haspopup="menu" aria-expanded={open}
        title={`Appearance: ${theme}`} onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false) }}
        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-panel text-ink-2 transition-colors hover:bg-surface hover:text-ink">
        <CurrentIcon size={16} />
      </button>
      {open && (
        <>
          <button type="button" aria-label="Close appearance menu" className="fixed inset-0 z-30 cursor-default" onClick={() => setOpen(false)} />
          <div role="menu" aria-label="Appearance mode" className="absolute right-0 top-full z-40 mt-2 w-56 rounded-xl border border-line bg-panel p-1.5 shadow-modal">
            <p className="px-2.5 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-faint">Appearance</p>
            {MODES.map(({ id, label, description, Icon }) => (
              <button key={id} type="button" role="menuitemradio" aria-checked={theme === id}
                onClick={() => { setTheme(id); setOpen(false) }}
                className={cn('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors', theme === id ? 'bg-brand-soft text-brand' : 'text-ink-2 hover:bg-surface')}>
                <Icon size={16} />
                <span className="min-w-0 flex-1"><span className="block text-[12px] font-semibold">{label}</span><span className="block text-[10px] opacity-70">{description}</span></span>
                {theme === id && <Check size={15} />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
