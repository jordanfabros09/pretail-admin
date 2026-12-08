import { Package } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { ProductStatusBadge } from './ui/Badges'
import { formatDate, money, num } from '../lib/format'

export default function ProductDetailModal({ product, onClose }) {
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
        <p className="text-[11px] text-ink-muted">Detailed stock movement history is available in the Organization 1 inventory system.</p>
      </div>)}
    </Modal>
  )
}
