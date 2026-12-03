import { Check, Plus, Sparkles, Sun, Sunrise, Sunset, XCircle } from 'lucide-react'
import type { DayKind, DayView, OpeningHours, SiteCode, SiteWithHours } from '../../types'
import { cn } from '../../lib/cn'
import { formatDayDate, formatDayMonth, minutesOf, timeFromMinutes } from '../../lib/dates'

export interface DraftDay {
  kind: DayKind
  start: string
  end: string
  site: SiteCode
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

type HalfDay = 'morning' | 'afternoon'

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
  // Le préremplissage reste une proposition tant que le bénévole n'y touche pas :
  // les boutons qui portent la valeur proposée prennent alors le fond ambre du
  // bandeau, pour se distinguer d'une réponse réellement enregistrée.
  const proposed = suggested ? day.suggestion : null
  const proposedAllDay = proposed?.matin?.kind === 'all_day'
  const proposedHalfDays = [
    proposed?.matin?.kind === 'slot' ? halfDayOfTime(proposed.matin.start) : null,
    proposed?.apres_midi?.kind === 'slot'
      ? halfDayOfTime(proposed.apres_midi.start)
      : null,
  ]
  const startOptions = included(baseTimes.slice(0, -1), current.start)
  const endOptions = included(
    baseTimes.filter((value) => minutesOf(value) > minutesOf(current.start)),
    current.end,
  )

  const applyMain = (next: DraftDay) =>
    onChange({ ...dayDraft, main: next, second: dayDraft.second })

  const updateKind = (kind: DayKind) => {
    if (kind === 'slot' && minutesOf(current.start) >= minutesOf(current.end)) {
      applyMain({ ...current, kind, start: open, end: close })
      return
    }
    applyMain({ ...current, kind })
  }

  const selectHalfDay = (period: HalfDay) => {
    if (current.kind === 'slot' && halfDay === period) return
    const range = period === 'morning' ? morningPreset : afternoonPreset
    applyMain({ ...current, kind: 'slot', start: range.start, end: range.end })
  }

  const changeSite = (siteCode: SiteCode) => {
    const site = sites.find((item) => item.code === siteCode)
    const window = site?.opening_hours.find((item) => item.weekday === day.weekday)
    const nextOpen = window?.open ?? open
    const nextClose = window?.close ?? close
    if (current.kind !== 'slot') {
      applyMain({ ...current, site: siteCode })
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

  const updateStart = (start: string) => {
    let end = current.end
    if (minutesOf(end) <= minutesOf(start)) {
      end = timeFromMinutes(Math.min(minutesOf(start) + 30, minutesOf(close)))
    }
    applyMain({ ...current, start, end })
  }

  return (
    <article
      className={cn(
        'rounded-2xl border bg-white p-4 transition sm:p-5',
        current.kind === 'unavailable' && 'border-stone-200',
        current.kind === 'all_day' &&
          'border-brand-200 shadow-[0_0_0_1px_rgba(5,150,105,0.06)]',
        current.kind === 'slot' &&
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

        <div
          data-suggested={suggested || undefined}
          className={cn(
            'mt-3 grid grid-cols-3 items-stretch gap-2',
            // Fond ambre dans la forme du bandeau de proposition : seuls les
            // boutons proposés restent pleins, les autres sont éclaircis.
            suggested && 'rounded-2xl bg-amber-100/60 p-1.5 outline outline-1 outline-offset-0 outline-amber-200',
          )}
        >
          <label
            data-proposed={proposedAllDay || undefined}
            className={cn(
              'flex h-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-center text-[10px] font-medium transition sm:text-xs',
              current.kind === 'all_day'
                ? 'border-brand-600 text-brand-900 ring-1 ring-inset ring-brand-600/25'
                : suggested
                  ? 'border-amber-200 bg-white/80 text-stone-600 hover:border-amber-300 hover:bg-white'
                  : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:bg-stone-50',
              current.kind === 'all_day' && !proposedAllDay && 'bg-brand-50',
              // La proposition se distingue par son fond ambre ; la bordure garde
              // la couleur du choix (vert pour une journée entière, bleu pour une
              // demi-journée) pour que la forme reste lisible.
              proposedAllDay && 'border-amber-400 bg-amber-200 text-amber-950',
            )}
          >
            <input
              type="radio"
              name={`day-${day.date}`}
              value="all_day"
              checked={current.kind === 'all_day'}
              onChange={() => updateKind('all_day')}
              className="sr-only"
            />
            <Sun
              className={cn(
                'h-4 w-4',
                current.kind === 'all_day' ? 'text-brand-700' : 'text-stone-400',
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
              const halfProposed = proposedHalfDays.includes(option.period)
              return (
                <button
                  key={option.period}
                  type="button"
                  aria-pressed={selected}
                  data-proposed={halfProposed || undefined}
                  onClick={() => selectHalfDay(option.period)}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-center text-[10px] font-medium transition sm:text-xs',
                    selected
                      ? 'border-sky-600 text-sky-900 ring-1 ring-inset ring-sky-600/25'
                      : suggested
                        ? 'border-amber-200 bg-white/80 text-stone-700 hover:border-amber-300 hover:bg-white'
                        : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50',
                    selected && !halfProposed && 'bg-sky-50',
                    halfProposed && 'border-amber-400 bg-amber-200 text-amber-950',
                  )}
                >
                  <span className="inline-flex items-center gap-1 whitespace-nowrap leading-tight">
                    <Icon
                      className={cn(
                        'h-4 w-4',
                        selected ? 'text-sky-700' : 'text-stone-400',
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
                : suggested
                  ? 'border-amber-200 bg-white/80 text-stone-600 hover:border-amber-300 hover:bg-white'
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


        {current.kind === 'slot' && (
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
                  onChange={(event) => applyMain({ ...current, end: event.target.value })}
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

        {current.kind !== 'unavailable' && (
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

  // Un jour déjà déclaré « toute la journée » couvre les deux demi-journées : ni
  // le cadran ni le lien d'ajout ne doivent apparaître, y compris si une seconde
  // demi-journée reste en mémoire (héritée d'un choix précédent).
  if (dayDraft.main.kind === 'all_day') return null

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
              updateSecond({ ...second, start, end })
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
            onChange={(event) => updateSecond({ ...second, end: event.target.value })}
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
