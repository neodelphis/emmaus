import { useId } from 'react'
import { Check, ChevronDown, Plus, Sparkles, Sun, Sunrise, Sunset, XCircle } from 'lucide-react'
import type { DayKind, DayView, HourRange, SiteCode, SiteWithHours } from '../../types'
import { cn } from '../../lib/cn'
import { formatFullDayDate } from '../../lib/dates'
import { halfDayRange, hoursFor, openForFullDay, slotTimes, type HalfDay } from '../../lib/openingHours'
import { Button } from '../ui/Button'
import { SitePresencePicker } from './SitePresencePicker'

export interface DraftDay {
  kind: DayKind
  start: string
  end: string
  site: SiteCode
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

const availabilityBackground = 'bg-brand-50'
const selectedChoiceClass = `border-brand-600 ${availabilityBackground} text-brand-800 ring-1 ring-inset ring-brand-600/20`

function draftAtSite(
  draft: DraftDay,
  site: SiteCode,
  sites: SiteWithHours[],
  weekday: number,
): DraftDay {
  const opening = hoursFor(sites, site, weekday)
  const halfDay = draft.halfDay
  const morning = halfDayRange('morning', opening)
  const afternoon = halfDayRange('afternoon', opening)
  if (draft.kind === 'all_day' && !halfDay && !openForFullDay(opening)) {
    const availableHalf = morning.start < morning.end ? 'morning' : 'afternoon'
    return { kind: 'all_day', halfDay: availableHalf, ...halfDayRange(availableHalf, opening), site }
  }
  const range = halfDay ? halfDayRange(halfDay, opening) : { start: opening.open, end: opening.close }
  if (draft.kind !== 'slot' && !draft.customHours) return { ...draft, ...range, site }

  const previous = hoursFor(sites, draft.site, weekday)
  const previousRange = halfDay
    ? halfDayRange(halfDay, previous)
    : { start: previous.open, end: previous.close }
  const starts = slotTimes(halfDay ? range : morning).slice(0, -1)
  const ends = slotTimes(halfDay ? range : afternoon).slice(1)
  const start = draft.start !== previousRange.start && starts.includes(draft.start)
    ? draft.start
    : range.start
  const end = draft.end !== previousRange.end && ends.includes(draft.end) && draft.end > start
    ? draft.end
    : range.end
  return { ...draft, site, start, end }
}

function SlotHours({
  draft,
  range,
  endRange = range,
  showTitle = true,
  suggested = false,
  onChange,
}: {
  draft: DraftDay
  range: HourRange
  endRange?: HourRange
  showTitle?: boolean
  suggested?: boolean
  onChange: (times: HourRange) => void
}) {
  const errorId = useId()
  const startOptions = slotTimes(range).slice(0, -1)
  const endOptions = slotTimes(endRange).slice(1)
  const closed = startOptions.length === 0 || endOptions.length === 0
  const error = closed
    ? 'Ce site est fermé pendant cette demi-journée.'
    : draft.start >= draft.end
      ? 'L’heure de fin doit être postérieure à l’heure de début.'
      : !startOptions.includes(draft.start) || !endOptions.includes(draft.end)
        ? 'Ce créneau est en dehors des horaires actuels du site.'
        : null

  return (
    <div
      role="group"
      aria-label={showTitle ? 'Horaires' : 'Horaires du second créneau'}
      className={cn('rounded-xl px-2 py-2 sm:px-3', !suggested && availabilityBackground)}
    >
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2 text-sm font-medium text-stone-600 sm:gap-x-3">
        {showTitle && <p>Horaires</p>}
        {([
          { key: 'start', label: 'de', options: startOptions },
          { key: 'end', label: 'à', options: endOptions },
        ] as const).map(({ key, label, options }) => (
          <label key={key} className="flex items-center gap-0.5 sm:gap-2">
            <span>{label}</span>
            <span className="relative w-[4.5rem] sm:w-24">
              <select
                className="input min-h-11 appearance-none py-2 pl-2 pr-4 text-base tabular-nums sm:px-3"
                value={draft[key]}
                onChange={(event) => onChange({ start: draft.start, end: draft.end, [key]: event.target.value })}
                disabled={closed}
                aria-invalid={!!error}
                aria-describedby={error ? errorId : undefined}
              >
                {!options.includes(draft[key]) && (
                  <option value={draft[key]} disabled>{draft[key]} (hors horaires)</option>
                )}
                {options.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-0.5 top-1/2 h-3 w-2.5 -translate-y-1/2 sm:right-2"
                aria-hidden
              />
            </span>
          </label>
        ))}
      </div>
      {error && <p id={errorId} className="mt-1.5 text-sm text-red-700">{error}</p>}
    </div>
  )
}

interface DayEditorProps {
  token: string
  savedAt: string | null
  day: DayView
  dayDraft: DayDraft
  sites: SiteWithHours[]
  expanded: boolean
  onToggle: () => void
  changed: boolean
  suggested: boolean
  onChange: (draft: DayDraft, confirmed?: boolean) => void
  onAccept: () => void
  saving?: boolean
  accepting?: boolean
}

const choiceClass = 'flex min-h-12 items-center justify-center gap-1.5 rounded-xl border px-1.5 py-2 text-center text-base font-medium leading-tight transition'
const radioClass = 'cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-brand-700'

export function DayEditor({
  token,
  savedAt,
  day,
  dayDraft,
  sites,
  expanded,
  onToggle,
  changed,
  suggested,
  onChange,
  onAccept,
  saving = false,
  accepting = false,
}: DayEditorProps) {
  const editorId = useId()
  const current = dayDraft.main
  const opening = hoursFor(sites, current.site, day.weekday)
  const halfDay = current.halfDay
  const morning = halfDayRange('morning', opening)
  const afternoon = halfDayRange('afternoon', opening)
  const isFullDay = current.kind === 'all_day' && !halfDay
  const unavailableSelected = current.kind === 'unavailable' && (day.answered || changed)
  // Le préremplissage reste une proposition tant que le bénévole n'y touche pas :
  // le bouton qui porte la valeur proposée prend alors un fond jaune clair à
  // liseré jaune plus foncé, pour se distinguer d'une réponse enregistrée.
  const proposedAllDay = suggested && isFullDay
  const otherHalfDay = dayDraft.second?.halfDay

  const applyMain = (next: DraftDay) =>
    onChange({ ...dayDraft, main: next, second: dayDraft.second })

  const updateKind = (kind: 'all_day' | 'unavailable') => {
    onChange({ main: { kind, start: opening.open, end: opening.close, site: current.site } }, kind === 'unavailable' && !day.answered)
  }

  const selectHalfDay = (period: HalfDay) => {
    if (halfDay === period) {
      if (suggested) onChange(dayDraft, true)
      return
    }
    if (dayDraft.second?.halfDay === period) {
      onChange({ main: dayDraft.second, second: current })
      return
    }
    const range = halfDayRange(period, opening)
    applyMain({ kind: 'slot', ...range, site: current.site, halfDay: period })
  }

  const dayLabel = formatFullDayDate(day.date)
  let summary = 'Sans réponse'
  if (suggested) {
    summary = 'Proposition à valider'
  } else if (unavailableSelected) {
    summary = 'Indisponible'
  } else if (isFullDay || halfDay) {
    const choice = isFullDay ? 'Toute la journée'
      : otherHalfDay ? 'Matin et après-midi'
        : halfDay === 'morning' ? 'Matin' : 'Après-midi'
    const site = sites.find(({ code }) => code === current.site)?.name
    const secondSite = dayDraft.second?.site
    const otherSite = secondSite === current.site ? undefined : sites.find(({ code }) => code === secondSite)?.name
    summary = [choice, site, otherSite].filter(Boolean).join(' · ')
  }

  return (
    <article className="rounded-xl bg-white px-1.5 sm:px-2">
      <h3 aria-labelledby={`${editorId}-date`}>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={editorId}
          aria-labelledby={`${editorId}-date`}
          aria-describedby={`${editorId}-summary`}
          onClick={(event) => {
            const button = event.currentTarget
            onToggle()
            if (!expanded) requestAnimationFrame(() => button.scrollIntoView({ block: 'nearest' }))
          }}
          className="flex w-full scroll-mb-28 items-center justify-between gap-2 rounded-md py-2.5 text-left hover:bg-stone-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-700"
        >
          <span className="min-w-0">
            <span
              id={`${editorId}-date`}
              className={cn('block text-base font-semibold', expanded ? 'text-brand-800' : 'text-stone-900')}
            >
              {dayLabel}
            </span>
            <span
              id={`${editorId}-summary`}
              className={cn('flex flex-wrap items-center gap-x-1.5 text-sm font-normal', suggested ? 'text-amber-800' : 'text-stone-600')}
            >
              {suggested && <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />}
              {summary}
              {changed && <span className="text-amber-800">· À enregistrer</span>}
            </span>
          </span>
          <ChevronDown className={cn('h-5 w-5 shrink-0 text-brand-700', expanded && 'rotate-180')} aria-hidden />
        </button>
      </h3>
      <div id={editorId} hidden={!expanded}>
        {expanded && (
          <fieldset disabled={saving} className="min-w-0 pb-4">
            <legend className="sr-only">Disponibilité du {dayLabel.toLowerCase()}</legend>
            <div className="grid auto-rows-fr grid-cols-2 gap-2">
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
                const selected = halfDay === option.period || otherHalfDay === option.period
                const halfProposed = suggested && selected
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
                      choiceClass,
                      'disabled:opacity-50',
                      // Le liseré jaune remplace temporairement la bordure du
                      // choix, qui laisse sa place aux couleurs ambre.
                      halfProposed
                        ? 'border-amber-500 bg-amber-100 text-amber-900'
                        : selected
                          ? selectedChoiceClass
                          : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50',
                    )}
                  >
                    <Icon
                      className={cn(
                        'h-4 w-4 shrink-0 max-[359px]:hidden',
                        halfProposed
                          ? 'text-amber-700'
                          : selected
                            ? 'text-brand-700'
                            : 'text-stone-400',
                      )}
                      aria-hidden
                    />
                    <span className="max-w-full break-words">{option.label}</span>
                  </button>
                )
              })}

              <label
                data-proposed={proposedAllDay || undefined}
                className={cn(
                  choiceClass,
                  radioClass,
                  !openForFullDay(opening) && 'cursor-not-allowed opacity-50',
                  // Le bouton qui porte la valeur proposée se détache seul : fond
                  // jaune clair et liseré jaune plus foncé, comme le bandeau. Les
                  // variantes sont exclusives pour qu'aucune classe ne soit écrasée.
                  proposedAllDay
                    ? 'border-amber-500 bg-amber-100 text-amber-900'
                    : isFullDay
                      ? selectedChoiceClass
                      : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:bg-stone-50',
                )}
              >
                <input
                  type="radio"
                  name={`day-${day.date}`}
                  value="all_day"
                  checked={isFullDay}
                  disabled={!openForFullDay(opening)}
                  onClick={proposedAllDay ? () => onChange(dayDraft, true) : undefined}
                  onChange={() => updateKind('all_day')}
                  className="sr-only"
                />
                <Sun
                  className={cn(
                    'h-4 w-4 shrink-0 max-[359px]:hidden',
                    proposedAllDay
                      ? 'text-amber-700'
                      : isFullDay
                        ? 'text-brand-700'
                        : 'text-stone-400',
                  )}
                  aria-hidden
                />
                <span className="max-w-full break-words leading-tight">Toute la journée</span>
              </label>

              <label
                className={cn(
                  choiceClass,
                  radioClass,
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
                    'h-4 w-4 shrink-0 max-[359px]:hidden',
                    unavailableSelected ? 'text-stone-600' : 'text-stone-400',
                  )}
                  aria-hidden
                />
                <span className="leading-tight">Indisponible</span>
              </label>
            </div>

            <div className="mt-3">
              <SitePresencePicker
                token={token}
                date={day.date}
                savedAt={savedAt}
                sites={sites}
                site={current.site}
                label="Site de la journée"
                onChange={(site) => applyMain(draftAtSite(current, site, sites, day.weekday))}
              />
            </div>

            {(halfDay || isFullDay) && (
              <div className="mt-3">
                <SlotHours
                  draft={current}
                  range={halfDay ? halfDayRange(halfDay, opening) : morning}
                  endRange={isFullDay ? afternoon : undefined}
                  suggested={suggested}
                  onChange={(times) => applyMain(halfDay
                    ? { kind: 'slot', ...times, site: current.site, halfDay }
                    : {
                        kind: 'all_day',
                        ...times,
                        site: current.site,
                        customHours: times.start !== opening.open || times.end !== opening.close ? true : undefined,
                      })}
                />
              </div>
            )}

            {suggested && (
              <div className="mt-3 rounded-lg bg-amber-50/70 px-3 py-2 text-sm text-amber-800">
                <p className="flex items-start gap-2">
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>
                    Proposition d'après vos réponses passées. Si vous ne changez rien, ce
                    jour reste sans réponse.
                  </span>
                </p>
                <Button
                  type="button"
                  size="lg"
                  onClick={onAccept}
                  loading={accepting}
                  className="mt-2"
                  leftIcon={<Check className="h-4 w-4" aria-hidden />}
                >
                  {accepting ? 'Enregistrement…' : 'Valider'}
                </Button>
              </div>
            )}

            {halfDay && (
              <SecondHalfDay
                token={token}
                savedAt={savedAt}
                day={day}
                dayDraft={dayDraft}
                sites={sites}
                suggested={suggested}
                onChange={onChange}
              />
            )}
          </fieldset>
        )}
      </div>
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
  token,
  savedAt,
  day,
  dayDraft,
  sites,
  suggested,
  onChange,
}: {
  token: string
  savedAt: string | null
  day: DayView
  dayDraft: DayDraft
  sites: SiteWithHours[]
  suggested: boolean
  onChange: (draft: DayDraft) => void
}) {
  const mainHalf = dayDraft.main.halfDay
  const secondHalf: HalfDay = mainHalf === 'morning' ? 'afternoon' : 'morning'
  const second = dayDraft.second

  const rangeAt = (site: SiteCode) => halfDayRange(secondHalf, hoursFor(sites, site, day.weekday))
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
          onClick={() => updateSecond({ kind: 'slot', ...rangeAt(site), site, halfDay: secondHalf })}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-base font-medium text-stone-500 transition hover:bg-stone-50 hover:text-brand-700"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Ajouter aussi {secondHalf === 'morning' ? 'le matin' : 'l’après-midi'}
        </button>
      </div>
    )
  }

  return (
    <div className="mt-3 border-t border-dashed border-stone-200 pt-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-base font-semibold text-brand-800">
          Aussi disponible {secondHalf === 'morning' ? 'le matin' : 'l’après-midi'}
        </p>
        <button
          type="button"
          onClick={closeSecond}
          className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-stone-500 transition hover:bg-stone-50 hover:text-stone-800"
          aria-label="Retirer cette demi-journée"
        >
          <XCircle className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <div className="mt-2">
        <SlotHours
          draft={second}
          range={rangeAt(second.site)}
          showTitle={false}
          suggested={suggested}
          onChange={(times) => updateSecond({ kind: 'slot', ...times, site: second.site, halfDay: secondHalf })}
        />
      </div>

      <div className="mt-2">
        <SitePresencePicker
          token={token}
          date={day.date}
          savedAt={savedAt}
          sites={sites}
          site={second.site}
          label="Site"
          heading={<p className="mb-1 text-base font-medium text-stone-600">Site</p>}
          onChange={(site) => updateSecond(draftAtSite(second, site, sites, day.weekday))}
        />
      </div>
    </div>
  )
}
