import { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import Badge from './ui/Badge'
import DataTable from './ui/DataTable'
import Pagination from './ui/Pagination'
import { EmptyState } from './ui/States'
import useQuery from '../hooks/useQuery'
import { supabase } from '../lib/supabaseClient'
import { unwrap } from '../lib/db'
import { formatDateTime } from '../lib/format'

const PAGE = 10
const TYPE = { restock: ['success', 'Restock'], return: ['info', 'Return'], sale: ['neutral', 'Sale'], damage: ['danger', 'Damaged / lost'], adjustment: ['warning', 'Correction'] }

// History of stock changes: for one product, or (when product is null) for every product.
export default function StockHistoryModal({ open, product, onClose }) {
  const [page, setPage] = useState(1)
  useEffect(() => { if (open) setPage(1) }, [open, product?.id])
  const q = useQuery(async () => {
    if (!open) return { data: [], count: 0 }
    let query = supabase.from('inventory_movements').select('id,created_at,movement_type,quantity_change,quantity_before,quantity_after,reason,reference,products(name,sku)', { count: 'exact' })
    if (product) query = query.eq('product_id', product.id)
    return unwrap(await query.order('created_at', { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1))
  }, [open, product?.id, page])

  return (
    <Modal open={open} onClose={onClose} icon={History} width="max-w-4xl" title={product ? `Stock history · ${product.name}` : 'Inventory history'}
      description="Every stock change is permanent and cannot be edited." footer={<Button onClick={onClose}>Close</Button>}>
      <DataTable loading={q.loading} error={q.error} onRetry={q.reload} rows={q.data?.data}
        empty={<EmptyState icon={History} title="No stock changes yet" />}
        footer={<Pagination page={page} pageSize={PAGE} total={q.data?.count ?? 0} onPage={setPage} />}
        columns={[
          { key: 'created_at', header: 'Date', render: (m) => formatDateTime(m.created_at) },
          ...(product ? [] : [{ key: 'p', header: 'Product', render: (m) => m.products?.name ?? '—' }]),
          { key: 'movement_type', header: 'Type', render: (m) => <Badge tone={TYPE[m.movement_type]?.[0]}>{TYPE[m.movement_type]?.[1] ?? m.movement_type}</Badge> },
          { key: 'quantity_change', header: 'Change', render: (m) => <b className={m.quantity_change > 0 ? 'text-success' : 'text-danger'}>{m.quantity_change > 0 ? '+' : ''}{m.quantity_change}</b> },
          { key: 'level', header: 'Stock', render: (m) => `${m.quantity_before} → ${m.quantity_after}` },
          { key: 'reason', header: 'Reason', render: (m) => <span>{m.reason ?? '—'}{m.reference ? <span className="text-ink-faint"> · {m.reference}</span> : null}</span> },
        ]} />
    </Modal>
  )
}
