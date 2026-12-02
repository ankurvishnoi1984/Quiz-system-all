import { useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AdminOnlyRoute } from './components/auth/AdminOnlyRoute'
import { SuperAdminOnlyRoute } from './components/auth/SuperAdminOnlyRoute'
import { RequireActivePlan } from './components/auth/RequireActivePlan'
import { RequireRight } from './components/auth/RequireRight'
import DepartmentAnalyticsPage from './pages/DepartmentAnalyticsPage'
import ClientAnalyticsPage from './pages/ClientAnalyticsPage'
import LoginPage from './pages/LoginPage'
import SessionAdminLoginPage from './pages/SessionAdminLoginPage'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import ForceChangePasswordPage from './pages/ForceChangePasswordPage'
import DashboardPage from './pages/DashboardPage'
import BuilderPage from './pages/BuilderPage'
import LivePage from './pages/LivePage'
import AnalyticsPage from './pages/AnalyticsPage'
import TrainingLibraryPage from './pages/TrainingLibraryPage'
import ReportsPage from './pages/ReportsPage'
import ManageClientsPage from './pages/ManageClientsPage'
import ManageDepartmentsPage from './pages/ManageDepartmentsPage'
import ManageUsersPage from './pages/ManageUsersPage'
import ManageRolesPage from './pages/ManageRolesPage'
import ManagePlansPage from './pages/ManagePlansPage'
import ManageTeamsPage from './pages/ManageTeamsPage'
import ManageSubAdminsPage from './pages/ManageSubAdminsPage'
import MyPlanPage from './pages/MyPlanPage'
import SettingsPage from './pages/SettingsPage'
import TeamManagementPage from './pages/TeamManagementPage'
import VerifyEmailPage from './pages/VerifyEmailPage'
import WebSocketMonitorPage from './pages/WebSocketMonitorPage'
import AuditLogPage from './pages/AuditLogPage'
import QuestionBankPage from './pages/QuestionBankPage'
import SessionAdminPage from './pages/SessionAdminPage'
import ParticipantSessionPage from './pages/participant-session'
import PresentModePage from './pages/present-mode'
import PresentViewPage from './pages/present-mode/PresentViewPage'
import EmbedDisplayPage from './pages/embed/EmbedDisplayPage'
import EmbedControlsPage from './pages/embed/EmbedControlsPage'
import EmbedParticipantPage from './pages/embed/EmbedParticipantPage'
import ZoomAppPage from './pages/zoom/ZoomAppPage'
import PreviewModePage from './pages/preview-mode'
import QuickViewModePage from './pages/quick-view'
import PrivacyPolicyPage from './pages/legal/PrivacyPolicyPage'
import TermsOfUsePage from './pages/legal/TermsOfUsePage'
import SupportPage from './pages/legal/SupportPage'
import ZoomAppDocumentationPage from './pages/legal/ZoomAppDocumentationPage'
import { SessionsProvider } from './context/SessionsContext'
import { useAuthStore } from './store/authStore'
import HostLayout from './layouts/HostLayout'
import { isIntegrationsEnabled, isZoomAppEnabled } from './utils/integrations'

const INTEGRATIONS_ENABLED = isIntegrationsEnabled()
const ZOOM_APP_ENABLED = isZoomAppEnabled()

function getPostLoginPath(user) {
  if (user?.parent_id && !user?.email_verified) {
    return '/verify-email'
  }
  if (user?.must_change_password) {
    return '/change-password'
  }
  if (user?.role === 'author' || user?.role === 'auditor') {
    return '/question-bank'
  }
  if (user?.role === 'session_admin') {
    return '/session-admin'
  }
  return '/dashboard'
}

function isPublicAppPath(pathname) {
  return (
    pathname.startsWith('/join') ||
    pathname.startsWith('/present/view') ||
    (INTEGRATIONS_ENABLED && pathname.startsWith('/embed/display')) ||
    (INTEGRATIONS_ENABLED && pathname.startsWith('/embed/participant')) ||
    (ZOOM_APP_ENABLED && pathname.startsWith('/zoom/')) ||
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname === '/support' ||
    pathname === '/docs/zoom' ||
    pathname === '/login' ||
    pathname === '/session-admin/login' ||
    pathname === '/forgot-password' ||
    pathname === '/verify-email'
  )
}

/** After logout (or expired auth) on Session Admin routes, return to SA login — not Host Portal. */
function UnauthenticatedRedirect() {
  const { pathname } = useLocation()
  const to =
    pathname === '/session-admin' || pathname.startsWith('/session-admin/')
      ? '/session-admin/login'
      : '/login'
  return <Navigate to={to} replace />
}

function App() {
  const user = useAuthStore((state) => state.user)
  const isBootstrapping = useAuthStore((state) => state.isBootstrapping)
  const bootstrapAuth = useAuthStore((state) => state.bootstrapAuth)
  const [authHydrated, setAuthHydrated] = useState(() => useAuthStore.persist.hasHydrated())
  const skipAuthGate = isPublicAppPath(window.location.pathname)

  useEffect(() => {
    const unsub = useAuthStore.persist.onFinishHydration(() => {
      setAuthHydrated(true)
    })
    if (useAuthStore.persist.hasHydrated()) {
      setAuthHydrated(true)
    }
    return unsub
  }, [])

  useEffect(() => {
    if (!authHydrated) return
    bootstrapAuth()
  }, [authHydrated, bootstrapAuth])

  if ((!authHydrated || isBootstrapping) && !skipAuthGate) {
    return (
      <div className="grid min-h-screen place-items-center bg-linear-to-br from-slate-100 via-blue-50 to-indigo-100/70">
        <p className="text-sm font-medium text-slate-600">Checking session...</p>
      </div>
    )
  }

  const mustChangePassword = Boolean(user?.must_change_password)
  const mustVerifyEmail = Boolean(user?.parent_id && !user?.email_verified)
  const postLoginPath = getPostLoginPath(user)

  return (
    <SessionsProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/join/:sessionId" element={<ParticipantSessionPage />} />
          <Route path="/join" element={<ParticipantSessionPage />} />
          <Route path="/present/view" element={<PresentViewPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/privacy" element={<PrivacyPolicyPage />} />
          <Route path="/terms" element={<TermsOfUsePage />} />
          <Route path="/support" element={<SupportPage />} />
          <Route path="/docs/zoom" element={<ZoomAppDocumentationPage />} />
          {INTEGRATIONS_ENABLED ? (
            <>
              <Route path="/embed/display" element={<EmbedDisplayPage />} />
              <Route path="/embed/controls" element={<EmbedControlsPage />} />
              <Route path="/embed/participant/:sessionId" element={<EmbedParticipantPage />} />
            </>
          ) : null}
          {ZOOM_APP_ENABLED ? <Route path="/zoom/app" element={<ZoomAppPage />} /> : null}
          <Route
            path="/present"
            element={
              user && !mustChangePassword && !mustVerifyEmail ? (
                <RequireRight right="present">
                  <RequireActivePlan>
                    <PresentModePage />
                  </RequireActivePlan>
                </RequireRight>
              ) : (
                <Navigate to={user ? postLoginPath : '/login'} replace />
              )
            }
          />
          <Route
            path="/preview"
            element={
              user && !mustChangePassword && !mustVerifyEmail ? (
                <PreviewModePage />
              ) : (
                <Navigate to={user ? postLoginPath : '/login'} replace />
              )
            }
          />
          <Route
            path="/quick-view"
            element={
              user && !mustChangePassword && !mustVerifyEmail ? (
                <RequireRight right="present">
                  <RequireActivePlan>
                    <QuickViewModePage />
                  </RequireActivePlan>
                </RequireRight>
              ) : (
                <Navigate to={user ? postLoginPath : '/login'} replace />
              )
            }
          />
          <Route
            path="/login"
            element={user ? <Navigate to={postLoginPath} replace /> : <LoginPage />}
          />
          <Route
            path="/session-admin/login"
            element={
              user ? (
                <Navigate
                  to={user.role === 'session_admin' ? '/session-admin' : postLoginPath}
                  replace
                />
              ) : (
                <SessionAdminLoginPage />
              )
            }
          />
          <Route
            path="/forgot-password"
            element={user ? <Navigate to={postLoginPath} replace /> : <ForgotPasswordPage />}
          />
          <Route
            path="/change-password"
            element={
              !user ? (
                <Navigate to="/login" replace />
              ) : mustVerifyEmail ? (
                <Navigate to="/verify-email" replace />
              ) : mustChangePassword ? (
                <ForceChangePasswordPage />
              ) : (
                <Navigate to="/dashboard" replace />
              )
            }
          />

          <Route
            element={
              user ? (
                mustVerifyEmail ? (
                  <Navigate to="/verify-email" replace />
                ) : mustChangePassword ? (
                  <Navigate to="/change-password" replace />
                ) : (
                  <HostLayout />
                )
              ) : (
                <UnauthenticatedRedirect />
              )
            }
          >
            <Route
              path="/dashboard"
              element={
                user?.role === 'author' || user?.role === 'auditor' ? (
                  <Navigate to="/question-bank" replace />
                ) : user?.role === 'session_admin' ? (
                  <Navigate to="/session-admin" replace />
                ) : (
                  <DashboardPage />
                )
              }
            />
            <Route path="/question-bank" element={<QuestionBankPage />} />
            <Route
              path="/session-admin"
              element={
                user?.role === 'session_admin' ? (
                  <SessionAdminPage />
                ) : user ? (
                  <Navigate to={postLoginPath} replace />
                ) : (
                  <Navigate to="/session-admin/login" replace />
                )
              }
            />
            <Route
              path="/team"
              element={
                user?.role === 'host' && !user?.parent_id ? (
                  <TeamManagementPage />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />
            <Route
              path="/my-plan"
              element={
                user?.role === 'super_admin' ? (
                  <Navigate to="/dashboard" replace />
                ) : (
                  <MyPlanPage />
                )
              }
            />
            <Route path="/settings" element={<SettingsPage />} />
            <Route
              path="/builder"
              element={
                <RequireRight right="builder">
                  <RequireActivePlan>
                    <BuilderPage />
                  </RequireActivePlan>
                </RequireRight>
              }
            />
            <Route
              path="/live"
              element={
                <RequireRight right="present">
                  <RequireActivePlan>
                    <LivePage />
                  </RequireActivePlan>
                </RequireRight>
              }
            />
            <Route
              path="/analytics"
              element={
                <RequireRight right="reports">
                  <AnalyticsPage />
                </RequireRight>
              }
            />
            <Route path="/training" element={<TrainingLibraryPage />} />
            <Route
              path="/department-analytics"
              element={
                <RequireRight anyOf={['manage_departments', 'manage_clients']}>
                  <DepartmentAnalyticsPage />
                </RequireRight>
              }
            />
            <Route
              path="/client-analytics"
              element={
                <RequireRight right="manage_clients">
                  <ClientAnalyticsPage />
                </RequireRight>
              }
            />
            <Route
              path="/reports"
              element={
                <RequireRight right="reports">
                  <ReportsPage />
                </RequireRight>
              }
            />
            <Route
              path="/manage/clients"
              element={
                <RequireRight right="manage_clients">
                  <ManageClientsPage />
                </RequireRight>
              }
            />
            <Route
              path="/manage/departments"
              element={
                <AdminOnlyRoute>
                  <ManageDepartmentsPage />
                </AdminOnlyRoute>
              }
            />
            <Route
              path="/manage/users"
              element={
                <RequireRight right="manage_users">
                  <ManageUsersPage />
                </RequireRight>
              }
            />
            <Route
              path="/manage/sub-admins"
              element={
                <SuperAdminOnlyRoute>
                  <ManageSubAdminsPage />
                </SuperAdminOnlyRoute>
              }
            />
            <Route
              path="/manage/roles"
              element={
                <SuperAdminOnlyRoute>
                  <ManageRolesPage />
                </SuperAdminOnlyRoute>
              }
            />
            <Route
              path="/manage/plans"
              element={
                <RequireRight right="manage_plans">
                  <ManagePlansPage />
                </RequireRight>
              }
            />
            <Route
              path="/manage/teams"
              element={
                <RequireRight right="manage_teams">
                  <ManageTeamsPage />
                </RequireRight>
              }
            />
            <Route
              path="/monitor/websockets"
              element={
                <RequireRight right="connection_monitor">
                  <WebSocketMonitorPage />
                </RequireRight>
              }
            />
            <Route
              path="/manage/audit-logs"
              element={
                <SuperAdminOnlyRoute>
                  <AuditLogPage />
                </SuperAdminOnlyRoute>
              }
            />
          </Route>

          <Route path="/" element={<Navigate to={user ? postLoginPath : '/login'} replace />} />
          <Route path="*" element={<Navigate to={user ? postLoginPath : '/login'} replace />} />
        </Routes>
      </BrowserRouter>
    </SessionsProvider>
  )
}

export default App
