// Company-wide display preferences (System Settings → System Preferences). Set once by the settings layer.
export const formatConfig = { currency: 'USD', dateFormat: 'MMM D, YYYY', timeZone: undefined }
export function setFormatConfig(partial) {
  Object.assign(formatConfig, partial)
  try { new Intl.DateTimeFormat('en-US', { timeZone: formatConfig.timeZone }) } catch { formatConfig.timeZone = undefined }   // unknown zone → browser's
}

// Date pieces in the company time zone
function dateParts(iso) {
  const d = new Date(iso)
  const f = new Intl.DateTimeFormat('en-US', { timeZone: formatConfig.timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
  const mon = new Intl.DateTimeFormat('en-US', { timeZone: formatConfig.timeZone, month: 'short' }).format(d)
  return { y: p.year, m: p.month, d: p.day, mon, hh: p.hour === '24' ? '00' : p.hour, mm: p.minute }
}

export function formatDate(iso) {
  if (!iso) return '—'
  const { y, m, d, mon } = dateParts(iso)
  switch (formatConfig.dateFormat) {
    case 'D MMM YYYY': return `${+d} ${mon} ${y}`
    case 'YYYY-MM-DD': return `${y}-${m}-${d}`
    case 'MM/DD/YYYY': return `${m}/${d}/${y}`
    case 'DD/MM/YYYY': return `${d}/${m}/${y}`
    default: return `${mon} ${+d}, ${y}`
  }
}
export function formatDateTime(iso) {
  if (!iso) return '—'
  const { hh, mm } = dateParts(iso)
  return `${formatDate(iso)}, ${hh}:${mm}`
}

// "Chrome 128 on macOS" from a browser user-agent string (best effort).
export function describeDevice(ua = '') {
  if (!ua) return 'Unknown device'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Unknown OS'
  return `${browser} on ${os}`
}
export const isMobileUA = (ua = '') => /iPhone|Android|Mobile/.test(ua)

export const ROLE_LABELS = { super_admin: 'Super Admin', org_manager: 'Organization Manager', staff: 'Staff' }

export const money = (n, opts = {}) =>
  Number(n ?? 0).toLocaleString('en-US', { style: 'currency', currency: formatConfig.currency, ...(opts.compact ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}) })

export const currencySymbol = () => new Intl.NumberFormat('en-US', { style: 'currency', currency: formatConfig.currency }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? '$'

// $642.8K / $1.284M style used on cards (uses the company currency symbol)
export function moneyCompact(n) {
  const v = Number(n ?? 0); const c = currencySymbol()
  if (Math.abs(v) >= 1e6) return `${c}${(v / 1e6).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}M`
  if (Math.abs(v) >= 1e3) return `${c}${(v / 1e3).toFixed(1).replace(/\.0$/, '')}K`
  return `${c}${v.toFixed(0)}`
}
export const num = (n) => Number(n ?? 0).toLocaleString('en-US')

export function formatShortDateTime(iso) {
  if (!iso) return '—'
  const { mon, d, hh, mm } = dateParts(iso)
  return `${mon} ${+d} · ${hh}:${mm}`
}

export const PAYMENT_LABELS = { cash: 'Cash', visa: 'Visa', mastercard: 'Mastercard', apple_pay: 'Apple Pay', bank_transfer: 'Bank transfer', other: 'Other' }
// "Visa • 4012" style text from the stored reference, falling back to the method name
export const paymentText = (t) => t.payment_reference || PAYMENT_LABELS[t.payment_method] || t.payment_method

// "+11.4%" / "−3.2%" comparing a value with the previous period. Returns null when there is nothing to compare with.
export function pctChange(current, previous) {
  const c = Number(current); const p = Number(previous)
  if (!p || Number.isNaN(c) || Number.isNaN(p)) return null
  const v = ((c - p) / p) * 100
  return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`
}
export const isNegativeChange = (s) => typeof s === 'string' && s.startsWith('−')

// "2 min", "3 h", "5 d" — compact "how long ago"
export function timeAgo(iso, now = Date.now()) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min`
  if (s < 86400) return `${Math.floor(s / 3600)} h`
  return `${Math.floor(s / 86400)} d`
}
