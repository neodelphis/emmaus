import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  List,
  RefreshCw,
  Users,
} from 'lucide-react'
import { api, ApiError } from '../api'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { EmptyState } from '../components/ui/EmptyState'
import { PageHeader } from '../components/ui/PageHeader'
import {
  WeekPlanning,
  type PlanningDay,
  type PlanningEntry,
} from '../components/admin/WeekPlanning'
import {
  DayTimelinePlanning,
  type TimelineDay,
  type TimelineEntry,
} from '../components/admin/DayTimelinePlanning'
import { useAuth } from '../auth'
import { useToast } from '../toast'
import { cn } from '../lib/cn'
import { MEAL_LABEL } from '../lib/meal'
import {
  WEEKDAYS,
  addDays,
  formatDayDate,
  formatPeriodRange,
  formatShortDate,
  parseIsoDate,
  weekdayShort,
} from '../lib/dates'
import type { Site, SiteCode, WeekView } from '../types'

function availableCount(day: PlanningDay): number {
  return day.allDay.length + day.slots.length
}

/**
 * Convertit les jours du planning en bandes horaires pour la vue « Planning ».
 * Une journée complète devient une bande sur toute l'ouverture du site ; une
 * demi-journée garde ses horaires réels.
 */
function daysToTimeline(days: PlanningDay[]): TimelineDay[] {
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
        start: open,
        end: close,
        isAllDay: true,
        // Seule une journée complète ouvre droit au repas : les bandes de
        // demi-journée ne doivent jamais être comptées comme convives.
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
      weekday: day.weekday,
      opening: day.opening,
      entries,
    }
  })
}

interface MealRemovalTarget {
  volunteerId: string
  name: string
  date: string
}

type DayView = 'liste' | 'planning'

function DayViewTabs({
  value,
  onChange,
}: {
  value: DayView
  onChange: (next: DayView) => void
}) {
  const tabs: { id: DayView; label: string; icon: typeof List }[] = [
    { id: 'liste', label: 'Liste', icon: List },
    { id: 'planning', label: 'Planning', icon: CalendarRange },
  ]
  return (
    <div
      role="tablist"
      aria-label="Affichage du planning"
      className="mb-3 inline-flex rounded-xl border border-stone-200 bg-stone-100/70 p-1"
    >
      {tabs.map((tab) => {
        const selected = value === tab.id
        const Icon = tab.icon
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.id)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
              selected
                ? 'bg-white text-stone-900 shadow-sm'
                : 'text-stone-500 hover:text-stone-800',
            )}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden />
            {tab.label}
          </button>
        )
      })}
    </div>
  )
}

export function AdminWeekPage() {
  const toast = useToast()
  const { user, signIn } = useAuth()
  const [sites, setSites] = useState<Site[]>([])
  const [site, setSite] = useState<SiteCode | null>(user?.last_site ?? null)
  const [sitesLoading, setSitesLoading] = useState(true)
  const [requestedPeriod, setRequestedPeriod] = useState<string | null>(null)
  const [mealRemoval, setMealRemoval] = useState<MealRemovalTarget | null>(null)
  const [mealBusy, setMealBusy] = useState(false)
  const [data, setData] = useState<WeekView | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [dayFilter, setDayFilter] = useState<number | null>(null)
  const [mobileWeekday, setMobileWeekday] = useState<number | null>(null)
  const [dayView, setDayView] = useState<'liste' | 'planning'>('liste')
  const loadSequence = useRef(0)

  useEffect(() => {
    let cancelled = false
    setSitesLoading(true)
    api
      .listSites()
      .then((list) => {
        if (cancelled) return
        setSites(list)
        setSite((current) => {
          if (current && list.some((item) => item.code === current)) return current
          return list[0]?.code ?? null
        })
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(
            caught instanceof ApiError
              ? caught.message
              : 'Les sites n’ont pas pu être chargés.',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setSitesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const load = useCallback(async () => {
    if (!site) return
    const sequence = ++loadSequence.current
    setLoading(true)
    setError(null)
    try {
      const week = await api.getWeek(requestedPeriod ?? undefined, site)
      if (sequence === loadSequence.current) setData(week)
    } catch (caught) {
      if (sequence === loadSequence.current) {
        setError(
          caught instanceof ApiError
            ? caught.message
            : 'La semaine n’a pas pu être chargée.',
        )
      }
    } finally {
      if (sequence === loadSequence.current) setLoading(false)
    }
  }, [requestedPeriod, site])

  useEffect(() => {
    void load()
  }, [load])

  const weekDays = useMemo(() => {
    if (!data) return []
    return WEEKDAYS.map((weekday, index) => ({
      date: addDays(data.period_start, index),
      weekday: weekday.value,
    }))
  }, [data])

  const openingByWeekday = useMemo(() => {
    return new Map((data?.opening_hours ?? []).map((item) => [item.weekday, item]))
  }, [data])

  const planningDays = useMemo<PlanningDay[]>(() => {
    if (!data) return []
    return weekDays.map(({ date, weekday }) => {
      const allDay: PlanningEntry[] = []
      const slots: PlanningEntry[] = []
      let unavailableCount = 0

      for (const volunteer of data.volunteers) {
        const day = volunteer.days.find((item) => item.weekday === weekday)
        if (!day || day.status === 'unanswered') continue
        const entry: PlanningEntry = {
          id: volunteer.id,
          name: volunteer.name,
          email: volunteer.email,
          isActive: volunteer.is_active,
          start: day.start,
          end: day.end,
          mealExcluded: day.meal_excluded,
        }
        if (day.status === 'all_day') allDay.push(entry)
        else if (day.status === 'slot') slots.push(entry)
        else unavailableCount += 1
      }

      return {
        date,
        weekday,
        opening: openingByWeekday.get(weekday) ?? null,
        allDay,
        slots,
        unavailableCount,
        isClosed: date <= data.today,
      }
    })
  }, [data, openingByWeekday, weekDays])

  useEffect(() => {
    if (!data || weekDays.length === 0) return
    setMobileWeekday((current) => {
      if (current && weekDays.some((day) => day.weekday === current)) {
        return current
      }
      const todayInWeek =
        data.today >= data.period_start && data.today <= data.period_end
      if (todayInWeek) {
        const weekday = parseIsoDate(data.today).getDay() - 1
        if (weekDays.some((day) => day.weekday === weekday)) return weekday
      }
      return weekDays[0]?.weekday ?? null
    })
  }, [data, weekDays])

  const answeredCount = (data?.volunteers ?? []).filter(
    (volunteer) => volunteer.submitted,
  ).length
  const total = data?.volunteers.length ?? 0
  const periodLabel = data ? formatPeriodRange(data.period_start, data.period_end) : ''
  const siteName = sites.find((item) => item.code === site)?.name

  const changeSite = async (code: SiteCode) => {
    setSite(code)
    try {
      const updated = await api.updateLastSite(code)
      signIn(updated)
    } catch (caught) {
      toast.error(
        caught instanceof ApiError
          ? caught.message
          : 'Le site n’a pas pu être mémorisé.',
      )
    }
  }

  const desktopDays = useMemo(
    () =>
      dayFilter
        ? planningDays.filter((day) => day.weekday === dayFilter)
        : planningDays,
    [dayFilter, planningDays],
  )
  const mobileDay =
    planningDays.find((day) => day.weekday === mobileWeekday) ?? planningDays[0]

  const timelineDays = useMemo<TimelineDay[]>(() => daysToTimeline(desktopDays), [
    desktopDays,
  ])

  /** Le second affichage n'a de sens que sur une seule journée. */
  const showDayTabs = desktopDays.length === 1

  const requestMealRemoval = (entry: PlanningEntry, date: string) => {
    setMealRemoval({ volunteerId: entry.id, name: entry.name, date })
  }

  const confirmMealRemoval = async () => {
    if (!mealRemoval) return
    setMealBusy(true)
    try {
      await api.excludeVolunteerMeal(mealRemoval.volunteerId, mealRemoval.date)
      toast.success(`${mealRemoval.name} a été retiré du repas.`)
      setMealRemoval(null)
      await load()
    } catch (caught) {
      toast.error(
        caught instanceof ApiError
          ? caught.message
          : 'Le bénévole n’a pas pu être retiré du repas.',
      )
    } finally {
      setMealBusy(false)
    }
  }

  const addMeal = async (entry: PlanningEntry, date: string) => {
    try {
      await api.includeVolunteerMeal(entry.id, date)
      toast.success(`${entry.name} a été ajouté au repas.`)
      await load()
    } catch (caught) {
      toast.error(
        caught instanceof ApiError
          ? caught.message
          : 'Le bénévole n’a pas pu être ajouté au repas.',
      )
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Planning de la semaine"
        description={
          periodLabel
            ? `${siteName ? `${siteName} — ` : ''}Semaine ${periodLabel}`
            : 'Chargement de la semaine…'
        }
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <select
              className="input w-full bg-white py-2 text-sm sm:w-auto"
              aria-label="Choisir un site"
              value={site ?? ''}
              onChange={(event) => void changeSite(event.target.value as SiteCode)}
              disabled={sitesLoading || sites.length === 0}
            >
              {sites.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.name}
                </option>
              ))}
            </select>
            <select
              className="input w-full bg-white py-2 text-sm sm:w-auto"
              aria-label="Choisir une période"
              value={requestedPeriod ?? data?.period_start ?? ''}
              onChange={(event) => setRequestedPeriod(event.target.value)}
            >
              {(data?.options ?? []).map((option) => (
                <option key={option.start} value={option.start}>
                  {formatShortDate(option.start)} – {formatShortDate(option.end)}
                  {option.is_current ? ' (en cours)' : ''}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void load()}
              leftIcon={<RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />}
              aria-label="Actualiser la semaine"
            >
              <span className="hidden sm:inline">Actualiser</span>
            </Button>
          </div>
        }
      />

      {error ? (
        <Card className="p-6 text-center">
          <AlertTriangle className="mx-auto h-7 w-7 text-red-500" aria-hidden />
          <p className="mt-2 text-sm text-stone-600">{error}</p>
          <Button className="mt-4" variant="secondary" onClick={() => void load()}>
            Réessayer
          </Button>
        </Card>
      ) : loading && !data ? (
        <Card className="p-4" aria-busy="true">
          <div className="grid grid-cols-5 gap-2">
            {[0, 1, 2, 3, 4].map((index) => (
              <div key={index} className="space-y-2">
                <div className="h-14 animate-pulse rounded-lg bg-stone-100" />
                <div className="h-[26rem] animate-pulse rounded-lg bg-stone-100" />
              </div>
            ))}
          </div>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-stone-600">
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-4 w-4 text-stone-400" aria-hidden />
              <strong className="font-semibold text-stone-900">{total}</strong>
              bénévole{total > 1 ? 's' : ''}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-brand-600" aria-hidden />
              <strong className="font-semibold text-stone-900">{answeredCount}</strong>
              réponse{answeredCount > 1 ? 's' : ''}
            </span>
          </div>

          {total === 0 ? (
            <EmptyState
              icon={Users}
              title="Aucun bénévole à afficher"
              description="Ajoutez un bénévole pour commencer à recevoir des disponibilités."
              action={
                <Link
                  to="/admin/benevoles"
                  className="inline-flex rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800"
                >
                  Gérer les bénévoles
                </Link>
              }
            />
          ) : (
            <>
              <div className="hidden xl:block">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-stone-400">
                    <CalendarDays className="h-3.5 w-3.5" aria-hidden />
                    Filtrer par jour
                  </span>
                  <button
                    type="button"
                    onClick={() => setDayFilter(null)}
                    aria-pressed={dayFilter === null}
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-medium transition',
                      dayFilter === null
                        ? 'border-brand-700 bg-brand-700 text-white'
                        : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50',
                    )}
                  >
                    Tous
                  </button>
                  {planningDays.map((day) => (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => setDayFilter(day.weekday)}
                      aria-pressed={dayFilter === day.weekday}
                      className={cn(
                        'rounded-full border px-3 py-1 text-xs font-medium transition',
                        dayFilter === day.weekday
                          ? 'border-brand-700 bg-brand-700 text-white'
                          : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50',
                      )}
                    >
                      {weekdayShort(day.weekday).replace('.', '')}
                      <span
                        className={cn(
                          'ml-1.5 rounded-full px-1.5 py-0.5 text-[10px]',
                          dayFilter === day.weekday
                            ? 'bg-white/15 text-white'
                            : 'bg-stone-100 text-stone-500',
                        )}
                      >
                        {availableCount(day)}
                      </span>
                    </button>
                  ))}
                </div>
                {showDayTabs && (
                  <DayViewTabs value={dayView} onChange={setDayView} />
                )}
                {dayView === 'planning' && showDayTabs ? (
                  <DayTimelinePlanning
                    days={timelineDays}
                    onRemoveMeal={requestMealRemoval}
                  />
                ) : (
                  <WeekPlanning
                    days={desktopDays}
                    single={desktopDays.length === 1}
                    onRemoveMeal={requestMealRemoval}
                    onAddMeal={(entry, date) => void addMeal(entry, date)}
                  />
                )}
              </div>

              <div className="xl:hidden">
                <div className="mb-2 grid grid-cols-5 gap-1.5">
                  {planningDays.map((day) => {
                    const selected = mobileDay?.weekday === day.weekday
                    return (
                      <button
                        key={day.date}
                        type="button"
                        onClick={() => setMobileWeekday(day.weekday)}
                        aria-pressed={selected}
                        className={cn(
                          'flex flex-col items-center rounded-xl border px-1 py-2 text-center transition',
                          selected
                            ? 'border-brand-700 bg-brand-700 text-white shadow-sm'
                            : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50',
                        )}
                      >
                        <span className="text-[11px] font-semibold leading-tight">
                          {weekdayShort(day.weekday).replace('.', '')}
                        </span>
                        <span
                          className={cn(
                            'text-[10px] leading-tight',
                            selected ? 'text-brand-100' : 'text-stone-400',
                          )}
                        >
                          {formatShortDate(day.date)}
                        </span>
                        <span
                          className={cn(
                            'mt-0.5 text-[10px] font-medium leading-tight',
                            selected ? 'text-white' : 'text-brand-700',
                          )}
                        >
                          {availableCount(day)} dispo.
                        </span>
                      </button>
                    )
                  })}
                </div>
                <DayViewTabs value={dayView} onChange={setDayView} />
                {mobileDay &&
                  (dayView === 'planning' ? (
                    <DayTimelinePlanning
                      days={daysToTimeline([mobileDay])}
                      onRemoveMeal={requestMealRemoval}
                    />
                  ) : (
                    <WeekPlanning
                      days={[mobileDay]}
                      single
                      onRemoveMeal={requestMealRemoval}
                      onAddMeal={(entry, date) => void addMeal(entry, date)}
                    />
                  ))}
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-stone-500">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-brand-200" />
                    Toute la journée
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-sky-200" />
                    Créneau
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-amber-200" />
                    Repas
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-stone-200" />
                    Indisponible (non affiché)
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-stone-400">
                  {showDayTabs && dayView === 'planning' ? (
                    <>
                      Chaque bande représente la présence d'un bénévole : elle commence à
                      l'heure d'arrivée et finit à l'heure de départ, avec ses initiales
                      en haut. Survolez une bande pour afficher le nom complet et les
                      horaires. Un créneau qui chevauche 13:00 (ligne pointillée) est
                      découpé en deux bandes. Le bloc Repas indique le nombre de personnes
                      inscrites au repas de {MEAL_LABEL}.
                    </>
                  ) : (
                    <>
                      Les bénévoles sont listés par demi-journée. Un créneau qui chevauche
                      13:00 apparaît dans les deux listes avec ses horaires réels. Les
                      journées entières apparaissent sur fond vert dans les deux listes et
                      sont inscrites au repas de {MEAL_LABEL} par défaut ; le retrait du
                      repas demande une confirmation. Les bénévoles indisponibles ne sont
                      pas listés : leur nombre est indiqué dans l'en-tête de chaque jour.
                      {showDayTabs &&
                        ' L\'onglet Planning propose un affichage horaire de la journée.'}
                    </>
                  )}
                </p>
              </div>
            </>
          )}
        </>
      )}
      <ConfirmDialog
        open={mealRemoval !== null}
        title={
          mealRemoval
            ? `Retirer ${mealRemoval.name} du repas ?`
            : 'Retirer du repas ?'
        }
        description={
          mealRemoval
            ? `${mealRemoval.name} ne déjeunera pas sur place le ${formatDayDate(
                mealRemoval.date,
              )}. Vous pourrez l’ajouter de nouveau depuis le planning.`
            : ''
        }
        confirmLabel="Retirer du repas"
        onConfirm={() => void confirmMealRemoval()}
        onClose={() => setMealRemoval(null)}
        loading={mealBusy}
      />
    </div>
  )
}
