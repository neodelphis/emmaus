import { HeartHandshake, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { Card } from '../components/ui/Card'
import { Logo } from '../components/ui/Logo'
import { PageHeader } from '../components/ui/PageHeader'
import { NEODELPHIS_URL } from '../lib/version'

export function AdminAboutPage() {
  const [versionLabel, setVersionLabel] = useState('Chargement de la version…')

  useEffect(() => {
    let active = true
    api.getVersion()
      .then(({ version }) => {
        if (active) setVersionLabel(`Version ${version}`)
      })
      .catch(() => {
        if (active) setVersionLabel('Version indisponible')
      })
    return () => { active = false }
  }, [])

  return (
    <div className="space-y-5">
      <PageHeader title="À propos" description="Application et hébergement." />

      <Card className="p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Logo variant="dark" />
          <p className="text-sm text-stone-500">Disponibilités des bénévoles</p>
        </div>

        <div className="mt-6 space-y-4 border-t border-stone-100 pt-6 text-base leading-relaxed text-stone-700">
          <div className="space-y-1">
            <p className="flex items-start gap-2.5">
              <HeartHandshake className="mt-1 h-4 w-4 shrink-0 text-brand-700" aria-hidden />
              <span>Application et hébergement proposés gracieusement par</span>
            </p>
            <p className="flex items-start gap-2.5">
              <Sparkles className="mt-1 h-4 w-4 shrink-0 text-brand-700" aria-hidden />
              <span>
                <a
                  href={NEODELPHIS_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-brand-700 underline-offset-2 hover:underline"
                >
                  Neodelphis
                </a>
                {" - Studio d'ingénierie en Intelligence Artificielle"}
              </span>
            </p>
          </div>
          <p role="status" className="rounded-xl bg-stone-50 px-3.5 py-2.5 text-sm font-medium tabular-nums text-stone-500">
            {versionLabel}
          </p>
        </div>
      </Card>
    </div>
  )
}
