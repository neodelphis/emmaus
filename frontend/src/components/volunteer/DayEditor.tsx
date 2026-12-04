import { Check, Plus, Sparkles, Sun, Sunrise, Sunset, XCircle } from 'lucide-react'
import type { DayKind, DayView, OpeningHours, SiteCode, SiteWithHours } from '../../types'
import { cn } from '../../lib/cn'
import { formatDayDate, formatDayMonth, minutesOf, timeFromMinutes } from '../../lib/dates'

export interface DraftDay {
  kind: DayKind
  start: string
  end: string
  site: SiteCode
  // Pour une réponse API « all_day » qui ne couvre qu'une demi-journée.
  halfDay?: HalfDay
}

/**
 * Brouillon d'un jour : la première demi-journée est portée par `main`.
 * `second` n'existe que si la bénévole a ouvert l'autre demi-journée sur
 * d'autres horaires ou un autre site (cas rare, à la demande).
 */
export interface DayDraft {
  main: DraftDay
  second?: DraftDay
}

export type HalfDay = 'morning' | 'afternoon'

// Coupure matin / après-midi, alignée sur l'API (13:00).
const MORNING_END = '13:00'
const AFTERNOON_START = '13:00'

function slotTimes(open: string, close: string): string[] {
  const start = minutesOf(open)
  const end = minutesOf(close)
  const values: string[] = []
  for (let minutes = start; minutes <= end; minutes += 30) {
    values.push(timeFromMinutes(minutes))
  }
  return values
}

function included<T extends string>(values: T[], value: T): T[] {
  if (!value || values.includes(value)) return values
  return [...values, value].sort()
}

function presetRange(
  period: HalfDay,
  open: string,
  close: string,
): { start: string; end: string } {
  const openMinutes = minutesOf(open)
  const closeMinutes = minutesOf(close)
  if (period === 'morning') {
    const endMinutes = Math.min(minutesOf(MORNING_END), closeMinutes)
    return endMinutes > openMinutes
      ? { start: open, end: timeFromMinutes(endMinutes) }
      : { start: open, end: close }
  }
  const startMinutes = Math.max(minutesOf(AFTERNOON_START), openMinutes)
  return startMinutes < closeMinutes
    ? { start: timeFromMinutes(startMinutes), end: close }
    : { start: open, end: close }
}

function halfDayOf(draft: DraftDay): HalfDay | null {
  if (draft.kind === 'all_day') return draft.halfDay ?? null
  if (draft.kind !== 'slot') return null
  return halfDayOfTime(draft.start)
}

/** Demi-journée d'un créneau à partir de son heure de début (coupure à 13:00). */
function halfDayOfTime(start: string | null): HalfDay | null {
  if (!start) return null
  return minutesOf(start) < minutesOf(MORNING_END) ? 'morning' : 'afternoon'
}

interface DayEditorProps {
  day: DayView
  dayDraft: DayDraft
  opening?: OpeningHours
  sites: SiteWithHours[]
  suggested: boolean
  onChange: (draft: DayDraft) => void
  /** Conserver la proposition affichée comme réponse pour ce jour. */
  onAccept?: () => void
  accepting?: boolean
}

export function DayEditor({
  day,
  dayDraft,
  opening,
  sites,
  suggested,
  onChange,
  onAccept,
  accepting = false,
}: DayEditorProps) {
  const current = dayDraft.main
  const open = opening?.open ?? '08:00'
  const close = opening?.close ?? '18:00'
  const baseTimes = slotTimes(open, close)
  const morningPreset = presetRange('morning', open, close)
  const afternoonPreset = presetRange('afternoon', open, close)
  const halfDay = halfDayOf(current)
  const isFullDay = current.kind === 'all_day' && !halfDay
  // Le préremplissage reste une proposition tant que le bénévole n'y touche pas :
  // le bouton qui porte la valeur proposée prend alors un fond jaune clair à
  // liseré jaune plus foncé, pour se distinguer d'une réponse enregistrée.
  const proposedAllDay = suggested && isFullDay
  const otherHalfDay = dayDraft.second ? halfDayOf(dayDraft.second) : null
  const startOptions = included(baseTimes.slice(0, -1), current.start)
  const endOptions = included(
    baseTimes.filter((value) => minutesOf(value) > minutesOf(current.start)),
    current.end,
  )

  const applyMain = (next: DraftDay) =>
    onChange({ ...dayDraft, main: next, second: dayDraft.second })

  const updateKind = (kind: 'all_day' | 'unavailable') => {
    onChange({ main: { kind, start: open, end: close, site: current.site } })
  }

  const selectHalfDay = (period: HalfDay) => {
    if (current.kind === 'slot' && halfDay === period) return
    const range = period === 'morning' ? morningPreset : afternoonPreset
    applyMain({ kind: 'slot', start: range.start, end: range.end, site: current.site })
  }

  const changeSite = (siteCode: SiteCode) => {
    const site = sites.find((item) => item.code === siteCode)
    const window = site?.opening_hours.find((item) => item.weekday === day.weekday)
    const nextOpen = window?.open ?? open
    const nextClose = window?.close ?? close
    if (current.kind !== 'slot') {
      const range = halfDay
        ? presetRange(halfDay, nextOpen, nextClose)
        : { start: nextOpen, end: nextClose }
      applyMain({ ...current, ...range, site: siteCode })
      return
    }
    let start = current.start
    let end = current.end
    if (minutesOf(start) < minutesOf(nextOpen) || minutesOf(start) >= minutesOf(nextClose)) {
      start = nextOpen
    }
    if (minutesOf(end) <= minutesOf(start) || minutesOf(end) > minutesOf(nextClose)) {
      end = nextClose
    }
    applyMain({ ...current, site: siteCode, start, end })
  }

  const updateTimes = (start: string, end: string) => {
    applyMain({ kind: 'slot', start, end, site: current.site })
  }

  const updateStart = (start: string) => {
    let end = current.end
    if (minutesOf(end) <= minutesOf(start)) {
      end = timeFromMinutes(Math.min(minutesOf(start) + 30, minutesOf(close)))
    }
    updateTimes(start, end)
  }

  return (
    <article
      className={cn(
        'rounded-2xl border bg-white p-4 transition sm:p-5',
        current.kind === 'unavailable' && 'border-stone-200',
        isFullDay &&
          'border-brand-200 shadow-[0_0_0_1px_rgba(5,150,105,0.06)]',
        halfDay &&
          'border-sky-200 shadow-[0_0_0_1px_rgba(2,132,199,0.06)]',
      )}
    >
      <fieldset>
        <legend className="sr-only">Disponibilité du {formatDayDate(day.date)}</legend>
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">
              {formatDayDate(day.date).split(' ')[0]}
            </p>
            <h3 className="mt-0.5 text-base font-semibold text-stone-900">
              {formatDayMonth(day.date)}
            </h3>
          </div>
          <select
            className="input w-36 shrink-0 bg-white py-1.5 text-xs"
            aria-label="Site de la journée"
            value={current.site}
            onChange={(event) => changeSite(event.target.value as SiteCode)}
          >
            {sites.map((site) => (
              <option key={site.code} value={site.code}>
                {site.name}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-3 grid grid-cols-3 items-stretch gap-2">
          <label
            data-proposed={proposedAllDay || undefined}
            className={cn(
              'flex h-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-center text-[10px] font-medium transition sm:text-xs',
              // Le bouton qui porte la valeur proposée se détache seul : fond
              // jaune clair et liseré jaune plus foncé, comme le bandeau. Les
              // variantes sont exclusives pour qu'aucune classe ne soit écrasée.
              proposedAllDay
                ? 'border-amber-500 bg-amber-100 text-amber-900'
                : isFullDay
                  ? 'border-brand-600 bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-600/20'
                  : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:bg-stone-50',
            )}
          >
            <input
              type="radio"
              name={`day-${day.date}`}
              value="all_day"
              checked={isFullDay}
              onChange={() => updateKind('all_day')}
              className="sr-only"
            />
            <Sun
              className={cn(
                'h-4 w-4',
                proposedAllDay
                  ? 'text-amber-700'
                  : isFullDay
                    ? 'text-brand-700'
                    : 'text-stone-400',
              )}
              aria-hidden
            />
            <span className="whitespace-nowrap leading-tight">Toute la journée</span>
          </label>

          <div className="grid gap-2">
            {[
              {
                period: 'morning' as const,
                label: 'Matin',
                icon: Sunrise,
              },
              {
                period: 'afternoon' as const,
                label: 'Après-midi',
                icon: Sunset,
              },
            ].map((option) => {
              const Icon = option.icon
              const selected = halfDay === option.period
              const halfProposed = suggested && (selected || otherHalfDay === option.period)
              return (
                <button
                  key={option.period}
                  type="button"
                  aria-pressed={selected}
                  data-proposed={halfProposed || undefined}
                  onClick={() => selectHalfDay(option.period)}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-center text-[10px] font-medium transition sm:text-xs',
                    // Le liseré jaune remplace temporairement la bordure du
                    // choix, qui laisse sa place aux couleurs ambre.
                    halfProposed
                      ? 'border-amber-500 bg-amber-100 text-amber-900'
                      : selected
                        ? 'border-sky-600 bg-sky-50 text-sky-900 ring-1 ring-inset ring-sky-600/20'
                        : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50',
                  )}
                >
                  <span className="inline-flex items-center gap-1 whitespace-nowrap leading-tight">
                    <Icon
                      className={cn(
                        'h-4 w-4',
                        halfProposed
                          ? 'text-amber-700'
                          : selected
                            ? 'text-sky-700'
                            : 'text-stone-400',
                      )}
                      aria-hidden
                    />
                    {option.label}
                  </span>
                </button>
              )
            })}
          </div>

          <label
            className={cn(
              'flex h-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-center text-[10px] font-medium transition sm:text-xs',
              current.kind === 'unavailable'
                ? 'border-stone-400 bg-stone-100 text-stone-800 ring-1 ring-inset ring-stone-400/25'
                : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:bg-stone-50',
            )}
          >
            <input
              type="radio"
              name={`day-${day.date}`}
              value="unavailable"
              checked={current.kind === 'unavailable'}
              onChange={() => updateKind('unavailable')}
              className="sr-only"
            />
            <XCircle
              className={cn(
                'h-4 w-4',
                current.kind === 'unavailable' ? 'text-stone-600' : 'text-stone-400',
              )}
              aria-hidden
            />
            <span className="whitespace-nowrap leading-tight">Indisponible</span>
          </label>
        </div>


        {halfDay && (
          <div className="mt-3 rounded-xl bg-stone-50 p-3">
            <p className="text-xs font-medium text-stone-600">Horaires</p>
            <div className="mt-1.5 grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-stone-600">
                De
                <select
                  className="input mt-1 bg-white py-2"
                  value={current.start}
                  onChange={(event) => updateStart(event.target.value)}
                >
                  {startOptions.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-stone-600">
                À
                <select
                  className="input mt-1 bg-white py-2"
                  value={current.end}
                  onChange={(event) => updateTimes(current.start, event.target.value)}
                >
                  {endOptions.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="mt-1.5 text-[11px] text-stone-400">
              Ajustez les horaires si besoin.
            </p>
          </div>
        )}

        {suggested && (
          <div className="mt-3 rounded-lg bg-amber-50/70 px-3 py-2 text-xs text-amber-800">
            <p className="flex items-start gap-2">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                Proposition d'après vos réponses passées. Si vous ne changez rien, ce
                jour reste sans réponse.
              </span>
            </p>
            {onAccept && (
              <button
                type="button"
                onClick={onAccept}
                disabled={accepting}
                className="mt-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-1 font-semibold text-amber-900 underline-offset-2 transition hover:bg-amber-100 hover:underline disabled:opacity-60"
              >
                <Check className="h-3.5 w-3.5" aria-hidden />
                Conserver pour ce jour
              </button>
            )}
          </div>
        )}

        {halfDay && (
          <SecondHalfDay
            day={day}
            dayDraft={dayDraft}
            sites={sites}
            onChange={onChange}
          />
        )}
      </fieldset>
    </article>
  )
}

/**
 * Seconde demi-journée, repliée par défaut.
 *
 * Cas rare : le bénévole ne vient que le matin, ou vient le matin sur un site et
 * l'après-midi sur l'autre. Un simple lien en bas du jour ouvre alors un second
 * cadran avec ses propres horaires et son propre site.
 */
function SecondHalfDay({
  day,
  dayDraft,
  sites,
  onChange,
}: {
  day: DayView
  dayDraft: DayDraft
  sites: SiteWithHours[]
  onChange: (draft: DayDraft) => void
}) {
  const mainHalf = halfDayOf(dayDraft.main) ?? 'morning'
  const secondHalf: HalfDay = mainHalf === 'morning' ? 'afternoon' : 'morning'
  const second = dayDraft.second

  const windowFor = (siteCode: SiteCode) => {
    const item = sites.find((site) => site.code === siteCode)
    const row = item?.opening_hours.find((entry) => entry.weekday === day.weekday)
    return { open: row?.open ?? '08:00', close: row?.close ?? '18:00' }
  }

  const openSecond = () => {
    const site = second?.site ?? dayDraft.main.site
    const window = windowFor(site)
    const preset = presetRange(secondHalf, window.open, window.close)
    onChange({
      ...dayDraft,
      second: { kind: 'slot', start: preset.start, end: preset.end, site },
    })
  }

  const closeSecond = () => {
    const next: DayDraft = { main: dayDraft.main }
    onChange(next)
  }

  if (!second) {
    return (
      <div className="mt-3 border-t border-dashed border-stone-200 pt-3">
        <button
          type="button"
          onClick={openSecond}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium text-stone-500 transition hover:bg-stone-50 hover:text-brand-700"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Ajouter aussi {secondHalf === 'morning' ? 'le matin' : 'l’après-midi'}
        </button>
      </div>
    )
  }

  const window = windowFor(second.site)
  const times = slotTimes(window.open, window.close)
  const startOptions = included(times.slice(0, -1), second.start)
  const endOptions = included(
    times.filter((value) => minutesOf(value) > minutesOf(second.start)),
    second.end,
  )
  const updateSecond = (next: DraftDay) => onChange({ ...dayDraft, second: next })

  return (
    <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-sky-900">
          Aussi disponible {secondHalf === 'morning' ? 'le matin' : 'l’après-midi'}
        </p>
        <button
          type="button"
          onClick={closeSecond}
          className="rounded-lg p-1 text-stone-500 transition hover:bg-white hover:text-stone-800"
          aria-label="Retirer cette demi-journée"
        >
          <XCircle className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="text-xs font-medium text-stone-600">
          De
          <select
            className="input mt-1 bg-white py-2"
            value={second.start}
            onChange={(event) => {
              const start = event.target.value
              let end = second.end
              if (minutesOf(end) <= minutesOf(start)) {
                end = timeFromMinutes(Math.min(minutesOf(start) + 30, minutesOf(window.close)))
              }
              updateSecond({ kind: 'slot', start, end, site: second.site })
            }}
          >
            {startOptions.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-stone-600">
          À
          <select
            className="input mt-1 bg-white py-2"
            value={second.end}
            onChange={(event) => updateSecond({
              kind: 'slot',
              start: second.start,
              end: event.target.value,
              site: second.site,
            })}
          >
            {endOptions.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="mt-2 block text-xs font-medium text-stone-600">
        Site
        <select
          className="input mt-1 bg-white py-2 text-sm"
          value={second.site}
          onChange={(event) => {
            const siteCode = event.target.value as SiteCode
            const nextWindow = windowFor(siteCode)
            if (second.kind === 'all_day' && second.halfDay) {
              const range = presetRange(second.halfDay, nextWindow.open, nextWindow.close)
              updateSecond({ ...second, ...range, site: siteCode })
              return
            }
            let start = second.start
            let end = second.end
            if (minutesOf(start) < minutesOf(nextWindow.open) || minutesOf(start) >= minutesOf(nextWindow.close)) {
              start = nextWindow.open
            }
            if (minutesOf(end) <= minutesOf(start) || minutesOf(end) > minutesOf(nextWindow.close)) {
              end = nextWindow.close
            }
            updateSecond({ ...second, site: siteCode, start, end })
          }}
        >
          {sites.map((site) => (
            <option key={site.code} value={site.code}>
              {site.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
