// Same rule shown in System Settings: 12+ characters, uppercase, number and symbol.
export const PASSWORD_RULES = [
  { id: 'len', label: 'At least 12 characters', test: (p) => p.length >= 12 },
  { id: 'upper', label: 'An uppercase letter', test: (p) => /[A-Z]/.test(p) },
  { id: 'lower', label: 'A lowercase letter', test: (p) => /[a-z]/.test(p) },
  { id: 'num', label: 'A number', test: (p) => /\d/.test(p) },
  { id: 'sym', label: 'A symbol', test: (p) => /[^A-Za-z0-9]/.test(p) },
]
export const unmetPasswordRules = (password) => PASSWORD_RULES.filter((r) => !r.test(password))
