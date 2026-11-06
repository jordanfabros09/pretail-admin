import { Package } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { ProductStatusBadge } from './ui/Badges'
import { Spinner } from './ui/States'
import useQuery from '../hooks/useQuery'
import { supabase } from '../lib/supabaseClient'
import { unwrap } from '../lib/db'
import { formatDate, formatShortDateTime, money, num } from '../lib/format'

export default function ProductDetailModal({ product, onClose }) {
  const history = useQuery(async () => product
    ? unwrap(await supabase.from('inventory_movements').select('id,created_at,movement_type,quantity_change,quantity_after,reason').eq('product_id', product.id).order('created_at', { ascending: false }).limit(8))
    : [], [product?.id])
  const rows = product ? [['Product ID', product.product_code], ['SKU', product.sku], ['Organization', product.organization_name], ['Category', product.category_name ?? '—'],
    ['Price', money(product.price)], ['In stock', num(product.stock_quantity)], ['Low-stock threshold', num(product.reorder_threshold)], ['Added', formatDate(product.created_at)]] : []
  return (
    <Modal open={Boolean(product)} onClose={onClose} icon={Package} title={product?.name ?? ''} description={product?.description || 'Product details'} width="max-w-lg"
      footer={<Button onClick={onClose}>Close</Button>}>
      {product && (<div className="flex flex-col gap-4">
        <div className="flex items-center gap-2"><ProductStatusBadge product={product} /></div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[12px]">
          {rows.map(([k, v]) => (<div key={k} className="flex justify-between gap-3 border-b border-line py-1.5"><dt className="text-ink-muted">{k}</dt><dd className="text-right text-ink">{v}</dd></div>))}
        </dl>
        <div><h3 className="mb-1 text-[12px] font-bold text-ink">Recent stock changes</h3>
          {history.loading ? <Spinner /> : history.data?.length === 0 ? <p className="text-[11px] text-ink-muted">No stock changes recorded.</p> :
            <ul className="divide-y divide-line text-[11px]">{history.data?.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 py-1.5"><span className="text-ink-2">{m.reason ?? m.movement_type}</span>
                <span className="text-ink-muted">{formatShortDateTime(m.created_at)}</span>
                <b className={m.quantity_change > 0 ? 'text-success' : 'text-danger'}>{m.quantity_change > 0 ? '+' : ''}{m.quantity_change}</b></li>))}</ul>}
        </div>
      </div>)}
    </Modal>
  )
}
