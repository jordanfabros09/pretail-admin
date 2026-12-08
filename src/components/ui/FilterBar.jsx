import { useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import Button from './Button'
import SearchBar from './SearchBar'
import { Select } from './Field'

/**
 * Search box + dropdown filters + a "Filters" button that reveals extra options (e.g. sorting) and "Clear all".
 * selects: [{ value, onChange, options: [[value, label], …], label }]
 */
export default function FilterBar({ search, onSearch, searchPlaceholder, selects = [], extra, onClear, hasFilters }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 lg:flex-row">
        <SearchBar value={search} onChange={onSearch} placeholder={searchPlaceholder} />
        <div className="flex flex-wrap gap-2">
          {selects.map((s) => (
            <div key={s.label} className="min-w-[150px] flex-1 lg:flex-none">
              <Select aria-label={s.label} value={s.value} onChange={(e) => s.onChange(e.target.value)}>
                {s.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </Select>
            </div>
          ))}
          <Button icon={SlidersHorizontal} onClick={() => setOpen((o) => !o)} aria-expanded={open} className="h-10">Filters</Button>
        </div>
      </div>
      {open && (
        <div className="flex flex-wrap items-end gap-3 rounded-card border border-line bg-white p-3 shadow-card">
          {extra}
          <Button onClick={onClear} disabled={!hasFilters}>Clear all filters</Button>
        </div>
      )}
    </div>
  )
}
