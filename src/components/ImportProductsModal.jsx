import { useRef, useState } from 'react'
import { Upload, Download, FileSpreadsheet } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { Field, Select } from './ui/Field'
import { supabase } from '../lib/supabaseClient'
import { dbMessage, unwrap } from '../lib/db'
import { downloadCsv } from '../lib/csv'
import { IMPORT_TEMPLATE, parseProductCsv } from '../lib/productImport'
import { useToast } from './ui/Toast'
import useQuery from '../hooks/useQuery'
import { money } from '../lib/format'

const MAX_BYTES = 1024 * 1024

// Import products from a CSV file. Nothing is saved until the person confirms, and a bad row cancels the whole import.
export default function ImportProductsModal({ open, onClose, onImported }) {
  const toast = useToast()
  const fileRef = useRef(null)
  const [orgId, setOrgId] = useState('')
  const [fileName, setFileName] = useState('')
  const [parsed, setParsed] = useState(null)
  const [serverError, setServerError] = useState('')
  const [busy, setBusy] = useState(false)
  const orgs = useQuery(async () => open ? unwrap(await supabase.from('organizations').select('id,name').eq('is_active', true).order('name')) : [], [open])

  const reset = () => { setOrgId(''); setFileName(''); setParsed(null); setServerError('') }
  const close = () => { reset(); onClose() }

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setServerError('')
    if (!/\.csv$/i.test(file.name)) return setParsed({ rows: [], errors: ['Please choose a .csv file.'] })
    if (file.size > MAX_BYTES) return setParsed({ rows: [], errors: ['The file is larger than 1 MB.'] })
    setFileName(file.name)
    setParsed(parseProductCsv(await file.text()))
  }

  const run = async () => {
    setBusy(true); setServerError('')
    try {
      const res = unwrap(await supabase.rpc('import_products', { p_org: orgId, p_rows: parsed.rows }))
      toast.success('Products imported', `${res.imported} products added${res.categories_created ? ` and ${res.categories_created} new categories created` : ''}.`)
      onImported?.(); close()
    } catch (err) { setServerError(dbMessage(err)) }
    finally { setBusy(false) }
  }

  const ready = orgId && parsed && parsed.rows.length > 0 && parsed.errors.length === 0

  return (
    <Modal open={open} onClose={close} icon={Upload} title="Import products from CSV" width="max-w-2xl"
      description="Add many products at once. Stock quantities are recorded as initial stock."
      footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" disabled={!ready} loading={busy} onClick={run}>Import {parsed?.rows.length ? `${parsed.rows.length} products` : ''}</Button></>}>
      <div className="flex flex-col gap-4">
        <Field label="Import into organization" htmlFor="imp-org">
          <Select id="imp-org" value={orgId} onChange={(e) => setOrgId(e.target.value)}><option value="">Select…</option>{orgs.data?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={onFile} />
          <Button icon={FileSpreadsheet} onClick={() => fileRef.current?.click()}>{fileName || 'Choose CSV file'}</Button>
          <Button variant="ghost" icon={Download} onClick={() => downloadCsv('product-import-template.csv', IMPORT_TEMPLATE)}>Download template</Button>
        </div>
        <p className="text-[11px] text-ink-muted">Required columns: <b>sku, name, price</b>. Optional: category, stock, threshold, description. New categories are created automatically.</p>

        {serverError && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger">{serverError} Nothing was imported.</p>}
        {parsed?.errors.length > 0 && (
          <div role="alert" className="max-h-40 overflow-y-auto rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger">
            <p className="mb-1 font-bold">Fix these problems and choose the file again ({parsed.errors.length}):</p>
            <ul className="list-disc pl-4">{parsed.errors.slice(0, 20).map((m) => <li key={m}>{m}</li>)}{parsed.errors.length > 20 && <li>…and {parsed.errors.length - 20} more</li>}</ul>
          </div>)}
        {parsed?.rows.length > 0 && parsed.errors.length === 0 && (
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full min-w-[480px] text-[11px]"><thead className="bg-surface"><tr>{['SKU', 'Name', 'Category', 'Price', 'Stock'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>{parsed.rows.slice(0, 5).map((r) => <tr key={r.sku} className="border-t border-line"><td className="td">{r.sku}</td><td className="td">{r.name}</td><td className="td">{r.category || '—'}</td><td className="td">{money(r.price)}</td><td className="td">{r.stock}</td></tr>)}</tbody></table>
            <p className="border-t border-line px-4 py-2 text-[11px] text-ink-muted">Preview of the first {Math.min(5, parsed.rows.length)} of {parsed.rows.length} rows — all valid.</p>
          </div>)}
      </div>
    </Modal>
  )
}
