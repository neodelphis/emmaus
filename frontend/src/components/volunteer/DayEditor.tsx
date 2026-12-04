import { useId } from 'react'
import { Check, Plus, Sparkles, Sun, Sunrise, Sunset, XCircle } from 'lucide-react'
import type { DayKind, DayView, SiteCode, SiteWithHours } from '../../types'
import { cn } from '../../lib/cn'
import { formatDayDate, formatDayMonth, MIDDAY, minutesOf, timeFromMinutes } from '../../lib/dates'

export interface DraftDay {
  kind: DayKind
  start: string
  end: string
  site: SiteCode
  // Pour une réponse API « all_day » qui ne couvre qu'une demi-journée.
  halfDay?: HalfDay
  customHours?: true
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

interface HourRange {
  start: string
  end: string
}

function slotTimes(range: HourRange): string[] {
  const start = minutesOf(range.start)
  const end = minutesOf(range.end)
  const values: string[] = []
  for (let minutes = start; minutes <= end; minutes += 30) {
    values.push(timeFromMinutes(minutes))
  }
  return values
}

function openingRange(sites: SiteWithHours[], site: SiteCode, weekday: number): HourRange {
  const hours = sites.find((item) => item.code === site)
    ?.opening_hours.find((item) => item.weekday === weekday)
  return { start: hours?.open ?? '08:00', end: hours?.close ?? '18:00' }
}

function halfDayRange(period: HalfDay, opening: HourRange): HourRange {
  return {
    start: period === 'afternoon' && opening.start < MIDDAY ? MIDDAY : opening.start,
    end: period === 'morning' && opening.end > MIDDAY ? MIDDAY : opening.end,
  }
}

function fullDayDraft(times: HourRange, opening: HourRange, site: SiteCode): DraftDay {
  if (times.start === opening.start && times.end === opening.end) {
    return { kind: 'all_day', ...times, site }
  }
  if (opening.start >= MIDDAY || opening.end <= MIDDAY) return { kind: 'slot', ...times, site }
  return { kind: 'all_day', ...times, site, customHours: true }
}

function draftAtSite(
  draft: DraftDay,
  site: SiteCode,
  sites: SiteWithHours[],
  weekday: number,
  halfDay: HalfDay | null,
): DraftDay {
  const opening = openingRange(sites, site, weekday)
  const range = halfDay ? halfDayRange(halfDay, opening) : opening
  if (range.start >= range.end) return { ...draft, site }
  if (draft.kind !== 'slot' && !draft.customHours) return { ...draft, ...range, site }

  const previousOpening = openingRange(sites, draft.site, weekday)
  const previous = halfDay ? halfDayRange(halfDay, previousOpening) : previousOpening
  if (!halfDay && (opening.start >= MIDDAY || opening.end <= MIDDAY)) {
    return fullDayDraft(opening, opening, site)
  }
  const start = draft.start === previous.start || draft.start < range.start || draft.start >= range.end
    ? range.start
    : draft.start
  const end = draft.end === previous.end || draft.end > range.end || draft.end <= start
    ? range.end
    : draft.end
  return halfDay
    ? { ...draft, site, start, end }
    : fullDayDraft({
        start: start < MIDDAY ? start : range.start,
        end: end > MIDDAY ? end : range.end,
      }, opening, site)
}

function halfDayOf(draft: DraftDay): HalfDay | null {
  if (draft.kind === 'all_day') return draft.halfDay ?? null
  if (draft.kind !== 'slot') return null
  return minutesOf(draft.start) < minutesOf(MIDDAY) ? 'morning' : 'afternoon'
}

function SlotHours({
  draft,
  range,
  spansMidday = false,
  onChange,
}: {
  draft: DraftDay
  range: HourRange
  spansMidday?: boolean
  onChange: (times: HourRange) => void
}) {
  const errorId = useId()
  const isFullDay = draft.kind === 'all_day' && !draft.halfDay
  const times = slotTimes(range)
  const startOptions = spansMidday ? times.filter((time) => time < MIDDAY) : times.slice(0, -1)
  const endOptions = spansMidday ? times.filter((time) => time > MIDDAY) : times.slice(1)
  const error = times.length < 2
    ? 'Ce site est fermé pendant cette demi-journée.'
    : draft.start >= draft.end
      ? 'L’heure de fin doit être postérieure à l’heure de début.'
      : !startOptions.includes(draft.start) || !endOptions.includes(draft.end)
        ? 'Ce créneau est en dehors des horaires actuels du site.'
        : null

  return (
    <>
      <div className="mt-1.5 grid grid-cols-2 gap-3">
        <label className="text-xs font-medium text-stone-600">
          {isFullDay ? 'Arrivée' : 'De'}
          <select
            className="input mt-1 bg-white py-2"
            value={draft.start}
            onChange={(event) => onChange({ start: event.target.value, end: draft.end })}
            disabled={times.length < 2}
            aria-invalid={!!error}
            aria-describedby={error ? errorId : undefined}
          >
            {!startOptions.includes(draft.start) && (
              <option value={draft.start} disabled>{draft.start} (hors horaires)</option>
            )}
            {startOptions.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-stone-600">
          {isFullDay ? 'Départ' : 'À'}
          <select
            className="input mt-1 bg-white py-2"
            value={draft.end}
            onChange={(event) => onChange({ start: draft.start, end: event.target.value })}
            disabled={times.length < 2}
            aria-invalid={!!error}
            aria-describedby={error ? errorId : undefined}
          >
            {!endOptions.includes(draft.end) && (
              <option value={draft.end} disabled>{draft.end} (hors horaires)</option>
            )}
            {endOptions.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
      </div>
      {error && <p id={errorId} className="mt-1.5 text-xs text-red-700">{error}</p>}
    </>
  )
}

interface DayEditorProps {
  day: DayView
  dayDraft: DayDraft
  sites: SiteWithHours[]
  suggested: boolean
  hasChoice: boolean
  onChange: (draft: DayDraft, confirmed?: boolean) => void
  /** Conserver la proposition affichée comme réponse pour ce jour. */
  onAccept?: () => void
  saving?: boolean
}

export function DayEditor({
  day,
  dayDraft,
  sites,
  suggested,
  hasChoice,
  onChange,
  onAccept,
  saving = false,
}: DayEditorProps) {
  const current = dayDraft.main
  const opening = openingRange(sites, current.site, day.weekday)
  const halfDay = halfDayOf(current)
  const isFullDay = current.kind === 'all_day' && !halfDay
  const unavailableSelected = current.kind === 'unavailable' && hasChoice
  // Le préremplissage reste une proposition tant que le bénévole n'y touche pas :
  // le bouton qui porte la valeur proposée prend alors un fond jaune clair à
  // liseré jaune plus foncé, pour se distinguer d'une réponse enregistrée.
  const proposedAllDay = suggested && isFullDay
  const otherHalfDay = dayDraft.second ? halfDayOf(dayDraft.second) : null

  const applyMain = (next: DraftDay) =>
    onChange({ ...dayDraft, main: next, second: dayDraft.second })

  const updateKind = (kind: 'all_day' | 'unavailable') => {
    onChange({ main: { kind, ...opening, site: current.site } }, kind === 'unavailable' && !day.answered)
  }

  const selectHalfDay = (period: HalfDay) => {
    if (current.kind === 'slot' && halfDay === period) {
      if (suggested) onAccept?.()
      return
    }
    const range = halfDayRange(period, opening)
    applyMain({ kind: 'slot', ...range, site: current.site })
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
      <fieldset disabled={saving}>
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
            onChange={(event) => applyMain(draftAtSite(
              current, event.target.value as SiteCode, sites, day.weekday, halfDay,
            ))}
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
              onClick={proposedAllDay ? onAccept : undefined}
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
              const range = halfDayRange(option.period, opening)
              return (
                <button
                  key={option.period}
                  type="button"
                  aria-pressed={selected}
                  disabled={range.start >= range.end}
                  data-proposed={halfProposed || undefined}
                  onClick={() => selectHalfDay(option.period)}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-center text-[10px] font-medium transition disabled:opacity-50 sm:text-xs',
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
              unavailableSelected
                ? 'border-stone-400 bg-stone-100 text-stone-800 ring-1 ring-inset ring-stone-400/25'
                : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:bg-stone-50',
            )}
          >
            <input
              type="radio"
              name={`day-${day.date}`}
              value="unavailable"
              checked={unavailableSelected}
              onChange={() => updateKind('unavailable')}
              className="sr-only"
            />
            <XCircle
              className={cn(
                'h-4 w-4',
                unavailableSelected ? 'text-stone-600' : 'text-stone-400',
              )}
              aria-hidden
            />
            <span className="whitespace-nowrap leading-tight">Indisponible</span>
          </label>
        </div>


        {(halfDay || isFullDay) && (
          <div className="mt-3 rounded-xl bg-stone-50 p-3">
            <p className="text-xs font-medium text-stone-600">Horaires</p>
            <SlotHours
              draft={current}
              range={halfDay ? halfDayRange(halfDay, opening) : opening}
              spansMidday={isFullDay && opening.start < MIDDAY && opening.end > MIDDAY}
              onChange={(times) => applyMain(halfDay
                ? { kind: 'slot', ...times, site: current.site }
                : fullDayDraft(times, opening, current.site))}
            />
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

  const rangeAt = (site: SiteCode) => halfDayRange(secondHalf, openingRange(sites, site, day.weekday))
  const updateSecond = (next: DraftDay) => onChange({ ...dayDraft, second: next })

  const closeSecond = () => {
    const next: DayDraft = { main: dayDraft.main }
    onChange(next)
  }

  if (!second) {
    const candidates = [dayDraft.main.site, ...sites.map(({ code }) => code)]
    const site = candidates.find((candidate) => {
      const { start, end } = rangeAt(candidate)
      return start < end
    })
    if (!site) return null
    return (
      <div className="mt-3 border-t border-dashed border-stone-200 pt-3">
        <button
          type="button"
          onClick={() => updateSecond({ kind: 'slot', ...rangeAt(site), site })}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium text-stone-500 transition hover:bg-stone-50 hover:text-brand-700"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Ajouter aussi {secondHalf === 'morning' ? 'le matin' : 'l’après-midi'}
        </button>
      </div>
    )
  }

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

      <SlotHours
        draft={second}
        range={rangeAt(second.site)}
        onChange={(times) => updateSecond({ kind: 'slot', ...times, site: second.site })}
      />

      <label className="mt-2 block text-xs font-medium text-stone-600">
        Site
        <select
          className="input mt-1 bg-white py-2 text-sm"
          value={second.site}
          onChange={(event) => updateSecond(draftAtSite(
            second, event.target.value as SiteCode, sites, day.weekday, secondHalf,
          ))}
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
