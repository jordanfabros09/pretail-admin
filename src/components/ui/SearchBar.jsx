import { Search } from 'lucide-react'

// Search box used above tables (white, 40px, search icon).
export default function SearchBar({ value, onChange, placeholder = 'Search by name or ID…' }) {
  return (
    <div className="relative min-w-0 flex-1">
      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
      <input
        value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        aria-label={placeholder} className="field-input pl-9"
      />
    </div>
  )
}
