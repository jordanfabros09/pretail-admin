// A simple, honest "security posture" score computed from the real settings (not a made-up number).
export function securityScore(settings, hasTwoFactor) {
  const parts = []
  parts.push(['Two-factor required for admins', settings.require_2fa ? 20 : 0, 20])
  parts.push(['You have 2FA turned on', hasTwoFactor ? 25 : 0, 25])
  parts.push(['Strong password rules', 20, 20])                                   // always enforced by the app
  const t = Number(settings.session_timeout_minutes)
  parts.push(['Short session timeout', t <= 30 ? 15 : t <= 60 ? 10 : t <= 120 ? 5 : 0, 15])
  const e = Number(settings.password_expiry_days)
  parts.push(['Regular password changes', e === 0 ? 0 : e <= 90 ? 20 : e <= 180 ? 10 : 5, 20])
  const score = parts.reduce((s, p) => s + p[1], 0)
  const label = score >= 85 ? 'Strong' : score >= 60 ? 'Moderate' : 'Weak'
  return { score, label, parts }
}
