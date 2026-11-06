import { parseCsv } from './csv'

export const IMPORT_TEMPLATE = 'sku,name,category,price,stock,threshold,description\r\nEL-EX-001,Example Product,Accessories,49.99,25,10,Optional description\r\n'
export const MAX_IMPORT_ROWS = 1000

// Turns CSV text into clean rows + a list of problems (shown to the person before anything is saved).
export function parseProductCsv(text) {
  const table = parseCsv(text)
  if (table.length === 0) return { rows: [], errors: ['The file is empty.'] }
  const headers = table[0].map((h) => h.trim().toLowerCase())
  const missing = ['sku', 'name', 'price'].filter((h) => !headers.includes(h))
  if (missing.length) return { rows: [], errors: [`Missing required column(s): ${missing.join(', ')}. Download the template to see the expected format.`] }
  const col = (r, name) => { const i = headers.indexOf(name); return i === -1 ? '' : (r[i] ?? '').trim() }

  const errors = []; const rows = []; const seen = new Set()
  const body = table.slice(1)
  if (body.length === 0) return { rows: [], errors: ['The file has a header row but no products.'] }
  if (body.length > MAX_IMPORT_ROWS) return { rows: [], errors: [`Import at most ${MAX_IMPORT_ROWS} products at a time (this file has ${body.length}).`] }

  body.forEach((r, idx) => {
    const line = idx + 2                                  // spreadsheet line number (header = line 1)
    const sku = col(r, 'sku'); const name = col(r, 'name')
    const price = col(r, 'price'); const stock = col(r, 'stock'); const threshold = col(r, 'threshold')
    const problems = []
    if (sku.length < 2) problems.push('SKU is required')
    else if (seen.has(sku.toLowerCase())) problems.push(`SKU "${sku}" appears more than once in the file`)
    if (name.length < 2) problems.push('name is required')
    if (price === '' || !/^\d+(\.\d{1,2})?$/.test(price)) problems.push('price must be a number like 49.99')
    if (stock !== '' && !/^\d+$/.test(stock)) problems.push('stock must be a whole number')
    if (threshold !== '' && !/^\d+$/.test(threshold)) problems.push('threshold must be a whole number')
    if (problems.length) { errors.push(`Line ${line}: ${problems.join('; ')}`); return }
    seen.add(sku.toLowerCase())
    rows.push({ sku, name, category: col(r, 'category'), price: Number(price), stock: stock === '' ? 0 : Number(stock),
                threshold: threshold === '' ? 10 : Number(threshold), description: col(r, 'description') })
  })
  return { rows, errors }
}
