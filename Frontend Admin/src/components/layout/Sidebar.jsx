import { useMemo } from 'react'
import { NavLink } from 'react-router-dom'
import {
  Activity,
  Building2,
  ChartColumnBig,
  CirclePlay,
  ClipboardList,
  CreditCard,
  FileBarChart2,
  FileQuestion,
  GraduationCap,
  LayoutDashboard,
  Library,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Shield,
  Users,
} from 'lucide-react'
import { SidebarNavGroup } from './SidebarNavGroup'
import { useHostNavSessions, getBuilderNavTo, getLiveNavTo } from '../../hooks/useHostNavSessions'
import { usePlanLock } from '../../hooks/usePlanLock'
import { useAuthStore } from '../../store/authStore'
import { isAdminRole, canManageDepartments, isSuperAdmin } from '../../utils/adminRoles'
import { hasRight, hasAnyRight } from '../../utils/userRights'
import { useHostOnboarding } from '../../context/HostOnboardingContext'

const staticNavigationItems = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, kind: 'static' },
  {
    to: '/session-admin',
    label: 'Session Admin',
    icon: Shield,
    kind: 'static',
    sessionAdminOnly: true,
  },
  {
    to: '/question-bank',
    label: 'Question Bank',
    icon: Library,
    kind: 'static',
    questionBankRoles: ['author', 'auditor', 'client_admin', 'dept_admin', 'super_admin'],
  },
  { kind: 'builder', label: 'Question Builder', icon: FileQuestion, isNew: true },
  { kind: 'live', label: 'Live Present Mode', icon: CirclePlay, live: true },
  { to: '/analytics', label: 'Session Analytics', icon: ChartColumnBig, kind: 'static' },
  { to: '/department-analytics', label: 'Department Analytics', icon: Building2, kind: 'static', rightAnyOf: ['manage_departments', 'manage_clients'] },
  { to: '/client-analytics', label: 'Client Analytics', icon: Layers, kind: 'static', right: 'manage_clients' },
  { to: '/monitor/websockets', label: 'Connection Monitor', icon: Activity, kind: 'static', right: 'connection_monitor' },
  {
    to: '/manage/audit-logs',
    label: 'Audit Log',
    icon: ClipboardList,
    kind: 'static',
    superAdminOnly: true,
  },
  { to: '/reports', label: 'Reports', icon: FileBarChart2, kind: 'static' },
  { to: '/training', label: 'Training Library', icon: GraduationCap, kind: 'static' },
  { to: '/my-plan', label: 'My Plan', icon: CreditCard, kind: 'static', hideForSuperAdmin: true, hideForSubAdmin: true },
  { to: '/settings', label: 'Settings', icon: Settings, kind: 'static' },
  { to: '/team', label: 'Team Management', icon: Users, kind: 'static', teamLeadOnly: true },
]

function Sidebar({ collapsed, onToggle }) {
  const user = useAuthStore((state) => state.user)
  const sessionsQuery = useHostNavSessions()
  const sessions = sessionsQuery.data
  const { planLocked, canManagePlan } = usePlanLock()
  const { active: tourActive, step: tourStep } = useHostOnboarding()

  const builderTo = useMemo(() => getBuilderNavTo(sessions), [sessions])
  const liveTo = useMemo(() => getLiveNavTo(sessions), [sessions])

  const navigationItems = useMemo(
    () =>
      staticNavigationItems
        .filter((item) => {
          const questionBankOnly = user?.role === 'author' || user?.role === 'auditor'
          const sessionAdminOnly = user?.role === 'session_admin'
          if (sessionAdminOnly) return Boolean(item.sessionAdminOnly)
          if (item.sessionAdminOnly) return false
          if (questionBankOnly && item.to !== '/question-bank') return false
          if (item.questionBankRoles && !item.questionBankRoles.includes(user?.role)) return false
          if (item.superAdminOnly && user?.role !== 'super_admin') return false
          if (item.hideForSuperAdmin && user?.role === 'super_admin') return false
          if (item.hideForSubAdmin && user?.role === 'sub_admin') return false
          if (item.right && !hasRight(user, item.right)) return false
          if (item.rightAnyOf && !hasAnyRight(user, item.rightAnyOf)) return false
          if (item.teamLeadOnly && (user?.role !== 'host' || user?.parent_id)) return false
          if (item.adminOnly && !isAdminRole(user)) return false
          if (item.kind === 'builder' && !hasRight(user, 'builder')) return false
          if (item.kind === 'live' && !hasRight(user, 'present')) return false
          if (item.to === '/analytics' && !hasRight(user, 'reports')) return false
          if (item.to === '/reports' && !hasRight(user, 'reports')) return false
          return true
        })
        .map((item) => {
          if (item.kind === 'builder') {
            return {
              ...item,
              to: builderTo,
              disabled: planLocked,
              disabledTitle: 'No active plan — renew to open Question Builder',
            }
          }
          if (item.kind === 'live') {
            return {
              ...item,
              to: liveTo,
              disabled: planLocked,
              disabledTitle: 'No active plan — renew to open Live Present Mode',
            }
          }
          if (item.to === '/my-plan' && planLocked) {
            return { ...item, badge: 'Expired' }
          }
          if (item.to === '/my-plan' && canManagePlan) {
            return { ...item, badge: 'Manage' }
          }
          return item
        }),
    [builderTo, liveTo, planLocked, canManagePlan, user],
  )

  const manageClientsItems = useMemo(() => {
    const items = []
    if (hasRight(user, 'manage_clients')) {
      items.push({ to: '/manage/clients', label: 'Clients' })
    }
    if (hasRight(user, 'manage_users')) {
      items.push({ to: '/manage/users', label: 'Users' })
    }
    if (hasRight(user, 'manage_teams')) {
      items.push({ to: '/manage/teams', label: 'Teams' })
    }
    if (isSuperAdmin(user)) {
      items.push({ to: '/manage/sub-admins', label: 'Sub Admins' })
      items.push({ to: '/manage/roles', label: 'Roles' })
    }
    if (hasRight(user, 'manage_plans')) {
      items.push({ to: '/manage/plans', label: 'Plans' })
    }
    if (canManageDepartments(user)) {
      items.push({ to: '/manage/departments', label: 'Department' })
    }
    return items
  }, [user])

  const dashboardItem = navigationItems.find((item) => item.to === '/dashboard')
  const myPlanItem = navigationItems.find((item) => item.to === '/my-plan')
  const otherNavigationItems = navigationItems.filter(
    (item) => item.to !== '/dashboard' && item.to !== '/my-plan',
  )

  const renderNavLink = (item) => {
    const Icon = item.icon
    const navKey = item.kind === 'builder' ? 'nav-builder' : item.kind === 'live' ? 'nav-live' : item.to
    const tourId =
      item.kind === 'builder'
        ? 'nav-builder'
        : item.kind === 'live'
          ? 'nav-live'
          : item.to === '/analytics'
            ? 'nav-analytics'
            : item.to === '/training'
              ? 'nav-training'
            : undefined

    if (item.disabled) {
      return (
        <div
          key={navKey}
          data-tour={tourId}
          title={item.disabledTitle || 'Unavailable'}
          className="flex cursor-not-allowed items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-blue-100/40"
          aria-disabled="true"
        >
          <Icon className="size-4 shrink-0 opacity-60" />
          {!collapsed && (
            <>
              <span className="truncate">{item.label}</span>
              <div className="ml-auto flex items-center gap-2">
                {item.live && (
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-blue-100/50">
                    LIVE
                  </span>
                )}
                {item.isNew && (
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-blue-100/50">
                    NEW
                  </span>
                )}
              </div>
            </>
          )}
          {collapsed && item.live && <span className="ml-auto size-2 rounded-full bg-blue-100/30" />}
        </div>
      )
    }

    const tourBlocked =
      tourActive &&
      tourStep?.route &&
      item.to &&
      !item.to.startsWith(tourStep.route)

    return (
      <NavLink
        key={navKey}
        to={item.to}
        data-tour={tourId}
        onClick={tourBlocked ? (e) => e.preventDefault() : undefined}
        className={({ isActive }) =>
          `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
            tourBlocked
              ? 'cursor-not-allowed text-blue-100/40'
              : isActive
                ? 'bg-white/18 text-white'
                : 'text-blue-100/85 hover:bg-white/10 hover:text-white'
          }`
        }
      >
        <Icon className="size-4 shrink-0" />
        {!collapsed && (
          <>
            <span className="truncate">{item.label}</span>
            <div className="ml-auto flex items-center gap-2">
              {item.badge ? (
                <span className="rounded-full bg-amber-400/90 px-2 py-0.5 text-[10px] font-semibold text-navy-950">
                  {item.badge}
                </span>
              ) : null}
              {item.live && <span className="rounded-full bg-accent/25 px-2 py-0.5 text-[10px] font-semibold text-red-100">LIVE</span>}
              {item.isNew && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-red-100">NEW</span>}
            </div>
          </>
        )}
        {collapsed && item.live && <span className="ml-auto size-2 rounded-full bg-red-500" />}
        {collapsed && item.badge && !item.live ? (
          <span className="ml-auto size-2 rounded-full bg-amber-400" title={item.badge} />
        ) : null}
      </NavLink>
    )
  }

  return (
    <aside
      data-host-sidebar
      className={`relative z-20 border-r border-navy-700/70 bg-linear-to-b from-navy-950 via-navy-900 to-navy-800 text-slate-100 shadow-2xl shadow-navy-950/30 transition-all duration-300 ${
        collapsed ? 'w-20' : 'w-72'
      }`}
    >
      <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
        <div className={`flex items-center gap-2 overflow-hidden ${collapsed ? 'w-0' : 'w-auto'}`}>
  <div className="grid size-12 place-items-center rounded-xl bg-white p-1">
  <img
    src="/icon.png"
    alt="Logo"
    className="h-full w-full object-contain"
  />
</div>
          {!collapsed && (
            <div>
              <p className="text-xs text-blue-200/80">Admin Portal</p>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onToggle}
          className="rounded-lg border border-white/20 p-1.5 text-blue-100 transition hover:bg-white/10"
          aria-label="Toggle sidebar"
        >
          {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
        </button>
      </div>

      <nav className="space-y-1 p-3">
        {dashboardItem ? renderNavLink(dashboardItem) : null}

        {manageClientsItems.length > 0 ? (
          <SidebarNavGroup
            label="Manage Clients"
            icon={Users}
            items={manageClientsItems}
            collapsed={collapsed}
          />
        ) : null}

        {otherNavigationItems.map(renderNavLink)}
        {myPlanItem ? renderNavLink(myPlanItem) : null}
      </nav>
    </aside>
  )
}

export default Sidebar
