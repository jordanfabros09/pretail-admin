// The same rules the database enforces (validate_setting), checked first so people get instant, friendly messages.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const TIMEOUT_OPTIONS = [15, 30, 60, 120, 240]
export const EXPIRY_OPTIONS = [[0, 'Never'], [30, '30 days'], [60, '60 days'], [90, '90 days'], [180, '180 days'], [365, '365 days']]
export const CURRENCIES = [['USD', 'USD · US Dollar'], ['EUR', 'EUR · Euro'], ['GBP', 'GBP · British Pound'], ['PHP', 'PHP · Philippine Peso'], ['JPY', 'JPY · Japanese Yen'], ['CAD', 'CAD · Canadian Dollar'], ['AUD', 'AUD · Australian Dollar']]
export const DATE_FORMATS = ['MMM D, YYYY', 'D MMM YYYY', 'YYYY-MM-DD', 'MM/DD/YYYY', 'DD/MM/YYYY']

export function validateSettings(d) {
  const e = {}
  if (d.company_name.trim().length < 2 || d.company_name.trim().length > 100) e.company_name = 'Enter the company name (2–100 characters).'
  if (d.support_email && !EMAIL.test(d.support_email.trim())) e.support_email = 'Enter a valid email address.'
  if (d.contact_phone && !/^[+()0-9 -]{7,20}$/.test(d.contact_phone.trim())) e.contact_phone = 'Enter a valid phone number.'
  if (d.delivery_email && !EMAIL.test(d.delivery_email.trim())) e.delivery_email = 'Enter a valid email address.'
  const th = Number(d.low_stock_default_threshold)
  if (!Number.isInteger(th) || th < 0 || th > 10000) e.low_stock_default_threshold = 'Enter a whole number from 0 to 10,000.'
  return e
}

// Only what changed, trimmed and typed correctly, ready to send.
export function diffSettings(saved, draft) {
  const out = {}
  for (const k of Object.keys(draft)) {
    let v = draft[k]
    if (typeof v === 'string' && !['currency', 'date_format', 'language', 'timezone', 'logo_url'].includes(k)) v = v.trim()
    if (k === 'low_stock_default_threshold' || k === 'session_timeout_minutes' || k === 'password_expiry_days') v = Number(v)
    if (JSON.stringify(v) !== JSON.stringify(saved[k])) out[k] = v
  }
  return out
}
