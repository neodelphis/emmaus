import { useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useMatch } from 'react-router-dom'
import { api } from './api'
import { AuthProvider, useAuth } from './auth'
import { PublicDemoContext } from './demo'
import { ToastProvider } from './toast'
import { ProtectedRoute } from './components/ProtectedRoute'
import { RequireSuperAdmin } from './components/RequireSuperAdmin'
import { AdminLayout } from './components/admin/AdminLayout'
import { AdminLoginPage } from './pages/AdminLoginPage'
import { ForgotPasswordPage } from './pages/ForgotPasswordPage'
import { ResetPasswordPage } from './pages/ResetPasswordPage'
import { VolunteerPage } from './pages/VolunteerPage'
import { AdminWeekPage } from './pages/AdminWeekPage'
import { AdminVolunteersPage } from './pages/AdminVolunteersPage'
import { AdminHoursPage } from './pages/AdminHoursPage'
import { AdminAccountPage } from './pages/AdminAccountPage'
import { AdminAdministratorsPage } from './pages/AdminAdministratorsPage'
import { AdminAboutPage } from './pages/AdminAboutPage'
import { NotFoundPage } from './pages/NotFoundPage'

function DemoBanner() {
  const { user } = useAuth()
  const adminPage = useMatch('/admin/*')
  return (
    <p className={`border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-950 ${user && adminPage ? 'md:pl-64' : ''}`}>
      <strong>Site de démonstration</strong> · Données fictives et partagées. Remise à zéro chaque jour à 4 h, heure de Paris.
    </p>
  )
}

export default function App() {
  const [publicDemo, setPublicDemo] = useState(false)
  useEffect(() => {
    void api.getDemoStatus()
      .then(({ public_demo }) => setPublicDemo(public_demo))
      .catch(() => undefined)
  }, [])

  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <PublicDemoContext.Provider value={publicDemo}>
            {publicDemo && <DemoBanner />}
            <Routes>
              <Route path="/" element={<Navigate to="/admin/semaine" replace />} />
              <Route path="/b" element={<VolunteerPage />} />
              <Route path="/admin/connexion" element={<AdminLoginPage />} />
              <Route path="/admin/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
              <Route path="/admin/reinitialiser" element={<ResetPasswordPage />} />
              <Route path="/admin" element={<ProtectedRoute />}>
                <Route element={<AdminLayout />}>
                  <Route index element={<Navigate to="semaine" replace />} />
                  <Route path="semaine" element={<AdminWeekPage />} />
                  <Route path="benevoles" element={<AdminVolunteersPage />} />
                  <Route
                    path="horaires"
                    element={
                      <RequireSuperAdmin>
                        <AdminHoursPage />
                      </RequireSuperAdmin>
                    }
                  />
                  <Route
                    path="administrateurs"
                    element={
                      <RequireSuperAdmin>
                        <AdminAdministratorsPage />
                      </RequireSuperAdmin>
                    }
                  />
                  <Route path="compte" element={<AdminAccountPage />} />
                  <Route path="a-propos" element={<AdminAboutPage />} />
                </Route>
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </PublicDemoContext.Provider>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  )
}
