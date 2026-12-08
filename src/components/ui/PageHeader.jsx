// Breadcrumb label (blue) + page title (24px) + description + right-hand actions.
export default function PageHeader({ crumb, title, description, actions }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1.5">
        {crumb && <p className="text-[11px] font-semibold text-brand">{crumb}</p>}
        <h1 className="text-[24px] leading-tight text-ink">{title}</h1>
        {description && <p className="max-w-2xl text-[13px] text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
