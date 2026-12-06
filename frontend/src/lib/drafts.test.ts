import { describe, expect, it } from 'vitest'
import { buildDayPayload, buildPeriodDrafts } from './drafts'
import type { DayAnswer, DayView, HalfDayAnswers, PeriodView, SiteWithHours } from '../types'

const SITES: SiteWithHours[] = [
  {
    code: 'vaire',
    name: 'Vairé',
    opening_hours: [1, 2, 3, 4, 5].map((weekday) => ({
      weekday,
      open: '08:00',
      close: '18:00',
      morning_end: '12:15',
      afternoon_start: '14:00',
    })),
  },
  {
    code: 'les-essarts',
    name: 'Les Essarts',
    opening_hours: [1, 2, 3, 4, 5].map((weekday) => ({
      weekday,
      open: '09:00',
      close: '17:00',
      morning_end: '12:00',
      afternoon_start: '14:30',
    })),
  },
]

function allDay(site: 'vaire' | 'les-essarts' = 'vaire'): DayAnswer {
  return { kind: 'all_day', start: null, end: null, site }
}

function slot(
  start: string,
  end: string,
  site: 'vaire' | 'les-essarts' = 'vaire',
): DayAnswer {
  return { kind: 'slot', start, end, site }
}

function day(
  weekday: number,
  options: {
    answered?: boolean
    answer?: HalfDayAnswers | null
    suggestion?: HalfDayAnswers | null
  } = {},
): DayView {
  return {
    date: `2026-12-0${weekday}`,
    weekday,
    editable: true,
    answered: options.answered ?? (options.answer != null),
    answer: options.answer ?? null,
    suggestion: options.suggestion ?? null,
  }
}

function period(days: DayView[], submitted = false): PeriodView {
  return {
    start: days[0]?.date ?? '2026-12-01',
    end: '2026-12-05',
    submitted,
    submitted_at: null,
    days,
  }
}

describe('buildPeriodDrafts', () => {
  it('préremplit un jour sans réponse avec la proposition', () => {
    const { drafts, suggested } = buildPeriodDrafts(
      period([day(2, { suggestion: { matin: allDay(), apres_midi: null } })]),
      SITES,
      'vaire',
    )
    expect(drafts['2026-12-02'].main).toEqual({
      kind: 'all_day',
      halfDay: 'morning',
      start: '08:00',
      end: '12:15',
      site: 'vaire',
    })
    expect(suggested).toEqual(['2026-12-02'])
  })

  it('borne la proposition de Paul à 12 h 15 et enregistre uniquement le matin', () => {
    const date = '2026-12-02'
    const { drafts, suggested } = buildPeriodDrafts(
      period([day(2, { suggestion: { matin: slot('10:00', '16:00'), apres_midi: null } })]),
      SITES,
      'vaire',
    )
    expect(suggested).toEqual([date])
    expect(buildDayPayload(date, drafts[date])).toEqual({
      date,
      matin: { kind: 'slot', start: '10:00', end: '12:15', site: 'vaire' },
      apres_midi: null,
    })
  })

  it('borne une proposition aux heures du site et écarte un créneau sans recouvrement', () => {
    const { drafts, suggested } = buildPeriodDrafts(
      period([
        day(2, { suggestion: { matin: slot('08:00', '10:00', 'les-essarts'), apres_midi: null } }),
        day(3, { suggestion: { matin: slot('08:00', '09:00', 'les-essarts'), apres_midi: null } }),
      ]),
      SITES,
      'vaire',
    )
    expect(drafts['2026-12-02'].main.start).toBe('09:00')
    expect(drafts['2026-12-03'].main.kind).toBe('unavailable')
    expect(suggested).toEqual(['2026-12-02'])
  })

  it('laisse visibles les heures réelles d’une réponse historique déjà enregistrée', () => {
    const { drafts } = buildPeriodDrafts(
      period([day(2, { answer: { matin: slot('10:00', '16:00'), apres_midi: null } })], true),
      SITES,
      'vaire',
    )
    expect(drafts['2026-12-02'].main.end).toBe('16:00')
  })

  it("n'ajoute pas de préremplissage à une période déjà répondue", () => {
    const { drafts, suggested } = buildPeriodDrafts(
      period(
        [
          day(2, {
            answer: { matin: null, apres_midi: null },
            suggestion: { matin: allDay(), apres_midi: null },
          }),
        ],
        true,
      ),
      SITES,
      'vaire',
    )
    expect(drafts['2026-12-02'].main.kind).toBe('unavailable')
    expect(suggested).toEqual([])
  })

  it('laisse indisponible un jour sans historique', () => {
    const { drafts, suggested } = buildPeriodDrafts(
      period([day(3)]),
      SITES,
      'vaire',
    )
    expect(drafts['2026-12-03'].main.kind).toBe('unavailable')
    expect(suggested).toEqual([])
  })

  it("conserve la demi-journée quand la proposition n'a qu'un après-midi", () => {
    const { drafts } = buildPeriodDrafts(
      period([
        day(2, { suggestion: { matin: null, apres_midi: slot('14:00', '18:00') } }),
      ]),
      SITES,
      'vaire',
    )
    expect(drafts['2026-12-02'].main).toEqual({
      kind: 'slot',
      halfDay: 'afternoon',
      start: '14:00',
      end: '18:00',
      site: 'vaire',
    })
  })

  it("remet le matin en tête quand l'après-midi est saisi comme demi-journée principale", () => {
    const { drafts } = buildPeriodDrafts(
      period([
        day(2, {
          suggestion: { matin: slot('09:00', '12:00'), apres_midi: slot('14:00', '18:00') },
        }),
      ]),
      SITES,
      'vaire',
    )
    const draft = drafts['2026-12-02']
    expect(draft.main.start).toBe('09:00')
    expect(draft.second?.start).toBe('14:00')
  })

  it("ne retient qu'une demi-journée si la proposition en met deux le matin", () => {
    const { drafts, suggested } = buildPeriodDrafts(
      period([
        day(2, {
          suggestion: {
            matin: slot('09:00', '12:00'),
            apres_midi: slot('09:30', '12:00'),
          },
        }),
      ]),
      SITES,
      'vaire',
    )
    const draft = drafts['2026-12-02']
    expect(draft.main.start).toBe('09:00')
    expect(draft.second).toBeUndefined()
    expect(suggested).toEqual(['2026-12-02'])
  })

  it("conserve les deux demi-journées d'une réponse enregistrée sur des sites différents", () => {
    const { drafts, suggested } = buildPeriodDrafts(
      period(
        [
          day(2, {
            answer: {
              matin: slot('09:00', '12:00', 'vaire'),
              apres_midi: slot('14:00', '17:00', 'les-essarts'),
            },
          }),
        ],
        true,
      ),
      SITES,
      'vaire',
    )
    const draft = drafts['2026-12-02']
    expect(draft.main.site).toBe('vaire')
    expect(draft.second?.site).toBe('les-essarts')
    expect(suggested).toEqual([])
  })

  it("n'ouvre pas de seconde demi-journée pour une journée complète", () => {
    const { drafts } = buildPeriodDrafts(
      period([day(2, { suggestion: { matin: allDay(), apres_midi: allDay() } })]),
      SITES,
      'vaire',
    )
    expect(drafts['2026-12-02'].second).toBeUndefined()
  })

  it("marque comme préremplis les jours venus d'une proposition", () => {
    const { suggested } = buildPeriodDrafts(
      period([
        day(2, { suggestion: { matin: allDay(), apres_midi: null } }),
        day(3),
        day(4, { answer: { matin: slot('09:00', '12:00'), apres_midi: null } }),
      ]),
      SITES,
      'vaire',
    )
    expect(suggested).toEqual(['2026-12-02'])
  })

  it("garde les propositions sur les jours sans réponse d'une période partiellement renseignée", () => {
    const { suggested } = buildPeriodDrafts(
      period(
        [
          day(2, {
            answered: true,
            suggestion: { matin: allDay(), apres_midi: null },
          }),
          day(3, { suggestion: { matin: allDay(), apres_midi: null } }),
        ],
        true,
      ),
      SITES,
      'vaire',
    )
    expect(suggested).toEqual(['2026-12-03'])
  })

  it('ignore les jours clôturés', () => {
    const closed = { ...day(1, { suggestion: { matin: allDay(), apres_midi: null } }), editable: false }
    const { drafts, suggested } = buildPeriodDrafts(period([closed]), SITES, 'vaire')
    expect(drafts).toEqual({})
    expect(suggested).toEqual([])
  })
})

describe('buildDayPayload', () => {
  const date = '2026-12-08'

  it('envoie une journée complète sur le site choisi dans les deux demi-journées', () => {
    const main = { kind: 'all_day', start: '09:00', end: '17:00', site: 'les-essarts' } as const
    const half = { kind: 'all_day', site: 'les-essarts' }
    expect(buildDayPayload(date, { main })).toEqual({ date, matin: half, apres_midi: half })
  })

  it.each([
    { matin: allDay('les-essarts'), apres_midi: allDay('les-essarts') },
    { matin: allDay(), apres_midi: null },
    { matin: null, apres_midi: allDay() },
    { matin: allDay(), apres_midi: allDay('les-essarts') },
  ])('conserve les demi-journées et leurs sites après rechargement (%j)', (answer) => {
    const { drafts } = buildPeriodDrafts(
      period([{ ...day(1, { answer }), date }], true),
      SITES,
      'vaire',
    )
    expect(buildDayPayload(date, drafts[date])).toEqual({
      date,
      matin: answer.matin && { kind: 'all_day', site: answer.matin.site },
      apres_midi: answer.apres_midi && { kind: 'all_day', site: answer.apres_midi.site },
    })
  })
})
