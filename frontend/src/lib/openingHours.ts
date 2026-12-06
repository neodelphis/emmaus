import { minutesOf, timeFromMinutes } from './dates'
import type { HourRange, OpeningHours, SiteCode, SiteWithHours } from '../types'

export type HalfDay = 'morning' | 'afternoon'

const DEFAULT_HOURS = {
  open: '08:00',
  morning_end: '12:15',
  afternoon_start: '14:00',
  close: '18:00',
}

export function hoursFor(sites: SiteWithHours[], site: SiteCode, weekday: number): OpeningHours {
  return sites.find((item) => item.code === site)
    ?.opening_hours.find((item) => item.weekday === weekday) ?? { weekday, ...DEFAULT_HOURS }
}

export function halfDayRange(half: HalfDay, hours: OpeningHours): HourRange {
  return half === 'morning'
    ? { start: hours.open, end: hours.morning_end }
    : { start: hours.afternoon_start, end: hours.close }
}

export function openForFullDay(hours: OpeningHours): boolean {
  return hours.open < hours.morning_end && hours.afternoon_start < hours.close
}

export function middayBreak(hours: OpeningHours | null): HourRange | null {
  if (!hours || !openForFullDay(hours) || hours.morning_end >= hours.afternoon_start) return null
  return { start: hours.morning_end, end: hours.afternoon_start }
}

export function slotTimes({ start, end }: HourRange): string[] {
  if (start >= end) return []
  const values = [start]
  for (let minute = (Math.floor(minutesOf(start) / 30) + 1) * 30; minute < minutesOf(end); minute += 30) {
    values.push(timeFromMinutes(minute))
  }
  return [...values, end]
}
