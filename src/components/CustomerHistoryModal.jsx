import { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import DataTable from './ui/DataTable'
import Pagination from './ui/Pagination'
import { EmptyState } from './ui/States'
import { TxnStatusBadge } from './ui/Badges'
import useQuery from '../hooks/useQuery'
import { supabase } from '../lib/supabaseClient'
import { unwrap } from '../lib/db'
import { formatDateTime, money } from '../lib/format'

const PAGE = 8

export default function CustomerHistoryModal({ customer, onClose }) {
  const [page, setPage] = useState(1)
  useEffect(() => { setPage(1) }, [customer?.id])
  const q = useQuery(async () => customer
    ? unwrap(await supabase.from('v_transactions').select('id,txn_code,occurred_at,organization_name,first_product,item_count,total,status', { count: 'exact' })
        .eq('customer_id', customer.id).order('occurred_at', { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1))
    : { data: [], count: 0 }, [customer?.id, page])
  return (
    <Modal open={Boolean(customer)} onClose={onClose} icon={History} width="max-w-3xl" title={`Transaction history · ${customer?.full_name ?? ''}`}
      description={customer ? `${customer.customer_code} · all organizations` : ''} footer={<Button onClick={onClose}>Close</Button>}>
      <DataTable loading={q.loading} error={q.error} onRetry={q.reload} rows={q.data?.data} empty={<EmptyState icon={History} title="No transactions yet" />}
        footer={<Pagination page={page} pageSize={PAGE} total={q.data?.count ?? 0} onPage={setPage} />}
        columns={[
          { key: 'txn_code', header: 'Transaction' },
          { key: 'occurred_at', header: 'Date', render: (t) => formatDateTime(t.occurred_at) },
          { key: 'organization_name', header: 'Organization' },
          { key: 'first_product', header: 'Product', render: (t) => `${t.first_product ?? '—'}${t.item_count > 1 ? ` +${t.item_count - 1} more` : ''}` },
          { key: 'total', header: 'Amount', render: (t) => money(t.total) },
          { key: 'status', header: 'Status', render: (t) => <TxnStatusBadge status={t.status} /> },
        ]} />
    </Modal>
  )
}
