import { BarChart3, Copy, LayoutList, Pencil, Rocket, RotateCcw, Share2, Trash2 } from 'lucide-react'
import { useMemo } from 'react'
import KebabMenu from '../ui/KebabMenu'

const CARD_SURFACE = {
  draft: 'border-slate-200/90 bg-slate-50/90 shadow-slate-900/5 hover:shadow-slate-900/10 border-l-4 border-l-slate-400',
  live: 'border-rose-200/80 bg-rose-50/80 shadow-rose-900/5 hover:shadow-rose-900/10 border-l-4 border-l-rose-500',
  completed:
    'border-emerald-200/80 bg-emerald-50/70 shadow-emerald-900/5 hover:shadow-emerald-900/10 border-l-4 border-l-emerald-500',
}

const BADGE_STYLES = {
  draft: 'bg-slate-100 text-slate-700 border-slate-200',
  live: 'bg-rose-50 text-rose-700 border-rose-200 animate-pulse',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
}

function StatusBadge({ statusKey, statusLabel }) {
  const key = statusKey || 'draft'
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
        BADGE_STYLES[key] ?? BADGE_STYLES.draft
      }`}
    >
      {statusLabel || 'Upcoming'}
    </span>
  )
}

function Tag({ children }) {
  return (
    <span className="rounded-full bg-blue-50 px-2 py-1 text-[11px] font-semibold text-navy-700">
      {children}
    </span>
  )
}

function ProgressPill({ value, isLive }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 overflow-hidden rounded-full bg-white/80">
        <div
          className={`h-full bg-linear-to-r from-navy-600 to-navy-500 transition-all duration-500 ${
            isLive ? 'animate-pulse' : ''
          }`}
          style={{ width: `${Math.max(2, Math.min(100, value))}%` }}
        />
      </div>
      <span className="text-xs font-semibold text-slate-600">{value}%</span>
    </div>
  )
}

const PLAN_LOCKED_TITLE = 'No active plan — renew to use this action'

function SessionCard({
  session,
  onAction,
  planLocked = false,
  canSessions = true,
  canBuilder = true,
  canPresent = true,
  canAnalytics = true,
}) {
  const description = String(session.description || '').trim()
  const statusKey = session.statusKey || 'draft'
  const statusLabel = session.statusLabel || 'Upcoming'

  const preview = useMemo(() => {
    const labels = session.tags?.join(', ') || 'Quiz'
    const base = `${labels} • ${session.participants} participants • Status: ${statusLabel}`
    if (!description) return base
    const snippet =
      description.length > 80 ? `${description.slice(0, 80).trim()}…` : description
    return `${base} • ${snippet}`
  }, [description, session.participants, session.tags, statusLabel])

  const isLive = statusKey === 'live'
  const isCompleted = statusKey === 'completed'
  const launchDisabled = isCompleted || planLocked
  const launchTitle = isCompleted
    ? 'This session has ended'
    : planLocked
      ? PLAN_LOCKED_TITLE
      : undefined

  const menuItems = useMemo(() => {
    const items = []
    if (!isCompleted && canPresent) {
      items.push({
        id: 'share',
        label: 'Share',
        icon: Share2,
        disabled: planLocked,
        title: planLocked ? PLAN_LOCKED_TITLE : undefined,
        onClick: () => onAction('share', session),
      })
    }
    if (canSessions) {
      items.push({
        id: 'edit-session',
        label: 'Edit session',
        icon: Pencil,
        disabled: planLocked,
        title: planLocked ? PLAN_LOCKED_TITLE : undefined,
        onClick: () => onAction('edit-session', session),
      })
    }
    if (canBuilder) {
      items.push({
        id: 'builder',
        label: 'Question builder',
        icon: LayoutList,
        disabled: planLocked,
        title: planLocked ? PLAN_LOCKED_TITLE : undefined,
        onClick: () => onAction('builder', session),
      })
    }
    if (canAnalytics) {
      items.push({
        id: 'analytics',
        label: 'Analytics',
        icon: BarChart3,
        onClick: () => onAction('analytics', session),
      })
    }
    if (canSessions) {
      items.push({
        id: 'duplicate',
        label: 'Duplicate',
        icon: Copy,
        disabled: planLocked,
        title: planLocked ? PLAN_LOCKED_TITLE : undefined,
        onClick: () => onAction('duplicate', session),
      })
      items.push({
        id: 'reset-responses',
        label: 'Reset responses',
        icon: RotateCcw,
        disabled: planLocked,
        title: planLocked ? PLAN_LOCKED_TITLE : undefined,
        onClick: () => onAction('reset-responses', session),
      })
      if (!isLive) {
        items.push({
          id: 'delete',
          label: 'Delete',
          icon: Trash2,
          variant: 'danger',
          onClick: () => onAction('delete', session),
        })
      }
    }
    return items
  }, [
    canAnalytics,
    canBuilder,
    canPresent,
    canSessions,
    isCompleted,
    isLive,
    onAction,
    planLocked,
    session,
  ])

  const showLaunch = canPresent && (isLive || canSessions)
  const surface = CARD_SURFACE[statusKey] || CARD_SURFACE.draft

  return (
    <div
      className={`group relative z-0 overflow-visible rounded-2xl border p-4 shadow-sm backdrop-blur transition hover:z-20 hover:-translate-y-0.5 hover:shadow-lg ${surface}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-base font-semibold text-navy-900">{session.title}</p>
            <StatusBadge statusKey={statusKey} statusLabel={statusLabel} />
          </div>
          <p className="mt-1 text-sm text-slate-600">Created: {session.date}</p>
          {description ? (
            <p className="mt-1.5 line-clamp-2 text-sm text-slate-600" title={description}>
              {description}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {(session.tags ?? []).map((tag) => (
              <Tag key={tag}>{tag}</Tag>
            ))}
            <span className="ml-auto text-sm font-semibold text-slate-700">
              {session.participants} participants
            </span>
          </div>
          <div className="mt-3">
            <ProgressPill value={session.progress ?? 0} isLive={isLive} />
          </div>
        </div>

        <div className="flex flex-col items-end gap-2">
          {showLaunch ? (
            <button
              type="button"
              data-tour="launch-session"
              disabled={launchDisabled}
              title={launchTitle}
              className="rounded-xl border border-blue-200/70 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => onAction('launch', session)}
            >
              <Rocket className="mr-2 inline size-4" />
              Launch
            </button>
          ) : null}

          {menuItems.length ? <KebabMenu items={menuItems} /> : null}
        </div>
      </div>

      <div className="pointer-events-none absolute left-4 top-2 hidden max-w-[70%] rounded-xl border border-blue-200/70 bg-white/95 px-3 py-2 text-xs text-slate-700 shadow-lg shadow-blue-900/10 group-hover:block">
        Quick preview: {preview}
      </div>
    </div>
  )
}

export default SessionCard
