import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { KeyRound, LogOut, ShieldCheck, UserCog } from 'lucide-react'
import { api, ApiError } from '../api'
import { useAuth } from '../auth'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { PageHeader } from '../components/ui/PageHeader'
import { useToast } from '../toast'

export function AdminAccountPage() {
  const { user, signIn, signOut } = useAuth()
  const toast = useToast()
  const [firstName, setFirstName] = useState(user?.first_name ?? '')
  const [lastName, setLastName] = useState(user?.last_name ?? '')
  const [gender, setGender] = useState<'homme' | 'femme' | ''>(
    user?.gender ?? '',
  )
  const [savingProfile, setSavingProfile] = useState(false)
  const isSuperAdmin = user?.role === 'super_admin'

  useEffect(() => {
    setFirstName(user?.first_name ?? '')
    setLastName(user?.last_name ?? '')
    setGender(user?.gender ?? '')
  }, [user?.first_name, user?.last_name, user?.gender])

  const saveProfile = async () => {
    setSavingProfile(true)
    try {
      const updated = await api.updateMe({
        gender: gender || undefined,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
      })
      signIn(updated)
      toast.success('Votre profil a été mis à jour.')
    } catch (caught) {
      toast.error(
        caught instanceof ApiError
          ? caught.message
          : 'Le profil n’a pas pu être enregistré.',
      )
    } finally {
      setSavingProfile(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Mon compte"
        description="Gérez vos informations personnelles et votre session."
      />

      <div className="grid grid-cols-1 gap-4">
        <Card className="p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <UserCog className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <h2 className="text-xl font-semibold text-stone-900">Mon compte</h2>
              <p className="mt-0.5 text-sm text-stone-500">
                {user?.gender === 'femme'
                  ? 'Vous êtes connectée'
                  : 'Vous êtes connecté'}{' '}
                avec un compte administrateur.
              </p>
            </div>
          </div>

          <dl className="mt-5 space-y-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-stone-50 px-3.5 py-3">
              <dt className="text-stone-500">Adresse courriel</dt>
              <dd className="min-w-0 break-words font-medium text-stone-900">{user?.email}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-stone-50 px-3.5 py-3">
              <dt className="text-stone-500">Rôle</dt>
              <dd>
                <Badge tone={isSuperAdmin ? 'green' : 'stone'}>
                  <ShieldCheck className="h-3 w-3" aria-hidden />
                  {isSuperAdmin ? 'Administrateur principal' : 'Administrateur'}
                </Badge>
              </dd>
            </div>
          </dl>

          <div className="mt-4 rounded-xl bg-stone-50 px-3.5 py-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Prénom"
                autoComplete="given-name"
                maxLength={80}
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
                disabled={savingProfile}
              />
              <Input
                label="Nom"
                autoComplete="family-name"
                maxLength={80}
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
                disabled={savingProfile}
              />
            </div>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div className="w-full sm:max-w-[12rem]">
                <label htmlFor="account-gender" className="field-label">
                  Genre
                </label>
                <select
                  id="account-gender"
                  className="input bg-white"
                  value={gender}
                  onChange={(event) =>
                    setGender(event.target.value as 'homme' | 'femme' | '')
                  }
                  disabled={savingProfile}
                >
                  <option value="">Non renseigné</option>
                  <option value="homme">Homme</option>
                  <option value="femme">Femme</option>
                </select>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void saveProfile()}
                loading={savingProfile}
              >
                Enregistrer
              </Button>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <Link
              to="/admin/mot-de-passe-oublie"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-base font-semibold text-stone-800 transition hover:bg-stone-50"
            >
              <KeyRound className="h-4 w-4 shrink-0" aria-hidden />
              Changer mon mot de passe
            </Link>
            <Button
              variant="ghost"
              onClick={() => void signOut()}
              leftIcon={<LogOut className="h-4 w-4" />}
            >
              Se déconnecter
            </Button>
          </div>
        </Card>
      </div>
    </div>
  )
}
