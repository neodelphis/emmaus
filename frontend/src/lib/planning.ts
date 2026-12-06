import type { PlanningDay } from '../components/admin/WeekPlanning'
import type { TimelineDay } from '../components/admin/DayTimelinePlanning'

/** Chaque demi-journée conserve ses horaires réels sur le graphique. */
export function daysToTimeline(days: PlanningDay[]): TimelineDay[] {
  return days.map((day) => ({
    date: day.date,
    availableCount: day.entries.length,
    opening: day.opening,
    isPast: day.isPast,
    entries: day.entries.flatMap((entry) =>
      (['morning', 'afternoon'] as const).flatMap((half) => {
        const presence = entry[half]
        if (!presence) return []
        return [{
          id: entry.id,
          name: entry.name,
          email: entry.email,
          isActive: entry.isActive,
          ...presence,
          mealEligible: entry.mealEligible,
          mealExcluded: entry.mealExcluded,
          continuation: half === 'afternoon' && entry.morning !== null,
        }]
      }),
    ),
  }))
}
