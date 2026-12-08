import { describe, it, expect } from 'vitest'
import { parseCsv, toCsv } from '../lib/csv'
import { parseProductCsv, MAX_IMPORT_ROWS } from '../lib/productImport'
import { cleanSearch, dbMessage } from '../lib/db'

describe('CSV export', () => {
  const cols = [{ header: 'Name', value: (r) => r.n }, { header: 'Note', value: (r) => r.t }]
  it('quotes commas, quotes and line breaks', () => {
    expect(toCsv([{ n: 'A, B', t: 'say "hi"\nbye' }], cols)).toBe('Name,Note\r\n"A, B","say ""hi""\nbye"')
  })
  it('defuses spreadsheet formulas so Excel does not run them', () => {
    const out = toCsv([{ n: '=HYPERLINK("http://evil")', t: '+1+1' }, { n: '@SUM(A1)', t: '-5+2' }], cols)
    expect(out).toContain("'=HYPERLINK")
    expect(out).toContain("'+1+1")
    expect(out).toContain("'@SUM")
    expect(out).toContain("'-5+2")
  })
  it('leaves numbers and empty values alone', () => {
    expect(toCsv([{ n: 12.5, t: null }], cols)).toBe('Name,Note\r\n12.5,')
  })
})

describe('CSV parsing', () => {
  it('handles quotes, embedded commas/newlines, CRLF and a BOM', () => {
    const rows = parseCsv('\uFEFFa,b\r\n"x, y","line1\nline2"\r\n"q""uote",z\r\n')
    expect(rows).toEqual([['a', 'b'], ['x, y', 'line1\nline2'], ['q"uote', 'z']])
  })
  it('skips blank lines', () => expect(parseCsv('a\n\n\nb\n')).toEqual([['a'], ['b']]))
})

describe('product import validation', () => {
  const head = 'sku,name,category,price,stock,threshold,description\n'
  it('accepts valid rows and applies defaults', () => {
    const r = parseProductCsv(head + 'EL-1,Thing,Audio,49.99,5,3,Nice\nEL-2,Other,,10,,,\n')
    expect(r.errors).toEqual([])
    expect(r.rows[0]).toMatchObject({ sku: 'EL-1', price: 49.99, stock: 5, threshold: 3, category: 'Audio' })
    expect(r.rows[1]).toMatchObject({ stock: 0, threshold: 10, category: '' })
  })
  it('reports missing required columns', () => {
    expect(parseProductCsv('sku,name\nA,B\n').errors[0]).toMatch(/Missing required column.*price/)
  })
  it('reports every bad row with its line number', () => {
    const r = parseProductCsv(head + 'EL-1,Good,,5,1,1,\nX,Bad,,abc,1,1,\nEL-3,,,5,-2,1,\n')
    expect(r.errors).toHaveLength(2)
    expect(r.errors[0]).toMatch(/^Line 3: SKU is required; price must be a number/)
    expect(r.errors[1]).toMatch(/^Line 4: name is required; stock must be a whole number/)
  })
  it('catches duplicate SKUs inside the file (case-insensitive)', () => {
    expect(parseProductCsv(head + 'EL-1,Aa,,1,1,1,\nel-1,Bb,,1,1,1,\n').errors[0]).toMatch(/more than once/)
  })
  it('rejects an empty file, a header-only file and a file that is too long', () => {
    expect(parseProductCsv('').errors[0]).toMatch(/empty/)
    expect(parseProductCsv(head).errors[0]).toMatch(/no products/)
    const many = head + Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `S${i},N${i},,1,1,1,`).join('\n')
    expect(parseProductCsv(many).errors[0]).toMatch(/at most 1000/)
  })
})

describe('database helpers', () => {
  it('strips characters that would break a search filter', () => {
    expect(cleanSearch(' a,b(c)%*d ')).toBe('a b c d')
  })
  it('turns database errors into friendly sentences', () => {
    expect(dbMessage({ code: '23505', message: 'duplicate key value violates unique constraint "products_sku_key"' })).toMatch(/SKU/)
    expect(dbMessage({ code: '42501', message: 'x' })).toMatch(/permission/)
    expect(dbMessage({ code: 'P0001', message: 'Not enough stock for Thing' })).toBe('Not enough stock for Thing')
    expect(dbMessage({ code: 'XX', message: 'secret internal detail' })).not.toMatch(/secret/)
  })
})

import { moneyCompact } from '../lib/format'
describe('compact money', () => {
  it('drops pointless decimals', () => {
    expect(moneyCompact(146000)).toBe('$146K'); expect(moneyCompact(642800)).toBe('$642.8K'); expect(moneyCompact(1284060)).toBe('$1.284M'); expect(moneyCompact(1000000)).toBe('$1M'); expect(moneyCompact(950)).toBe('$950')
  })
})
