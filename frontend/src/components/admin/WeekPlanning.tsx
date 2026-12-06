import { useMemo } from 'react'
import { Plus, Sun, UtensilsCrossed, X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { MEAL_LABEL } from '../../lib/meal'
import { formatShortDate, minutesOf, weekdayLabel } from '../../lib/dates'
import { byFirstThenLastName } from '../../lib/names'
import type { OpeningHours } from '../../types'

/** Coupure de lecture entre le matin et l'après-midi. */
const SPLIT_MINUTES = 13 * 60

export interface PlanningEntry {
  id: string
  name: string
  first_name: string
  last_name: string
  email: string | null
  isActive: boolean
  start: string | null
  end: string | null
  mealExcluded: boolean
}

export interface PlanningDay {
  date: string
  weekday: number
  opening: OpeningHours | null
  allDay: PlanningEntry[]
  slots: PlanningEntry[]
  unavailableCount: number
  isPast: boolean
}

interface SectionItem {
  entry: PlanningEntry
  isAllDay: boolean
  timeLabel: string
}

interface DaySections {
  morning: SectionItem[]
  afternoon: SectionItem[]
}

type MealAction = (entry: PlanningEntry, date: string) => void

function buildSections(day: PlanningDay): DaySections {
  const open = day.opening?.open ?? '08:00'
  const close = day.opening?.close ?? '18:00'
  const morning: SectionItem[] = []
  const afternoon: SectionItem[] = []

  for (const entry of day.allDay) {
    const start = entry.start ?? open
    const end = entry.end ?? close
    const startMinutes = minutesOf(start)
    const endMinutes = minutesOf(end)
    const item: SectionItem = {
      entry,
      isAllDay: true,
      timeLabel: `${start} – ${end}`,
    }
    // Sur les horaires usuels 08:00–18:00, une journée entière figure dans
    // les deux listes, comme demandé. On respecte toutefois des horaires
    // atypiques (ouverture après 13:00, fermeture avant 13:00).
    if (startMinutes < SPLIT_MINUTES) morning.push(item)
    if (endMinutes > SPLIT_MINUTES) afternoon.push(item)
  }

  for (const entry of day.slots) {
    if (!entry.start || !entry.end) continue
    const start = minutesOf(entry.start)
    const end = minutesOf(entry.end)
    const item: SectionItem = {
      entry,
      isAllDay: false,
      timeLabel: `${entry.start} – ${entry.end}`,
    }
    if (start < SPLIT_MINUTES) morning.push(item)
    if (end > SPLIT_MINUTES) afternoon.push(item)
  }

  const sortItems = (items: SectionItem[]) =>
    items.sort((left, right) => byFirstThenLastName(left.entry, right.entry))

  sortItems(morning)
  sortItems(afternoon)
  return { morning, afternoon }
}

function entryTitle(item: SectionItem): string {
  return [
    item.entry.name,
    item.timeLabel,
    item.entry.email,
    item.entry.isActive ? null : 'Bénévole désactivé',
  ]
    .filter(Boolean)
    .join(' · ')
}

function SectionCard({ item }: { item: SectionItem }) {
  const entry = item.entry
  const active = entry.isActive
  return (
    <div
      title={entryTitle(item)}
      className={cn(
        'flex items-start gap-1 rounded-md border px-1.5 py-0.5 shadow-sm',
        !active && 'border-dashed border-stone-300 bg-stone-50 opacity-70',
        active && item.isAllDay && 'border-brand-200 bg-brand-100/70',
        active && !item.isAllDay && 'border-sky-200 bg-sky-50',
      )}
    >
      {item.isAllDay && (
        <Sun
          className={cn(
            'mt-0.5 h-3 w-3 shrink-0',
            active ? 'text-brand-600' : 'text-stone-400',
          )}
          aria-hidden
        />
      )}
      <div className="min-w-0 flex-1">
        <span
          className={cn(
            'block truncate text-sm font-semibold leading-tight',
            active && item.isAllDay && 'text-brand-800',
            active && !item.isAllDay && 'text-sky-900',
            !active && 'text-stone-500',
          )}
        >
          {entry.name}
        </span>
        <span
          className={cn(
            'block whitespace-nowrap text-xs leading-tight tabular-nums',
            active && item.isAllDay && 'text-brand-700',
            active && !item.isAllDay && 'text-sky-700',
            !active && 'text-stone-400',
          )}
        >
          {item.timeLabel}
        </span>
      </div>
    </div>
  )
}

function SectionHeading({
  label,
  hint,
  count,
}: {
  label: string
  hint: string
  count: number
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
      <p className="flex items-center gap-1.5">
        <span className="text-sm font-semibold uppercase tracking-wide text-stone-500">
          {label}
        </span>
        <span className="rounded-full bg-stone-100 px-1.5 py-0.5 text-sm font-medium leading-none text-stone-500">
          {count}
        </span>
      </p>
      <span className="text-sm text-stone-400">{hint}</span>
    </div>
  )
}

function HalfDaySection({
  label,
  hint,
  items,
  last = false,
}: {
  label: string
  hint: string
  items: SectionItem[]
  last?: boolean
}) {
  return (
    <section
      className={cn(
        'px-2.5 py-2',
        !last && 'border-b border-stone-100',
      )}
    >
      <SectionHeading label={label} hint={hint} count={items.length} />
      <div className="mt-1.5 flex flex-col gap-1">
        {items.length === 0 ? (
          <p className="text-sm text-stone-400">Aucun bénévole</p>
        ) : (
          items.map((item) => <SectionCard key={item.entry.id} item={item} />)
        )}
      </div>
    </section>
  )
}


function MealSection({
  date,
  entries,
  onRemoveMeal,
  onAddMeal,
}: {
  date: string
  entries: PlanningEntry[]
  onRemoveMeal?: MealAction
  onAddMeal?: MealAction
}) {
  const included = entries.filter((entry) => !entry.mealExcluded).sort(byFirstThenLastName)
  const excluded = entries.filter((entry) => entry.mealExcluded).sort(byFirstThenLastName)

  return (
    <section className="border-b border-amber-100 bg-amber-50/40 px-2.5 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <p className="flex items-center gap-1.5">
          <UtensilsCrossed className="h-3 w-3 text-amber-700" aria-hidden />
          <span className="text-sm font-semibold uppercase tracking-wide text-amber-800">
            Repas
          </span>
          <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-xs font-medium leading-none text-amber-800">
            {included.length}
          </span>
        </p>
        <span className="text-xs tabular-nums text-amber-700/70">{MEAL_LABEL}</span>
      </div>

      <div className="mt-1.5 flex flex-col gap-1">
        {included.length === 0 ? (
          <p className="text-sm text-stone-400">Aucun bénévole</p>
        ) : (
          included.map((entry) => (
            <div
              key={entry.id}
              className="flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 shadow-sm"
            >
              <span className="min-w-0 flex-1 break-words text-sm font-semibold leading-tight text-amber-900">
                {entry.name}
              </span>
              {onRemoveMeal && (
                <button
                  type="button"
                  onClick={() => onRemoveMeal(entry, date)}
                  className="rounded p-0.5 text-amber-700/70 transition hover:bg-amber-100 hover:text-amber-900"
                  aria-label={`Retirer ${entry.name} du repas`}
                  title={`Retirer ${entry.name} du repas`}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {excluded.length > 0 && (
        <div className="mt-1.5 border-t border-amber-100 pt-1.5">
          <p className="text-sm font-medium uppercase tracking-wide text-stone-400">
            Sans repas
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {excluded.map((entry) => (
              <span
                key={entry.id}
                className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-1.5 py-0.5 text-sm text-stone-500"
              >
                {entry.name}
                {onAddMeal && (
                  <button
                    type="button"
                    onClick={() => onAddMeal(entry, date)}
                    className="rounded-full p-0.5 text-brand-700 transition hover:bg-brand-50"
                    aria-label={`Ajouter ${entry.name} au repas`}
                    title={`Ajouter ${entry.name} au repas`}
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

function DayCard({
  day,
  sections,
  dimmed,
  onRemoveMeal,
  onAddMeal,
}: {
  day: PlanningDay
  sections: DaySections
  dimmed: boolean
  onRemoveMeal?: MealAction
  onAddMeal?: MealAction
}) {
  const available = day.allDay.length + day.slots.length
  return (
    <article
      className={cn(
        'flex flex-col overflow-hidden rounded-xl border border-stone-200',
        dimmed ? 'bg-stone-50 grayscale' : 'bg-white',
      )}
    >
      <header className="border-b border-stone-200 bg-stone-50/70 px-2.5 py-2">
        <p className="text-sm font-semibold uppercase tracking-wide text-stone-400">
          {weekdayLabel(day.weekday)}
        </p>
        <p className="text-base font-semibold leading-tight text-stone-900">
          {formatShortDate(day.date)}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-sm text-stone-400">
          <span>
            {day.opening
              ? `${day.opening.open} – ${day.opening.close}`
              : 'Horaires non définis'}
          </span>
          {day.isPast && (
            <span className="rounded bg-stone-100 px-1 py-0.5 text-sm font-medium text-stone-500">
              Passé
            </span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-sm">
          <span className="font-semibold text-brand-700">
            {available} {available > 1 ? 'disponibles' : 'disponible'}
          </span>
          {day.unavailableCount > 0 && (
            <span className="text-stone-400">
              {day.unavailableCount} indisponible
              {day.unavailableCount > 1 ? 's' : ''}
            </span>
          )}
        </div>
      </header>

      <HalfDaySection
        label="Matin"
        hint="avant 13:00"
        items={sections.morning}
      />
      <MealSection
        date={day.date}
        entries={day.allDay}
        onRemoveMeal={day.isPast ? undefined : onRemoveMeal}
        onAddMeal={day.isPast ? undefined : onAddMeal}
      />
      <HalfDaySection
        label="Après-midi"
        hint="dès 13:00"
        items={sections.afternoon}
        last
      />
    </article>
  )
}

export function WeekPlanning({
  days,
  single = false,
  onRemoveMeal,
  onAddMeal,
}: {
  days: PlanningDay[]
  single?: boolean
  onRemoveMeal?: MealAction
  onAddMeal?: MealAction
}) {
  const sections = useMemo(() => days.map((day) => buildSections(day)), [days])

  if (days.length === 0) return null

  return (
    <div className="overflow-x-auto">
      <div className={cn('min-w-0', !single && 'min-w-[48rem]')}>
        <div
          className="grid items-start gap-2"
          style={{
            gridTemplateColumns: single
              ? '1fr'
              : `repeat(${days.length}, minmax(0, 1fr))`,
          }}
        >
          {days.map((day, index) => (
            <DayCard
              key={day.date}
              day={day}
              sections={sections[index]}
              dimmed={!single && day.isPast}
              onRemoveMeal={onRemoveMeal}
              onAddMeal={onAddMeal}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
