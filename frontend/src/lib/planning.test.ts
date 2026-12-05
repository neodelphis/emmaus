import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { daysToTimeline } from './planning'
import { DayTimelinePlanning } from '../components/admin/DayTimelinePlanning'
import { WeekPlanning, type PlanningDay } from '../components/admin/WeekPlanning'
import type { OpeningHours } from '../types'

const OPENING: OpeningHours = {
  weekday: 2,
  open: '08:00',
  close: '18:00',
}

function entry(id: string, start: string | null, end: string | null, mealExcluded = false) {
  return {
    id,
    name: id,
    first_name: id,
    last_name: '',
    email: `${id}@demo.emmaus.fr`,
    isActive: true,
    start,
    end,
    mealExcluded,
  }
}

function day(overrides: Partial<PlanningDay> = {}): PlanningDay {
  return {
    date: '2026-12-01',
    weekday: 1,
    opening: OPENING,
    allDay: [],
    slots: [],
    unavailableCount: 0,
    isPast: false,
    ...overrides,
  }
}

/** Comptage du repas tel que l'affiche le bloc de la vue Planning. */
function mealCount(
  entries: ReturnType<typeof daysToTimeline>[number]['entries'],
): number {
  return entries.filter((item) => item.isMealEligible && !item.mealExcluded)
    .length
}

describe('daysToTimeline', () => {
  it('marque une journée complète comme éligible au repas', () => {
    const [mapped] = daysToTimeline([day({ allDay: [entry('a', null, null)] })])
    expect(mapped.entries).toHaveLength(1)
    expect(mapped.entries[0].isAllDay).toBe(true)
    expect(mapped.entries[0].isMealEligible).toBe(true)
    // La bande d'une journée complète couvre toute l'ouverture du site.
    expect(mapped.entries[0].start).toBe('08:00')
    expect(mapped.entries[0].end).toBe('18:00')
  })

  it("n'ouvre pas le repas à une demi-journée, même si elle chevauche midi", () => {
    // Régression : un créneau 08:00–18:00 recouvre 12:30–13:30 sans donner
    // droit au repas, car seul un bénévole présent toute la journée déjeune.
    const [mapped] = daysToTimeline([
      day({ slots: [entry('midi', '10:00', '16:00')] }),
    ])
    expect(mapped.entries).toHaveLength(1)
    expect(mapped.entries[0].isAllDay).toBe(false)
    expect(mapped.entries[0].isMealEligible).toBe(false)
    expect(mealCount(mapped.entries)).toBe(0)
  })

  it('compte les convives comme la vue Liste sur une journée mixte', () => {
    const [mapped] = daysToTimeline([
      day({
        // Deux journées complètes, dont une retirée du repas.
        allDay: [entry('jour1', null, null), entry('jour2', null, null, true)],
        // Trois demi-journées, dont une couvrant entièrement la pause déjeuner.
        slots: [
          entry('matin', '08:00', '12:00'),
          entry('apresmidi', '14:00', '18:00'),
          entry('midi', '10:00', '16:00'),
        ],
      }),
    ])
    expect(mapped.entries).toHaveLength(5)
    // Seule jour1 déjeune : jour2 est exclue, les créneaux ne comptent pas.
    expect(mealCount(mapped.entries)).toBe(1)
    // La vue Liste ne transmet que les journées complètes au bloc repas.
    expect(
      mapped.entries.filter((item) => item.isAllDay && !item.mealExcluded),
    ).toHaveLength(1)
  })

  it('ignore un créneau sans horaires', () => {
    const [mapped] = daysToTimeline([day({ slots: [entry('vide', null, null)] })])
    expect(mapped.entries).toHaveLength(0)
  })

  it("n'ouvre jamais le repas à une demi-journée retirée du repas", () => {
    const [mapped] = daysToTimeline([
      day({ slots: [entry('midi', '10:00', '16:00', true)] }),
    ])
    expect(mapped.entries[0].mealExcluded).toBe(false)
    expect(mealCount(mapped.entries)).toBe(0)
  })
})

it('affiche les présences de chaque demi-journée par prénom quels que soient les horaires', () => {
  const markup = renderToStaticMarkup(createElement(WeekPlanning, {
    days: [day({
      allDay: [entry('Zoé', null, null)],
      slots: [entry('Anne', '10:00', '12:00'), entry('Élodie', '08:00', '09:00')],
    })],
  }))
  const morning = markup.split('<section')[1]
  expect([...morning.matchAll(/>(Anne|Élodie|Zoé)</g)].map((match) => match[1]))
    .toEqual(['Anne', 'Élodie', 'Zoé'])
})

describe('repas dans le planning', () => {
  const allDay = [entry('Camille', null, null), entry('Dominique', null, null, true)]
  const actions = { onRemoveMeal: () => undefined, onAddMeal: () => undefined }

  it('conserve les inscriptions et masque les actions dans la liste des jours passés', () => {
    const past = day({ allDay, isPast: true })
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
      days: [day({ allDay })], ...actions,
    }))
    expect(editable).toContain('Retirer Camille du repas')
    expect(editable).toContain('Ajouter Dominique au repas')
  })

  it('conserve le repas sur le planning horaire passé en masquant le retrait', () => {
    for (const isPast of [true, false]) {
      const markup = renderToStaticMarkup(createElement(DayTimelinePlanning, {
        days: daysToTimeline([day({ allDay, isPast })]), ...actions,
      }))
      expect(markup).toContain('Repas : Camille')
      if (isPast) expect(markup).not.toContain('Retirer Camille du repas')
      else expect(markup).toContain('Retirer Camille du repas')
    }
  })
})
