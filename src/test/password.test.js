import { describe, it, expect } from 'vitest'
import { unmetPasswordRules } from '../lib/password'

describe('password rules', () => {
  it('accepts a strong password', () => expect(unmetPasswordRules('Correct-Horse-9!')).toHaveLength(0))
  it('rejects short, simple passwords', () => expect(unmetPasswordRules('abc').length).toBeGreaterThanOrEqual(4))
  it('requires a symbol', () => expect(unmetPasswordRules('CorrectHorse99xx').map((r) => r.id)).toEqual(['sym']))
})
