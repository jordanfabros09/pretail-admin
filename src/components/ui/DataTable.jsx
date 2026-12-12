import Card from './Card'
import { Spinner, EmptyState, ErrorState } from './States'
import { cn } from '../../lib/cn'

/**
 * Generic table that matches the Figma table style.
 * columns: [{ key, header, render?(row), className? }]
 * Handles loading, error and empty states so every screen behaves the same.
 */
export default function DataTable({ columns, rows, loading, error, onRetry, empty, footer, onRowClick, rowKey = 'id' }) {
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse">
          <thead className="border-b border-line bg-surface/90">
            <tr>{columns.map((c) => <th key={c.key} className={cn('th', c.className)}>{c.header}</th>)}</tr>
          </thead>
          <tbody>
            {!loading && !error && rows?.map((row) => (
              <tr
                key={row[rowKey]}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn('border-b border-line/80 last:border-0 even:bg-surface/25 hover:bg-brand-wash/35', onRowClick && 'cursor-pointer')}
              >
                {columns.map((c) => <td key={c.key} className={cn('td', c.className)}>{c.render ? c.render(row) : row[c.key]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {loading && <Spinner />}
      {error && <ErrorState message={error} onRetry={onRetry} />}
      {!loading && !error && rows?.length === 0 && (empty || <EmptyState />)}
      {footer && <div className="flex items-center justify-between border-t border-line px-4 py-3 text-[11px] text-ink-muted">{footer}</div>}
    </Card>
  )
}
