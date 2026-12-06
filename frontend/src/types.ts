export type DayKind = 'unavailable' | 'all_day' | 'slot'
export type SavedDayKind = 'all_day' | 'slot'
export type SiteCode = 'vaire' | 'les-essarts'

export interface Site {
  code: SiteCode
  name: string
}

export interface SiteWithHours extends Site {
  opening_hours: OpeningHours[]
}

export interface DayAnswer {
  kind: SavedDayKind
  start: string | null
  end: string | null
  site: SiteCode | null
}

// Un jour comporte deux demi-journées indépendantes ; `null` = indisponible.
export interface HalfDayAnswers {
  matin: DayAnswer | null
  apres_midi: DayAnswer | null
}

export interface DayView {
  date: string
  weekday: number
  editable: boolean
  answered: boolean
  answer: HalfDayAnswers | null
  suggestion: HalfDayAnswers | null
}

export interface DayPresences {
  matin: string[]
  apres_midi: string[]
}

/** Réponse envoyée à l'API pour une demi-journée. */
export interface DaySavePayload {
  date: string
  matin?: HalfDayPayload | null
  apres_midi?: HalfDayPayload | null
}

export interface HalfDayPayload {
  kind: DayKind
  start?: string | null
  end?: string | null
  site?: SiteCode | null
}

export interface PeriodView {
  start: string
  end: string
  submitted: boolean
  submitted_at: string | null
  days: DayView[]
}

export interface OpeningHours {
  weekday: number
  open: string
  close: string
  morning_end: string
  afternoon_start: string
}

export interface HourRange {
  start: string
  end: string
}

export interface VolunteerAccess {
  volunteer_name: string
  first_name: string
  today: string
  default_site: SiteCode
  sites: SiteWithHours[]
  periods: PeriodView[]
}

export type AdminRole = 'admin' | 'super_admin'

export interface AdminUser {
  id: string
  email: string
  first_name: string | null
  last_name: string | null
  role: AdminRole
  gender: 'homme' | 'femme' | null
  last_site: SiteCode | null
}

export interface Volunteer {
  id: string
  name: string
  first_name: string
  last_name: string
  email: string | null
  gender: 'homme' | 'femme' | null
  default_site: SiteCode | null
  is_active: boolean
  has_link: boolean
  created_at: string
}

export interface VolunteerCreated extends Volunteer {
  link: string
}

export type WeekStatus = 'unanswered' | 'unavailable' | 'all_day' | 'slot'

export interface WeekDay {
  date: string
  weekday: number
  status: WeekStatus
  start: string | null
  end: string | null
  matin: HourRange | null
  apres_midi: HourRange | null
  meal_eligible: boolean
  meal_excluded: boolean
}

export interface WeekVolunteer {
  id: string
  name: string
  first_name: string
  last_name: string
  email: string | null
  is_active: boolean
  submitted: boolean
  days: WeekDay[]
}

export interface PeriodOption {
  start: string
  end: string
  is_current: boolean
}

export interface WeekView {
  period_start: string
  period_end: string
  today: string
  site: SiteCode
  opening_hours: OpeningHours[]
  options: PeriodOption[]
  volunteers: WeekVolunteer[]
}

export interface VolunteerPayload {
  first_name?: string
  last_name?: string
  email?: string | null
  gender?: 'homme' | 'femme'
  default_site?: SiteCode
  is_active?: boolean
}

/** Compte de démonstration proposé sur la page de connexion (hors production). */
export interface DemoAccount {
  label: string
  email: string
  password: string
  role: string
}

/** Bénévole de démonstration, avec son lien personnel direct. */
export interface DemoVolunteer {
  name: string
  link: string
  site: string | null
}

/** Raccourcis de connexion : toujours désactivés en production. */
export interface DemoAccounts {
  enabled: boolean
  admins: DemoAccount[]
  volunteers: DemoVolunteer[]
}
