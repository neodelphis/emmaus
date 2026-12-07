import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { daysToTimeline } from './planning'
import { DayTimelinePlanning } from '../components/admin/DayTimelinePlanning'
import { WeekPlanning, type PlanningDay, type PlanningEntry } from '../components/admin/WeekPlanning'
import type { HourRange, OpeningHours } from '../types'

const OPENING: OpeningHours = {
  weekday: 2,
  open: '08:00',
  close: '18:00',
  morning_end: '12:15',
  afternoon_start: '14:00',
}

function entry(
  id: string, morning: HourRange | null, afternoon: HourRange | null,
  mealEligible = false, mealExcluded = false,
): PlanningEntry {
  return {
    id,
    name: id,
    first_name: id,
    last_name: '',
    email: `${id}@demo.emmaus.fr`,
    isActive: true,
    morning,
    afternoon,
    mealEligible,
    mealExcluded,
  }
}

function day(overrides: Partial<PlanningDay> = {}): PlanningDay {
  return {
    date: '2026-12-01',
    weekday: 1,
    opening: OPENING,
    entries: [],
    isPast: false,
    ...overrides,
  }
}

const MORNING = { start: '08:00', end: '12:15' }
const AFTERNOON = { start: '14:00', end: '18:00' }

describe('daysToTimeline', () => {
  it('trace une journée complète en deux bandes de part et d’autre de la pause', () => {
    const [mapped] = daysToTimeline([day({
      entries: [entry('a', MORNING, AFTERNOON, true)],
    })])
    expect(mapped.availableCount).toBe(1)
    expect(mapped.entries).toMatchObject([
      { ...MORNING, mealEligible: true, continuation: false },
      { ...AFTERNOON, mealEligible: true, continuation: true },
    ])
  })

  it('conserve les heures réelles d’un créneau historique et son éligibilité au repas', () => {
    const [mapped] = daysToTimeline([
      day({ entries: [entry('midi', { start: '10:00', end: '16:00' }, null)] }),
    ])
    expect(mapped.entries).toHaveLength(1)
    expect(mapped.entries[0]).toMatchObject({ start: '10:00', end: '16:00', mealEligible: false })
  })
})

it('affiche les présences de chaque demi-journée par prénom quels que soient les horaires', () => {
  const markup = renderToStaticMarkup(createElement(WeekPlanning, {
    days: [day({
      entries: [
        entry('Zoé', MORNING, AFTERNOON, true),
        entry('Anne', { start: '10:00', end: '12:00' }, null),
        entry('Élodie', { start: '08:00', end: '09:00' }, null),
      ],
    })],
  }))
  const morning = markup.split('<section')[1]
  expect([...morning.matchAll(/>(Anne|Élodie|Zoé)</g)].map((match) => match[1]))
    .toEqual(['Anne', 'Élodie', 'Zoé'])
})

describe('repas dans le planning', () => {
  const entries = [
    entry('Camille', MORNING, AFTERNOON, true),
    entry('Dominique', MORNING, AFTERNOON, true, true),
    entry('Alex', { start: '08:00', end: '11:30' }, AFTERNOON),
  ]
  const actions = { onRemoveMeal: () => undefined, onAddMeal: () => undefined }

  it('conserve les inscriptions et masque les actions dans la liste des jours passés', () => {
    const past = day({ entries, isPast: true })
    for (const single of [false, true]) {
      const markup = renderToStaticMarkup(createElement(WeekPlanning, {
        days: [past], single, ...actions,
      }))
      expect(markup).toContain('>Camille<')
      expect(markup).toContain('>Dominique<')
      expect(markup).not.toContain('Retirer Camille du repas')
      expect(markup).not.toContain('Ajouter Dominique au repas')
    }
    const editable = renderToStaticMarkup(createElement(WeekPlanning, {
      days: [day({ entries })], ...actions,
    }))
    expect(editable).toContain('Retirer Camille du repas')
    expect(editable).toContain('Ajouter Dominique au repas')
  })

  it('conserve le repas sur le planning horaire passé en masquant le retrait', () => {
    for (const isPast of [true, false]) {
      const markup = renderToStaticMarkup(createElement(DayTimelinePlanning, {
        days: daysToTimeline([day({ entries, isPast })]), ...actions,
      }))
      expect(markup).toContain('Pause du midi : 12:15 – 14:00')
      expect(markup).toContain('repas 12:15 – 14:00 — 1 personne : Camille')
      expect(markup).toContain('repas 1')
      if (isPast) expect(markup).not.toContain('Retirer Camille du repas')
      else expect(markup).toContain('Retirer Camille du repas')
    }
  })
})
