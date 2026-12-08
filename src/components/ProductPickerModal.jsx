import { useState } from 'react'
import { Boxes } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import SearchBar from './ui/SearchBar'
import { StockBadge } from './ui/Badges'
import { Spinner } from './ui/States'
import useQuery from '../hooks/useQuery'
import useDebounce from '../hooks/useDebounce'
import { supabase } from '../lib/supabaseClient'
import { cleanSearch, unwrap } from '../lib/db'
import { num } from '../lib/format'

// "Add stock" from the page header: find the product first, then open the stock dialog.
export default function ProductPickerModal({ open, onClose, onPick }) {
  const [search, setSearch] = useState('')
  const q = useDebounce(cleanSearch(search))
  const res = useQuery(async () => {
    if (!open) return []
    let query = supabase.from('v_products').select('id,name,sku,stock_quantity,reorder_threshold,stock_status,organization_name,organization_id,is_active,product_code,price,category_name,created_at,updated_at,description,category_id').eq('is_active', true)
    if (q) query = query.or(`name.ilike.%${q}%,sku.ilike.%${q}%`)
    return unwrap(await query.order('stock_quantity').limit(8))
  }, [open, q])
  return (
    <Modal open={open} onClose={onClose} icon={Boxes} title="Add stock" description="Choose the product that received stock." width="max-w-lg" footer={<Button onClick={onClose}>Cancel</Button>}>
      <div className="flex flex-col gap-3">
        <SearchBar value={search} onChange={setSearch} placeholder="Search by name or SKU…" />
        {res.loading ? <Spinner /> : res.data?.length === 0 ? <p className="py-6 text-center text-[12px] text-ink-muted">No products found.</p> :
          <ul className="divide-y divide-line rounded-lg border border-line">{res.data?.map((p) => (
            <li key={p.id}><button onClick={() => onPick(p)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-surface">
              <span className="min-w-0"><span className="block truncate text-[12px] text-ink">{p.name}</span><span className="text-[10px] text-ink-muted">{p.organization_name} · SKU {p.sku}</span></span>
              <span className="flex shrink-0 items-center gap-2 text-[11px] text-ink-2">{num(p.stock_quantity)} <StockBadge status={p.stock_status} /></span></button></li>))}</ul>}
      </div>
    </Modal>
  )
}
