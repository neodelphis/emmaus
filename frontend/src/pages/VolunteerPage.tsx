import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Link2Off,
  Lock,
  RefreshCw,
  Save,
} from 'lucide-react'
import { api, ApiError } from '../api'
import { DayEditor, type DayDraft } from '../components/volunteer/DayEditor'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { FullPageLoader } from '../components/ui/Spinner'
import { Logo } from '../components/ui/Logo'
import { useToast } from '../toast'
import { formatDateTime, formatVolunteerWeek } from '../lib/dates'
import { cn } from '../lib/cn'
import { useHashToken } from '../lib/token'
import { buildDayPayload, buildPeriodDrafts } from '../lib/drafts'
import type { VolunteerAccess } from '../types'

function InvalidLink() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-stone-100 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Logo variant="dark" />
        </div>
        <Card className="p-6 text-center sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
            <Link2Off className="h-6 w-6" aria-hidden />
          </div>
          <h1 className="mt-4 text-xl font-bold text-stone-900">Lien personnel invalide</h1>
          <p className="mt-2 text-sm leading-relaxed text-stone-500">
            Ce lien n'est plus valable, ou il a été révoqué. Contactez l'équipe Emmaüs pour
            recevoir un nouveau lien personnel.
          </p>
        </Card>
        <p className="mt-6 text-center text-sm text-stone-400">
          Ne partagez jamais votre lien personnel.
        </p>
      </div>
    </div>
  )
}

export function VolunteerPage() {
  const token = useHashToken()
  const toast = useToast()
  const [access, setAccess] = useState<VolunteerAccess | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [invalidLink, setInvalidLink] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [periodWindow, setPeriodWindow] = useState(0)
  const [collapsedDays, setCollapsedDays] = useState<Set<string>>(new Set())
  const [drafts, setDrafts] = useState<Record<string, DayDraft>>({})
  const [chosenDays, setChosenDays] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState<{ proposalDate?: string } | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!token) {
      setInvalidLink(true)
      setLoading(false)
      return
    }
    setLoading(true)
    setLoadError(null)
    setInvalidLink(false)
    setAccess(null)
    setSelected(null)
    setCollapsedDays(new Set())
    setDrafts({})
    setChosenDays(new Set())
    try {
      const data = await api.getVolunteerAccess(token)
      setAccess(data)
      setSelected(data.periods[0]?.start ?? null)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 404) {
        setInvalidLink(true)
      } else {
        setLoadError(
          caught instanceof ApiError
            ? caught.message
            : 'Impossible de charger vos disponibilités.',
        )
      }
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    setPeriodWindow((current) =>
      Math.min(current, Math.max(0, (access?.periods.length ?? 0) - 2)),
    )
  }, [access?.periods.length])

  useEffect(() => {
    document.title = access
      ? `${access.volunteer_name} — Disponibilités`
      : 'Disponibilités Emmaüs'
  }, [access])

  const period = useMemo(() => {
    if (!access) return null
    return access.periods.find((item) => item.start === selected) ?? access.periods[0] ?? null
  }, [access, selected])

  const { drafts: baseline, suggested } = useMemo(
    () => access && period
      ? buildPeriodDrafts(period, access.sites, access.default_site)
      : { drafts: {}, suggested: [] },
    [period, access],
  )

  const visiblePeriods = useMemo(
    () => access?.periods.slice(periodWindow, periodWindow + 2) ?? [],
    [access, periodWindow],
  )
  const periodWindowMax = Math.max(0, (access?.periods.length ?? 0) - 2)

  const editableDays = useMemo(
    () => period?.days.filter((day) => day.editable) ?? [],
    [period],
  )
  const changedDays = new Set(
    editableDays.filter(({ date, answered }) => {
      if (chosenDays.has(date)) return true
      const draft = drafts[date]
      if (!draft || (!answered && draft.main.kind === 'unavailable')) return false
      return JSON.stringify(draft) !== JSON.stringify(baseline[date])
    }).map(({ date }) => date),
  )
  const dirty = changedDays.size > 0

  useEffect(() => {
    if (!dirty) return
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  if (invalidLink) {
    return <InvalidLink />
  }

  if (loading && !access) {
    return (
      <div className="min-h-screen bg-stone-100">
        <div className="bg-brand-950 pb-24 pt-6">
          <div className="mx-auto max-w-3xl px-4">
            <Logo />
          </div>
        </div>
        <FullPageLoader label="Chargement de vos disponibilités…" />
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-100 px-4">
        <Card className="w-full max-w-md p-6 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-red-500" aria-hidden />
          <h1 className="mt-3 text-xl font-semibold text-stone-900">
            Impossible de charger la page
          </h1>
          <p className="mt-2 text-sm text-stone-500">{loadError}</p>
          <Button size="lg" className="mt-5" onClick={() => void load()} leftIcon={<RefreshCw className="h-4 w-4" />}>
            Réessayer
          </Button>
        </Card>
      </div>
    )
  }

  if (!token || !access || !period) {
    return <InvalidLink />
  }

  const firstName = access.first_name
  const periodIndex = access.periods.indexOf(period)

  const selectPeriod = (start: string, windowStart = periodWindow) => {
    if (saving || start === period.start) return
    if (
      dirty &&
      !window.confirm(
        'Des modifications ne sont pas enregistrées. Changer de période les effacera. Continuer ?',
      )
    ) {
      return
    }
    setSelected(start)
    setCollapsedDays(new Set())
    setPeriodWindow(windowStart)
    setDrafts({})
    setChosenDays(new Set())
    setSaveError(null)
  }

  const navigateToPeriod = (index: number) => {
    selectPeriod(access.periods[index].start, Math.min(index, periodWindowMax))
  }

  const toggleDay = (date: string) => {
    setCollapsedDays((current) => {
      const next = new Set(current)
      if (next.has(date)) next.delete(date)
      else next.add(date)
      return next
    })
  }

  const updateDay = (date: string, draft: DayDraft, confirmed = false) => {
    setDrafts((current) => ({ ...current, [date]: draft }))
    if (confirmed || suggested.includes(date)) {
      setChosenDays((current) => new Set(current).add(date))
    }
  }

  const saveDays = async (proposalDate?: string) => {
    const dates = proposalDate ? [proposalDate] : [...changedDays]
    if (!token || saving || dates.length === 0) return
    setSaveError(null)
    let days
    try {
      days = dates.map((date) => buildDayPayload(date, drafts[date] ?? baseline[date], access.sites))
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Enregistrement impossible.'
      toast.error(message)
      return
    }
    setSaving({ proposalDate })
    try {
      const updated = await api.saveVolunteerPeriod(token, period.start, days)
      setAccess((current) =>
        current
          ? {
            ...current,
            periods: current.periods.map((item) =>
              item.start === updated.start ? updated : item,
            ),
          }
          : current,
      )
      setDrafts((current) => Object.fromEntries(
        Object.entries(current).filter(([date]) => !dates.includes(date)),
      ))
      setChosenDays((current) => new Set([...current].filter((date) => !dates.includes(date))))
      if (proposalDate) {
        toast.success('La proposition a été enregistrée.')
      } else {
        toast.success('Vos disponibilités ont été enregistrées.')
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    } catch (caught) {
      const message =
        caught instanceof ApiError
          ? caught.message
          : "L'enregistrement a échoué. Réessayez."
      setSaveError(message)
      toast.error(message)
      // La période n'est plus ouverte (ex. page restée ouverte après minuit) :
      // recharger pour afficher les jours réellement modifiables.
      if (!proposalDate && caught instanceof ApiError && caught.status === 409) {
        void load()
      }
    } finally {
      setSaving(null)
    }
  }

  return (
    <div className="min-h-screen bg-stone-100">
      <header className="relative overflow-hidden bg-brand-950 pb-24 pt-6 text-white">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand-500/20 blur-3xl"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -bottom-32 left-1/4 h-72 w-72 rounded-full bg-emerald-400/10 blur-3xl"
          aria-hidden
        />
        <div className="relative mx-auto max-w-3xl px-4">
          <Logo />
          <div className="mt-8">
            <p className="text-sm font-medium text-brand-200">Votre espace personnel</p>
            <h1 className="mt-1 text-page-title font-bold tracking-tight">
              Bonjour {firstName}
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-brand-100/80">
              Indiquez vos disponibilités.
            </p>
          </div>
        </div>
      </header>

      <main className="relative z-10 -mt-16 mx-auto max-w-3xl pb-12 sm:px-4">
        <div className="rounded-t-2xl bg-white px-3 pt-4 sm:rounded-2xl sm:border sm:border-stone-200 sm:px-6 sm:pt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="mt-0.5 text-xl font-semibold text-stone-900">
                {formatVolunteerWeek(period.start, period.end, 'title')}
              </h2>
            </div>
            <div aria-live="polite">
              {dirty ? (
                <Badge tone="amber">Modifications non enregistrées</Badge>
              ) : period.submitted ? (
                <Badge tone="green">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                  {editableDays.some((day) => !day.answered)
                    ? 'Réponse partielle'
                    : 'Réponse enregistrée'}
                </Badge>
              ) : (
                <Badge tone="amber">À renseigner</Badge>
              )}
            </div>
          </div>

          <nav aria-label="Semaines de disponibilité" className="-mx-1 mt-4 flex items-stretch gap-2 px-1">
            {periodIndex > 0 && (
              <button
                type="button"
                aria-label="Semaine précédente"
                disabled={saving !== null}
                onClick={() => navigateToPeriod(periodIndex - 1)}
                className="flex w-8 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-500 transition hover:border-stone-300 hover:bg-stone-50 disabled:opacity-50"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </button>
            )}
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
              {visiblePeriods.map((item) => {
                const isSelected = item.start === period.start
                return (
                  <button
                    key={item.start}
                    type="button"
                    disabled={saving !== null}
                    onClick={() => selectPeriod(item.start)}
                    aria-pressed={isSelected}
                    className={cn(
                      'min-w-0 rounded-xl border px-2.5 py-2 text-left transition',
                      isSelected
                        ? 'border-brand-700 bg-brand-700 text-white shadow-sm'
                        : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50',
                    )}
                  >
                    <span className="block text-base font-semibold leading-tight">
                      {formatVolunteerWeek(item.start, item.end, 'short')}
                    </span>
                  </button>
                )
              })}
            </div>
            {periodIndex < access.periods.length - 1 && (
              <button
                type="button"
                aria-label="Semaine suivante"
                disabled={saving !== null}
                onClick={() => navigateToPeriod(periodIndex + 1)}
                className="flex w-8 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-500 transition hover:border-stone-300 hover:bg-stone-50 disabled:opacity-50"
              >
                <ChevronRight className="h-4 w-4" aria-hidden />
              </button>
            )}
          </nav>

          {period.submitted_at && (
            <p className="mt-3 text-sm text-stone-400">
              Dernière modification : {formatDateTime(period.submitted_at)}
            </p>
          )}

          {saveError && (
            <div
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              role="alert"
            >
              {saveError}
            </div>
          )}

          {editableDays.length === 0 ? (
            <div className="mt-5 rounded-xl bg-stone-50 px-4 py-6 text-center text-sm text-stone-500">
              Cette période ne contient plus de jours modifiables.
            </div>
          ) : (
            <>
              <div className="mt-5 divide-y divide-stone-200 border-y border-stone-200">
                {editableDays.map((day) => {
                  const draft = drafts[day.date] ?? baseline[day.date]
                  if (!draft) return null
                  return (
                    <DayEditor
                      key={day.date}
                      token={token}
                      savedAt={period.submitted_at}
                      day={day}
                      dayDraft={draft}
                      sites={access.sites}
                      expanded={!collapsedDays.has(day.date)}
                      onToggle={() => toggleDay(day.date)}
                      changed={changedDays.has(day.date)}
                      suggested={suggested.includes(day.date) && !changedDays.has(day.date)}
                      onChange={(value, confirmed) => updateDay(day.date, value, confirmed)}
                      onAccept={() => void saveDays(day.date)}
                      saving={saving !== null}
                      accepting={saving?.proposalDate === day.date}
                    />
                  )
                })}
              </div>

              <div
                className={cn(
                  // Toujours visible en bas de l'écran, sur mobile comme sur ordinateur,
                  // pour éviter d'avoir à faire défiler la page jusqu'en bas du formulaire.
                  'sticky bottom-0 z-20 -mx-3 border-t px-3 py-3 shadow-[0_-8px_24px_-20px_rgba(0,0,0,0.45)] backdrop-blur sm:-mx-6 sm:rounded-b-2xl sm:px-6',
                  dirty ? 'border-brand-200 bg-white/95' : 'border-stone-200 bg-white/95',
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <p
                    className={cn(
                      'text-sm',
                      dirty ? 'font-medium text-brand-800' : 'text-stone-500',
                    )}
                    aria-live="polite"
                  >
                    {dirty
                      ? 'Modifications non enregistrées'
                      : period.submitted
                        ? 'Votre réponse est à jour.'
                        : 'Aucune réponse enregistrée pour cette période.'}
                  </p>
                  <Button
                    size="lg"
                    className="shrink-0"
                    onClick={() => void saveDays()}
                    loading={saving !== null && !saving.proposalDate}
                    // Grisé tant que rien n'a changé : l'action n'a de sens qu'après
                    // une modification.
                    disabled={!dirty || saving !== null}
                    leftIcon={<Save className="h-4 w-4" />}
                  >
                    Enregistrer
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="mt-6 flex flex-col items-center gap-2 px-3 text-center text-sm text-stone-400">
          <p className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5" aria-hidden />
            Ce lien est personnel, ne le partagez pas.
          </p>
        </div>

        <footer className="mt-8 border-t border-stone-200 pb-6 pt-5 text-center text-sm text-stone-500">
          <p>
            <a
              href="https://neodelphis.com/"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-brand-700 underline-offset-2 hover:underline"
            >
              Neodelphis
            </a>
            {' '}— Studio d'ingénierie en IA
          </p>
        </footer>
      </main>
    </div>
  )
}
