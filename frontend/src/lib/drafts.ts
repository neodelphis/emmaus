import type { DraftDay, DayDraft } from '../components/volunteer/DayEditor'
import { parseIsoDate } from './dates'
import { halfDayRange, hoursFor, slotTimes, type HalfDay } from './openingHours'
import type {
  DayAnswer,
  DaySavePayload,
  HalfDayPayload,
  PeriodView,
  SiteCode,
  SiteWithHours,
} from '../types'

export interface PeriodDrafts {
  drafts: Record<string, DayDraft>
  suggested: string[]
}

function toDraft(
  half: DayAnswer | null,
  sites: SiteWithHours[],
  defaultSite: SiteCode,
  weekday: number,
  halfDay: HalfDay,
  fromSuggestion: boolean,
): DraftDay | null {
  if (!half) return null
  const site = half.site ?? defaultSite
  const range = halfDayRange(halfDay, hoursFor(sites, site, weekday))
  if (fromSuggestion) {
    if (range.start >= range.end) return null
    if (half.kind === 'all_day') return { kind: 'all_day', halfDay, ...range, site }

    const choices = slotTimes(range)
    const start = choices.find((time) => time >= (half.start ?? range.start))
    const end = choices.filter((time) => time <= (half.end ?? range.end)).at(-1)
    if (!start || !end || start >= end) return null
    return { kind: 'slot', halfDay, start, end, site }
  }

  const start = half.start ?? range.start
  const end = half.end ?? range.end
  const kind = start === range.start && end === range.end ? half.kind : 'slot'
  return { kind, halfDay, start, end, site }
}

export function buildDayPayload(
  date: string,
  draft: DayDraft | undefined,
  sites: SiteWithHours[] = [],
): DaySavePayload {
  if (draft?.main.kind === 'all_day' && !draft.main.halfDay) {
    const { customHours, start, end, site } = draft.main
    if (customHours) {
      const hours = hoursFor(sites, site, parseIsoDate(date).getDay())
      return {
        date,
        matin: { kind: 'slot', start, end: hours.morning_end, site },
        apres_midi: { kind: 'slot', start: hours.afternoon_start, end, site },
      }
    }
    const fullHalf: HalfDayPayload = { kind: 'all_day', site }
    return { date, matin: fullHalf, apres_midi: fullHalf }
  }

  const payload: DaySavePayload = { date, matin: null, apres_midi: null }
  if (!draft || draft.main.kind === 'unavailable') return payload

  for (const half of [draft.main, draft.second]) {
    if (!half || half.kind === 'unavailable') continue
    if (half.start >= half.end) {
      throw new Error('L’heure de fin doit être postérieure à l’heure de début.')
    }
    const field = half.halfDay === 'afternoon' ? 'apres_midi' : 'matin'
    if (payload[field]) {
      throw new Error('Les deux horaires doivent être l’un le matin, l’autre l’après-midi.')
    }
    payload[field] = half.kind === 'all_day'
      ? { kind: 'all_day', site: half.site }
      : { kind: 'slot', start: half.start, end: half.end, site: half.site }
  }
  return payload
}

export function buildPeriodDrafts(
  period: PeriodView,
  sites: SiteWithHours[],
  defaultSite: SiteCode,
): PeriodDrafts {
  const drafts: Record<string, DayDraft> = {}
  const suggested: string[] = []

  for (const day of period.days) {
    if (!day.editable) continue

    const suggestion = day.answered ? null : day.suggestion
    const answer = suggestion ?? day.answer
    const fromSuggestion = suggestion !== null
    const morning = toDraft(answer?.matin ?? null, sites, defaultSite, day.weekday, 'morning', fromSuggestion)
    const afternoon = toDraft(answer?.apres_midi ?? null, sites, defaultSite, day.weekday, 'afternoon', fromSuggestion)
    const site = morning?.site ?? afternoon?.site ?? defaultSite
    const hours = hoursFor(sites, site, day.weekday)
    const sameSite = morning && afternoon && morning.site === afternoon.site
    const wholeDay = sameSite
      && morning.start < morning.end && afternoon.start < afternoon.end
      && morning.start >= hours.open && afternoon.end <= hours.close
      && morning.end === hours.morning_end && afternoon.start === hours.afternoon_start
    const defaultFullDay = wholeDay && morning.kind === 'all_day' && afternoon.kind === 'all_day'
    const customFullDay = wholeDay && !fromSuggestion && !defaultFullDay

    const main: DraftDay = defaultFullDay || customFullDay
      ? {
          kind: 'all_day',
          start: morning.start,
          end: afternoon.end,
          site,
          ...(customFullDay ? { customHours: true as const } : {}),
        }
      : morning ?? afternoon ?? { kind: 'unavailable', start: hours.open, end: hours.close, site }
    const second = morning && afternoon && !defaultFullDay && !customFullDay ? afternoon : undefined

    drafts[day.date] = { main, second }
    if (fromSuggestion && (morning || afternoon)) suggested.push(day.date)
  }

  return { drafts, suggested }
}
