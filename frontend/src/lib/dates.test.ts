import { describe, expect, it } from 'vitest'
import { formatFullDayDate, formatVolunteerWeek } from './dates'

describe('Dates des disponibilités bénévoles', () => {
  it.each([
    ['2026-12-15', '2026-12-19', 'Du 14 au 20 décembre 2026', '14 au 20 déc.'],
    ['2026-12-01', '2026-12-05', 'Du 30 novembre au 6 décembre 2026', '30 nov. au 6 déc.'],
    ['2026-12-29', '2027-01-02', 'Du 28 décembre 2026 au 3 janvier 2027', '28 déc. au 3 janv.'],
  ])('affiche la semaine civile de la période du %s au %s', (start, end, title, short) => {
    expect(formatVolunteerWeek(start, end, 'title')).toBe(title)
    expect(formatVolunteerWeek(start, end, 'short')).toBe(short)
  })

  it('inclut le jour, le mois et l’année dans le libellé d’un jour', () => {
    expect(formatFullDayDate('2026-12-15')).toBe('Mardi 15 décembre 2026')
  })
})
