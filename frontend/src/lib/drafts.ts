import type { DraftDay, DayDraft, HalfDay } from '../components/volunteer/DayEditor'
import { MIDDAY, minutesOf } from './dates'
import type {
  DayAnswer,
  DaySavePayload,
  DayView,
  HalfDayPayload,
  PeriodView,
  SiteCode,
  SiteWithHours,
} from '../types'

/** Brouillon d'une période ouvert à la saisie, et jours préremplis. */
export interface PeriodDrafts {
  drafts: Record<string, DayDraft>
  /** Jours qui afficheront encore la proposition : une fois enregistré, aucun. */
  suggested: string[]
  /** Jours dont le cadran vient d'une proposition, même laissés tels quels. */
  prefilled: string[]
}

function openingWindow(
  siteByCode: Map<SiteCode, SiteWithHours>,
  site: SiteCode,
  weekday: number,
): { open: string; close: string } {
  const window = siteByCode
    .get(site)
    ?.opening_hours.find((item) => item.weekday === weekday)
  return { open: window?.open ?? '08:00', close: window?.close ?? '18:00' }
}

function toDraft(
  half: DayAnswer | null,
  siteByCode: Map<SiteCode, SiteWithHours>,
  defaultSite: SiteCode,
  weekday: number,
  halfDay: HalfDay,
): DraftDay | null {
  if (!half) return null
  const site = half.site ?? defaultSite
  const { open, close } = openingWindow(siteByCode, site, weekday)
  if (half.kind === 'all_day') {
    return {
      kind: 'all_day',
      halfDay,
      start: halfDay === 'afternoon' && open < MIDDAY ? MIDDAY : open,
      end: halfDay === 'morning' && close > MIDDAY ? MIDDAY : close,
      site,
    }
  }
  return {
    kind: half.kind,
    start: half.start ?? open,
    end: half.end ?? close,
    site,
  }
}

/** Déplace une proposition dans la bonne moitié du jour, selon son heure de début. */
function relocationOf(draft: DraftDay): 'morning' | 'afternoon' | null {
  if (draft.kind !== 'slot') return null
  return minutesOf(draft.start) < minutesOf(MIDDAY) ? 'morning' : 'afternoon'
}

export function buildDayPayload(date: string, draft: DayDraft | undefined): DaySavePayload {
  if (draft?.main.kind === 'all_day' && !draft.main.halfDay) {
    const { customHours, start, end, site } = draft.main
    if (customHours) {
      return {
        date,
        matin: { kind: 'slot', start, end: MIDDAY, site },
        apres_midi: { kind: 'slot', start: MIDDAY, end, site },
      }
    }
    const fullHalf: HalfDayPayload = { kind: 'all_day', site }
    return { date, matin: fullHalf, apres_midi: fullHalf }
  }

  const payload: DaySavePayload = { date, matin: null, apres_midi: null }
  if (!draft || draft.main.kind === 'unavailable') return payload

  for (const half of [draft.main, draft.second]) {
    if (!half || half.kind === 'unavailable') continue
    if (half.kind === 'slot' && minutesOf(half.start) >= minutesOf(half.end)) {
      throw new Error('L’heure de fin doit être postérieure à l’heure de début.')
    }
    const halfDay = half.kind === 'all_day' ? half.halfDay : relocationOf(half)
    const field = halfDay === 'afternoon' ? 'apres_midi' : 'matin'
    if (payload[field]) {
      throw new Error('Les deux horaires doivent être l’un le matin, l’autre l’après-midi.')
    }
    payload[field] = half.kind === 'all_day'
      ? { kind: 'all_day', site: half.site }
      : { kind: 'slot', start: half.start, end: half.end, site: half.site }
  }
  return payload
}

/**
 * Construit les cadrans d'une période à partir des réponses et des propositions.
 *
 * Une période déjà répondue affiche ses réponses. Une période encore sans réponse
 * préremplit, jour par jour, la proposition de l'API ; les jours sans historique
 * restent « indisponible » comme aujourd'hui.
 *
 * Le site d'une demi-journée n'est pas un choix du bénévole dans ce brouillon : la
 * proposition reprise est rangée d'après son heure de début (coupure à 13:00) et non
 * d'après l'ordre des cadrans, sinon l'API la refuserait à l'enregistrement.
 */
export function buildPeriodDrafts(
  period: PeriodView,
  sites: SiteWithHours[],
  defaultSite: SiteCode,
): PeriodDrafts {
  const siteByCode = new Map(sites.map((item) => [item.code, item]))
  const drafts: Record<string, DayDraft> = {}
  const suggested: string[] = []
  const prefilled: string[] = []

  // Une proposition peut réunir deux créneaux du matin (ou deux de l'après-midi)
  // lorsqu'un historique de matinée rencontre une indisponibilité : une seule
  // demi-journée peut alors être préremplie.
  const mergeableSuggestion = (day: DayView) => {
    const suggestion = day.suggestion
    if (!suggestion) return null
    const morning = suggestion.matin
    const afternoon = suggestion.apres_midi
    if (
      morning &&
      afternoon &&
      morning.kind === 'slot' &&
      afternoon.kind === 'slot' &&
      relocationOf(toDraft(morning, siteByCode, defaultSite, day.weekday, 'morning')!) ===
        relocationOf(toDraft(afternoon, siteByCode, defaultSite, day.weekday, 'afternoon')!)
    ) {
      return { ...suggestion, apres_midi: null }
    }
    return suggestion
  }

  for (const day of period.days) {
    if (!day.editable) continue

    let answer = day.answer
    let fromSuggestion = false
    if (!answer && !period.submitted && day.suggestion) {
      answer = mergeableSuggestion(day)
      fromSuggestion = true
    }

    // Une demi-journée a un site et des horaires propres ; la première renseignée
    // ouvre le jour, la seconde est chargée dans le cadran « autre demi-journée ».
    const morning = toDraft(answer?.matin ?? null, siteByCode, defaultSite, day.weekday, 'morning')
    const afternoon = toDraft(
      answer?.apres_midi ?? null,
      siteByCode,
      defaultSite,
      day.weekday,
      'afternoon',
    )

    const fallbackSite = morning?.site ?? afternoon?.site ?? defaultSite
    const fallbackWindow = openingWindow(siteByCode, fallbackSite, day.weekday)
    const unavailable: DraftDay = {
      kind: 'unavailable',
      start: fallbackWindow.open,
      end: fallbackWindow.close,
      site: fallbackSite,
    }

    // Une journée complète sur un même site est un seul choix : elle ne doit pas
    // ouvrir le cadran « autre demi-journée ». Celui-ci n'apparaît que si les deux
    // demi-journées diffèrent réellement (autre site, ou horaires personnalisés).
    const sameSite = morning && afternoon && morning.site === afternoon.site
    const defaultFullDay = sameSite && morning.kind === 'all_day' && afternoon.kind === 'all_day'
    const customFullDay = sameSite && !fromSuggestion &&
      morning.kind === 'slot' && afternoon.kind === 'slot' &&
      morning.end === MIDDAY && afternoon.start === MIDDAY

    let main: DraftDay = defaultFullDay || customFullDay
      ? {
          kind: 'all_day',
          start: defaultFullDay ? fallbackWindow.open : morning.start,
          end: defaultFullDay ? fallbackWindow.close : afternoon.end,
          site: morning.site,
          ...(customFullDay ? { customHours: true as const } : {}),
        }
      : morning ?? afternoon ?? unavailable
    let second = morning && afternoon && !defaultFullDay && !customFullDay ? afternoon : undefined

    // L'API range la première demi-journée d'après son horaire : le matin doit
    // donc être en tête lorsque les deux créneaux sont horodatés.
    const firstHalf = relocationOf(main)
    const secondHalf = second ? relocationOf(second) : null
    if (second && firstHalf === 'afternoon' && secondHalf === 'morning') {
      ;[main, second] = [second, main]
    }

    drafts[day.date] = { main, ...(second ? { second } : {}) }
    if (fromSuggestion) {
      suggested.push(day.date)
      prefilled.push(day.date)
    }
  }
  return { drafts, suggested, prefilled }
}

/** Vrai si le jour provient d'une proposition et non d'une réponse enregistrée. */
export type SuggestedDays = ReadonlySet<string>

export function isSuggested(day: DayView, period: PeriodView, days: SuggestedDays): boolean {
  return !period.submitted && !day.answer && day.suggestion !== null && days.has(day.date)
}
