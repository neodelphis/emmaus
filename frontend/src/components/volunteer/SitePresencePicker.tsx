import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Users, X } from 'lucide-react'
import { api } from '../../api'
import type { DayPresences, Site, SiteCode } from '../../types'
import { Button } from '../ui/Button'

interface SitePresencePickerProps {
  token: string
  date: string
  savedAt: string | null
  sites: Site[]
  site: SiteCode
  label: string
  heading?: ReactNode
  onChange: (site: SiteCode) => void
}

export function SitePresencePicker({
  token, date, savedAt, sites, site, label, heading, onChange,
}: SitePresencePickerProps) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const toggle = useRef<HTMLButtonElement>(null)

  function close() {
    setOpen(false)
    toggle.current?.focus()
  }

  return (
    <div onKeyDown={(event) => {
      if (open && event.key === 'Escape') close()
    }}>
      {heading}
      <div className="grid grid-cols-2 gap-2">
        <select
          className="input min-h-12 min-w-0 border-stone-200 px-2.5 py-2 text-base"
          aria-label={label}
          value={site}
          onChange={(event) => onChange(event.target.value as SiteCode)}
        >
          {sites.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
        </select>
        <button
          ref={toggle}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-sky-600 bg-white px-1.5 py-2 text-base font-semibold leading-tight text-sky-800 transition hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-700 aria-expanded:bg-sky-50"
          onClick={() => setOpen(!open)}
        >
          <Users className="h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">Présences</span>
        </button>
      </div>
      <section
        id={panelId}
        aria-labelledby={`${panelId}-title`}
        hidden={!open}
        className="mt-3 rounded-xl border border-sky-200 bg-sky-50 px-3 pb-3 pt-1"
      >
        {open && (
          <>
            <div className="flex items-center justify-between gap-2">
              <p id={`${panelId}-title`} className="text-base font-semibold text-sky-900">
                Présences déclarées {site === 'les-essarts' ? 'aux Essarts' : 'à Vairé'}
              </p>
              <button
                type="button"
                aria-label="Fermer les présences"
                onClick={close}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sky-800 hover:bg-sky-100"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <PresenceNames key={`${date}:${site}:${savedAt}`} token={token} date={date} site={site} />
          </>
        )}
      </section>
    </div>
  )
}

function PresenceNames({ token, date, site }: Pick<SitePresencePickerProps, 'token' | 'date' | 'site'>) {
  const [result, setResult] = useState<DayPresences | 'error' | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void api.getDayPresences(token, date, site, controller.signal).then(
      (names) => { if (!controller.signal.aborted) setResult(names) },
      () => { if (!controller.signal.aborted) setResult('error') },
    )
    return () => controller.abort()
  }, [token, date, site, attempt])

  if (result === 'error') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className="text-sm text-red-700">Impossible de charger les présences.</p>
        <Button type="button" size="sm" variant="subtle" onClick={() => {
          setResult(null)
          setAttempt((previous) => previous + 1)
        }}>Réessayer</Button>
      </div>
    )
  }
  if (result === null) {
    return <p role="status" className="text-sm text-stone-600">Chargement des présences…</p>
  }

  return (
    <dl aria-live="polite" className="grid gap-2 sm:grid-cols-2">
      {([
        ['Matin', result.matin],
        ['Après-midi', result.apres_midi],
      ] as const).map(([label, names]) => (
        <div key={label} className="min-w-0">
          <dt className="text-sm font-semibold text-sky-800">{label}</dt>
          <dd className="break-words text-base text-stone-800">
            {names.length
              ? [...names].sort((a, b) => a.localeCompare(b, 'fr')).join(', ')
              : <span className="text-sm text-stone-600">Aucune présence déclarée.</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
