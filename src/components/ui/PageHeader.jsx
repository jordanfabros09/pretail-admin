// Consistent page heading: clear hierarchy, context label, and aligned page actions.
export default function PageHeader({ crumb, title, description, actions }) {
  return (
    <div className="flex flex-col gap-4 border-b border-line/80 pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1.5">
        {crumb && <p className="section-eyebrow text-brand">{crumb}</p>}
        <h1 className="text-[25px] font-bold leading-tight tracking-[-.035em] text-ink sm:text-[27px]">{title}</h1>
        {description && <p className="max-w-3xl text-[12px] leading-relaxed text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 sm:justify-end">{actions}</div>}
    </div>
  )
}
