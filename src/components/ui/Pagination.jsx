import { ChevronLeft, ChevronRight } from 'lucide-react'

export default function Pagination({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)
  return (
    <>
      <span>Showing {from}–{to} of {total} records</span>
      <div className="flex items-center gap-2">
        <button aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}
          className="rounded-lg border border-line p-1.5 text-ink-2 transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-35"><ChevronLeft size={14} /></button>
        <span className="rounded-full bg-brand-soft px-2.5 py-1 text-[11px] text-brand-dark">Page {page}</span>
        <button aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}
          className="rounded-lg border border-line p-1.5 text-ink-2 transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-35"><ChevronRight size={14} /></button>
      </div>
    </>
  )
}
