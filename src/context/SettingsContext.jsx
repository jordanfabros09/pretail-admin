import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { setFormatConfig } from '../lib/format'
import { dbMessage } from '../lib/db'

const browserTz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return 'UTC' } })()

export const DEFAULT_SETTINGS = {
  company_name: 'P Retail Company', support_email: '', contact_phone: '', logo_url: '',
  require_2fa: true, complex_passwords: true, session_timeout_minutes: 30, password_expiry_days: 90,
  require_manager_approval: true, restrict_cross_org_data: true, quarterly_access_review: true,
  notify_low_stock: true, notify_txn_exceptions: true, notify_security_alerts: true, weekly_summary: true, delivery_email: '',
  currency: 'USD', date_format: 'MMM D, YYYY', language: 'en-US', timezone: browserTz, low_stock_default_threshold: 10,
}
export const SETTING_CATEGORY = {
  company_name: 'general', support_email: 'general', contact_phone: 'general', logo_url: 'general',
  require_2fa: 'security', complex_passwords: 'security', session_timeout_minutes: 'security', password_expiry_days: 'security',
  require_manager_approval: 'roles', restrict_cross_org_data: 'roles', quarterly_access_review: 'roles',
  notify_low_stock: 'notifications', notify_txn_exceptions: 'notifications', notify_security_alerts: 'notifications', weekly_summary: 'notifications', delivery_email: 'notifications',
  currency: 'preferences', date_format: 'preferences', language: 'preferences', timezone: 'preferences', low_stock_default_threshold: 'preferences',
}
const FORMAT_KEYS = ['currency', 'date_format', 'timezone']

const Ctx = createContext(null)
// Works even without a provider (tests, login page): you just get the defaults.
export const useSettings = () => useContext(Ctx) ?? { settings: DEFAULT_SETTINGS, loading: false, version: 0, save: async () => {}, reload: () => {}, error: null }

export function SettingsProvider({ userId, children }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0)     // bumps when display formats change, so screens redraw with the new format

  const apply = (s) => setFormatConfig({ currency: s.currency, dateFormat: s.date_format, timeZone: s.timezone })

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('system_settings').select('key,value')
    if (err) { setError(dbMessage(err)); apply(DEFAULT_SETTINGS) }
    else {
      const merged = { ...DEFAULT_SETTINGS }
      for (const r of data ?? []) if (r.key in merged) merged[r.key] = r.value
      setSettings(merged); apply(merged); setError(null)
    }
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  // Saves only the settings that changed. The database validates every value again.
  const save = useCallback(async (changes) => {
    const rows = Object.entries(changes).map(([key, value]) => ({ key, value, category: SETTING_CATEGORY[key] ?? 'general', updated_by: userId ?? null }))
    if (rows.length === 0) return
    const { error: err } = await supabase.from('system_settings').upsert(rows, { onConflict: 'key' })
    if (err) throw err
    const next = { ...settings, ...changes }
    setSettings(next); apply(next)
    if (FORMAT_KEYS.some((k) => k in changes)) setVersion((v) => v + 1)
  }, [settings, userId])

  const value = useMemo(() => ({ settings, loading, error, version, save, reload: load }), [settings, loading, error, version, save, load])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
