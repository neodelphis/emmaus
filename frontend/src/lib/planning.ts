import type { PlanningDay } from '../components/admin/WeekPlanning'
import type {
  TimelineDay,
  TimelineEntry,
} from '../components/admin/DayTimelinePlanning'

/**
 * Convertit les jours du planning en bandes horaires pour la vue « Planning ».
 * La présence utilise ses horaires réels, ou l'ouverture du site pour une
 * journée complète sans horaires personnalisés.
 *
 * Seule une journée complète donne droit au repas de midi : les bandes de
 * demi-journée sont marquées non éligibles afin de ne jamais être comptées
 * comme convives, comme dans la vue Liste.
 */
export function daysToTimeline(days: PlanningDay[]): TimelineDay[] {
  return days.map((day) => {
    const open = day.opening?.open ?? '08:00'
    const close = day.opening?.close ?? '18:00'
    const entries: TimelineEntry[] = []

    for (const allDay of day.allDay) {
      entries.push({
        id: allDay.id,
        name: allDay.name,
        email: allDay.email,
        isActive: allDay.isActive,
        start: allDay.start ?? open,
        end: allDay.end ?? close,
        isAllDay: true,
        isMealEligible: true,
        mealExcluded: allDay.mealExcluded,
      })
    }
    for (const slot of day.slots) {
      if (!slot.start || !slot.end) continue
      entries.push({
        id: `${slot.id}-${slot.start}`,
        name: slot.name,
        email: slot.email,
        isActive: slot.isActive,
        start: slot.start,
        end: slot.end,
        isAllDay: false,
        isMealEligible: false,
        mealExcluded: false,
      })
    }

    return {
      date: day.date,
      availableCount: day.allDay.length + day.slots.length,
      opening: day.opening,
      isPast: day.isPast,
      entries,
    }
  })
}
