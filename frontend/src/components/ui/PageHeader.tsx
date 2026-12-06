import type { ReactNode } from 'react'

export function PageHeader({
  title,
  context,
  description,
  actions,
}: {
  title: string
  context?: string
  description?: string
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {context && <p className="mb-1 text-sm text-stone-500">{context}</p>}
        <h1 className="text-page-title font-bold tracking-tight text-stone-900">
          {title}
        </h1>
        {description && <p className="mt-1 text-sm text-stone-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
