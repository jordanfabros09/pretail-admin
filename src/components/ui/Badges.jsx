import Badge from './Badge'

export const ActiveBadge = ({ active }) => <Badge tone={active ? 'success' : 'neutral'}>{active ? 'Active' : 'Inactive'}</Badge>

const STOCK = {
  in_stock: ['success', 'In Stock'],
  low_stock: ['warning', 'Low Stock'],
  out_of_stock: ['danger', 'Out of Stock'],
}
export function StockBadge({ status }) {
  const [tone, label] = STOCK[status] ?? ['neutral', status]
  return <Badge tone={tone}>{label}</Badge>
}

// Product status column on the Products screen: lifecycle first, then stock level.
export function ProductStatusBadge({ product }) {
  if (!product.is_active) return <Badge tone="neutral">Inactive</Badge>
  if (product.stock_status === 'out_of_stock') return <Badge tone="danger">Out of stock</Badge>
  if (product.stock_status === 'low_stock') return <Badge tone="warning">Low stock</Badge>
  return <Badge tone="success">Active</Badge>
}

const TXN = { completed: ['success', 'Completed'], pending: ['warning', 'Pending'], refunded: ['violet', 'Refunded'], cancelled: ['danger', 'Cancelled'] }
export function TxnStatusBadge({ status }) {
  const [tone, label] = TXN[status] ?? ['neutral', status]
  return <Badge tone={tone}>{label}</Badge>
}

const CUSTOMER = { active: ['success', 'Active'], vip: ['violet', 'VIP'], inactive: ['neutral', 'Inactive'] }
export function CustomerStatusBadge({ status }) {
  const [tone, label] = CUSTOMER[status] ?? ['neutral', status]
  return <Badge tone={tone}>{label}</Badge>
}

const ROLE = { super_admin: ['violet', 'Super Admin'], org_manager: ['info', 'Organization Manager'], staff: ['neutral', 'Staff'] }
export function RoleBadge({ role }) {
  const [tone, label] = ROLE[role] ?? ['neutral', role]
  return <Badge tone={tone}>{label}</Badge>
}
