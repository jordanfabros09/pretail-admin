import { cn } from '../../lib/cn'

// Pill tab bar from the Figma organization page.
export default function Tabs({ tabs, value, onChange }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto rounded-card border border-line bg-panel p-1.5 shadow-card">
      {tabs.map((t) => (
        <button key={t} role="tab" aria-selected={value === t} onClick={() => onChange(t)}
          className={cn('h-9 min-w-[96px] flex-1 whitespace-nowrap rounded-[9px] px-3 text-[11px] font-medium transition-colors',
            value === t ? 'bg-brand-soft font-bold text-brand shadow-sm' : 'text-ink-2 hover:bg-surface hover:text-ink')}>{t}</button>
      ))}
    </div>
  )
}
