import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AlertCircle, Mail, ShieldCheck, UserPlus } from 'lucide-react'
import { api, ApiError } from '../api'
import { useAuth } from '../auth'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { Input, Select } from '../components/ui/Input'
import { PageHeader } from '../components/ui/PageHeader'
import { byFirstThenLastName } from '../lib/names'
import { useToast } from '../toast'
import type { AdminRole, AdminUser } from '../types'

function roleLabel(role: AdminRole): string {
  return role === 'super_admin' ? 'Administrateur principal' : 'Administrateur'
}

export function AdminAdministratorsPage() {
  const { user } = useAuth()
  const toast = useToast()
  const [admins, setAdmins] = useState<AdminUser[]>([])
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [gender, setGender] = useState<'homme' | 'femme' | ''>('')
  const [role, setRole] = useState<AdminRole>('admin')
  const [formError, setFormError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setListError(null)
    try {
      setAdmins((await api.listAdministrators()).sort(byFirstThenLastName))
    } catch (caught) {
      setListError(
        caught instanceof ApiError
          ? caught.message
          : 'Les comptes administrateurs n’ont pas pu être chargés.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const create = async (event: FormEvent) => {
    event.preventDefault()
    setFormError(null)
    if (password.length < 12) {
      setFormError('Le mot de passe doit contenir au moins 12 caractères.')
      return
    }
    if (password !== confirmation) {
      setFormError('Les deux mots de passe ne correspondent pas.')
      return
    }
    if (!gender) {
      setFormError('Le genre est obligatoire.')
      return
    }
    setCreating(true)
    try {
      await api.createAdministrator(
        email.trim(),
        password,
        gender,
        role,
        firstName.trim(),
        lastName.trim(),
      )
      toast.success('Le compte administrateur a été créé.')
      setEmail('')
      setPassword('')
      setConfirmation('')
      setFirstName('')
      setLastName('')
      setGender('')
      setRole('admin')
      await load()
    } catch (caught) {
      setFormError(
        caught instanceof ApiError ? caught.message : 'La création du compte a échoué.',
      )
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Administrateurs"
        description="Gérez les comptes ayant accès à l’administration et créez-en de nouveaux."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-stone-100 text-stone-600">
              <UserPlus className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <h2 className="text-xl font-semibold text-stone-900">Ajouter un administrateur</h2>
              <p className="mt-0.5 text-sm text-stone-500">
                Choisissez le rôle et les accès du nouveau compte.
              </p>
            </div>
          </div>

          <form className="mt-4 space-y-3" onSubmit={create}>
            {formError && (
              <div
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                role="alert"
              >
                {formError}
              </div>
            )}
            <Input
              label="Adresse courriel"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="collegue@exemple.fr"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Prénom (facultatif)"
                autoComplete="given-name"
                maxLength={80}
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
              />
              <Input
                label="Nom (facultatif)"
                autoComplete="family-name"
                maxLength={80}
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
              />
            </div>
            <Select
              label="Genre"
              required
              value={gender}
              onChange={(event) =>
                setGender(event.target.value as 'homme' | 'femme' | '')
              }
            >
              <option value="">Sélectionner…</option>
              <option value="homme">Homme</option>
              <option value="femme">Femme</option>
            </Select>
            <Select
              label="Rôle"
              required
              value={role}
              onChange={(event) => setRole(event.target.value as AdminRole)}
            >
              <option value="admin">Administrateur</option>
              <option value="super_admin">Administrateur principal</option>
            </Select>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Mot de passe"
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                hint="12 caractères minimum."
              />
              <Input
                label="Confirmation"
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
              />
            </div>
            <Button
              type="submit"
              loading={creating}
              leftIcon={<UserPlus className="h-4 w-4" />}
            >
              Créer le compte
            </Button>
          </form>
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-stone-100 px-5 py-4">
            <div>
              <h2 className="text-xl font-semibold text-stone-900">Comptes administrateurs</h2>
              <p className="mt-0.5 text-sm text-stone-500">
                Chaque compte peut réinitialiser son mot de passe par courriel.
              </p>
            </div>
            <Badge tone="stone">{admins.length}</Badge>
          </div>

          {listError && (
            <div className="flex items-start gap-2 px-5 py-4 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>{listError}</span>
            </div>
          )}

          {loading ? (
            <div className="space-y-2 p-5" aria-busy="true">
              {[0, 1, 2].map((index) => (
                <div key={index} className="h-12 animate-pulse rounded-xl bg-stone-100" />
              ))}
            </div>
          ) : admins.length === 0 && !listError ? (
            <div className="p-5">
              <EmptyState
                icon={ShieldCheck}
                title="Aucun compte à afficher"
                description="Créez le premier compte administrateur avec le formulaire ci-contre."
              />
            </div>
          ) : (
            <ul className="divide-y divide-stone-100">
              {admins.map((admin) => {
                const name = [admin.first_name, admin.last_name]
                  .filter(Boolean)
                  .join(' ')
                return (
                  <li key={admin.id} className="flex items-center gap-3 px-5 py-3.5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-stone-100 text-stone-500">
                      <Mail className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-medium text-stone-900">
                        {admin.email}
                      </p>
                      <p className="truncate text-sm text-stone-400">
                        {name ? `${name} · ` : ''}
                        {roleLabel(admin.role)}
                      </p>
                    </div>
                    {admin.id === user?.id && <Badge tone="green">Compte actuel</Badge>}
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      </div>

      <p className="text-sm text-stone-400">
        Une réinitialisation de mot de passe déconnecte immédiatement les sessions ouvertes
        avec l’ancien mot de passe.
      </p>
    </div>
  )
}
