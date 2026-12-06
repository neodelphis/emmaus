import { formatDayDate } from '../../lib/dates'

export function PlanningDayHeader({ date, availableCount, isPast }: {
  date: string
  availableCount: number
  isPast: boolean
}) {
  return (
    <header className="border-b border-stone-200 bg-stone-50/70 px-2.5 py-2">
      <h3 className="text-base font-semibold leading-tight text-stone-900 first-letter:uppercase">
        {formatDayDate(date)}
      </h3>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
        <span className="font-semibold text-brand-700">
          {availableCount} {availableCount > 1 ? 'personnes disponibles' : 'personne disponible'}
        </span>
        {isPast && (
          <span className="rounded bg-stone-100 px-1 py-0.5 text-sm font-medium text-stone-500">
            Passé
          </span>
        )}
      </div>
    </header>
  )
}
