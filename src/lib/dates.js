// Date helpers that always use the viewer's LOCAL calendar (never shifted by UTC).
export const localISO = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const parse = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d) }
export const addDays = (iso, n) => { const d = parse(iso); d.setDate(d.getDate() + n); return localISO(d) }
export const dayCount = ({ from, to }) => Math.round((parse(to) - parse(from)) / 86400000) + 1
export const isValidRange = ({ from, to }) => /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to

// The period right before this one, with the same length (used for "vs previous period" badges).
export const previousRange = (range) => { const n = dayCount(range); return { from: addDays(range.from, -n), to: addDays(range.from, -1) } }

export const PRESETS = [
  { id: 'today', label: 'Today', range: (t) => ({ from: localISO(t), to: localISO(t) }) },
  { id: 'last7', label: 'Last 7 days', range: (t) => ({ from: addDays(localISO(t), -6), to: localISO(t) }) },
  { id: 'last30', label: 'Last 30 days', range: (t) => ({ from: addDays(localISO(t), -29), to: localISO(t) }) },
  { id: 'month', label: 'This month', range: (t) => ({ from: localISO(new Date(t.getFullYear(), t.getMonth(), 1)), to: localISO(t) }) },
  { id: 'lastMonth', label: 'Last month', range: (t) => ({ from: localISO(new Date(t.getFullYear(), t.getMonth() - 1, 1)), to: localISO(new Date(t.getFullYear(), t.getMonth(), 0)) }) },
  { id: 'ytd', label: 'Year to date', range: (t) => ({ from: localISO(new Date(t.getFullYear(), 0, 1)), to: localISO(t) }) },
]
export const presetRange = (id, today = new Date()) => PRESETS.find((p) => p.id === id).range(today)

const MON = (d) => d.toLocaleString('en-US', { month: 'short' })
// "Sep 1–29, 2026", "Sep 29, 2026", "Jan 3 – Sep 29, 2026"
export function formatRange({ from, to }) {
  if (!isValidRange({ from, to })) return 'Select dates'
  const a = parse(from); const b = parse(to)
  if (from === to) return `${MON(a)} ${a.getDate()}, ${a.getFullYear()}`
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) return `${MON(a)} ${a.getDate()}–${b.getDate()}, ${b.getFullYear()}`
  if (a.getFullYear() === b.getFullYear()) return `${MON(a)} ${a.getDate()} – ${MON(b)} ${b.getDate()}, ${b.getFullYear()}`
  return `${MON(a)} ${a.getDate()}, ${a.getFullYear()} – ${MON(b)} ${b.getDate()}, ${b.getFullYear()}`
}

// Today's date (YYYY-MM-DD) in a given IANA time zone, e.g. the company time zone from settings.
export function todayInTz(tz) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()) }
  catch { return localISO() }
}
