import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Award,
  ChevronLeft,
  ChevronRight,
  Crown,
  Image as ImageIcon,
  Layers,
  LogOut,
  Medal,
  Play,
  Rocket,
  Square,
  Timer,
  Trophy,
  Users,
} from 'lucide-react'
import { HostQuestionActionButton } from '../../components/live/HostQuestionActionButton'
import { HostQuestionControls } from '../../components/live/HostQuestionControls'
import { QuestionMedia } from '../../components/participant-session/QuestionMedia'
import { useHostQuestionMutations } from '../../hooks/useHostQuestionMutations'
import { useLiveSession } from '../../hooks/useLiveSession'
import {
  deactivateAdvancedAssignmentSlotApi,
  getPresentSlideApi,
  getQuestionResultsApi,
  getSessionLeaderboardApi,
  setPresentSlideApi,
  setQuestionLiveStateApi,
} from '../../services/liveApi'
import { transitionSessionApi, updateSessionApi } from '../../services/dashboardApi'
import { lookupSessionByCodeApi } from '../../services/embedApi'
import { useAuthStore } from '../../store/authStore'
import {
  canHostActivateAllQuestions,
  canHostCloseAllQuestions,
  sessionRequiresActivateAllQuestions,
} from '../../utils/hostQuestionControls'
import { normalizeLeaderboardEntries } from '../../utils/leaderboard'
import { isAdvancedBuilderSession, isSessionQuizTotalTimeEnabled } from '../../utils/sessionFlags'
import {
  getQuestionDeadlineMs,
  getQuestionRemainingSeconds,
  getQuizTotalRemainingSeconds,
} from '../../utils/questionTimer'
import {
  buildOptionChartData,
  buildRatingChartData,
  getPresentOptionColor,
  getDistributedPresentMode,
  getQuestionChartRawType,
  questionUsesOptionChart,
  sessionSupportsOverallLeaderboard,
  sessionSupportsSurveyEndingScreen,
  sessionUsesQuestionSets,
} from '../../utils/livePresentation'

const EMBED_HOST_LEADERBOARD_LIMIT = 10

const EMBED_RANK_STYLES = {
  1: {
    badge: 'bg-linear-to-br from-[#F2AF00] to-[#D97706] text-white shadow-sm shadow-[#F2AF00]/35',
    row: 'border-[#F2AF00]/45 bg-[linear-gradient(135deg,#FFFDF5_0%,#FFF6DB_70%,#FFFFFF_100%)]',
    score: 'bg-[#F2AF00] text-white',
  },
  2: {
    badge: 'bg-linear-to-br from-slate-300 to-slate-500 text-white shadow-sm',
    row: 'border-slate-300/70 bg-[linear-gradient(135deg,#F8FAFC_0%,#EEF2F7_70%,#FFFFFF_100%)]',
    score: 'bg-slate-500 text-white',
  },
  3: {
    badge: 'bg-linear-to-br from-orange-300 to-orange-600 text-white shadow-sm',
    row: 'border-orange-300/70 bg-[linear-gradient(135deg,#FFF7ED_0%,#FFEDD5_70%,#FFFFFF_100%)]',
    score: 'bg-orange-600 text-white',
  },
  default: {
    badge: 'bg-[#1365B0] text-white shadow-sm shadow-[#1365B0]/25',
    row: 'border-[#1365B0]/20 bg-white',
    score: 'bg-[#E8F3FB] text-[#0C4578]',
  },
}

function embedRankStyle(rank) {
  return EMBED_RANK_STYLES[rank] || EMBED_RANK_STYLES.default
}

function EmbedLeaderboardRows({
  entries,
  emptyLabel = 'No scores yet.',
  startRank = 1,
  limit = EMBED_HOST_LEADERBOARD_LIMIT,
}) {
  const rows = normalizeLeaderboardEntries(entries).slice(0, limit)
  if (!rows.length) {
    return (
      <div className="rounded-lg border border-dashed border-[#1365B0]/25 bg-[#E8F3FB]/40 px-2 py-4 text-center">
        <Trophy className="mx-auto size-5 text-[#F2AF00]" aria-hidden />
        <p className="mt-1.5 text-xs font-semibold text-[#0C4578]">{emptyLabel}</p>
        <p className="mt-0.5 text-[10px] text-slate-500">Scores appear as participants answer.</p>
      </div>
    )
  }
  return (
    <ul className="space-y-1.5">
      {rows.map((row, index) => {
        const rank = startRank + index
        const style = embedRankStyle(rank)
        return (
          <li
            key={String(row.participant_id ?? `${row.name}-${index}`)}
            className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 shadow-sm ${style.row}`}
          >
            <span
              className={`grid size-7 shrink-0 place-items-center rounded-lg text-[11px] font-extrabold ${style.badge}`}
            >
              {rank === 1 ? <Crown className="size-3.5" aria-hidden /> : rank}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-navy-900">
              {row.name}
            </span>
            <span
              className={`inline-flex shrink-0 items-baseline gap-0.5 rounded-full px-2 py-0.5 text-sm font-bold tabular-nums ${style.score}`}
            >
              {row.score}
              <span className="text-[10px] font-semibold opacity-80">pts</span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Compact top-3 podium for the narrow Zoom/embed panel. */
function EmbedPodiumRows({ entries }) {
  const top3 = normalizeLeaderboardEntries(entries).slice(0, 3)
  if (!top3.length) {
    return (
      <div className="rounded-lg border border-dashed border-[#F2AF00]/40 bg-[#FFF6DB]/50 px-2 py-4 text-center">
        <Medal className="mx-auto size-5 text-[#F2AF00]" aria-hidden />
        <p className="mt-1.5 text-xs font-semibold text-[#8A6200]">No scores yet for the podium.</p>
        <p className="mt-0.5 text-[10px] text-slate-500">Top 3 appear once participants score.</p>
      </div>
    )
  }
  const byRank = [top3[1] || null, top3[0] || null, top3[2] || null]
  const styles = [
    {
      place: '2nd',
      bar: 'h-16',
      bg: 'bg-linear-to-b from-slate-200 to-slate-400',
      text: 'text-white',
      ring: 'ring-slate-300',
      rank: 2,
    },
    {
      place: '1st',
      bar: 'h-24',
      bg: 'bg-linear-to-b from-[#F2AF00] to-[#D97706]',
      text: 'text-white',
      ring: 'ring-[#F2AF00]/60',
      rank: 1,
    },
    {
      place: '3rd',
      bar: 'h-14',
      bg: 'bg-linear-to-b from-orange-300 to-orange-600',
      text: 'text-white',
      ring: 'ring-orange-300',
      rank: 3,
    },
  ]
  return (
    <div className="flex items-end justify-center gap-2 px-1 pb-1 pt-3">
      {byRank.map((row, index) => {
        const style = styles[index]
        if (!row) {
          return <div key={`empty-${style.place}`} className="w-[4.5rem]" />
        }
        return (
          <div
            key={String(row.participant_id ?? style.place)}
            className="flex w-[4.5rem] flex-col items-center"
          >
            {style.rank === 1 ? (
              <Crown className="mb-0.5 size-4 text-[#F2AF00]" aria-hidden />
            ) : (
              <span className="mb-0.5 h-4" aria-hidden />
            )}
            <p className="mb-1 line-clamp-2 min-h-8 text-center text-[10px] font-bold leading-tight text-navy-900">
              {row.name}
            </p>
            <p className="mb-1.5 rounded-full bg-white/90 px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums text-[#0C4578] ring-1 ring-[#1365B0]/20">
              {row.score} pts
            </p>
            <div
              className={`flex w-full items-end justify-center rounded-t-xl shadow-md ring-2 ${style.bar} ${style.bg} ${style.ring}`}
            >
              <span className={`pb-2 text-xs font-extrabold tracking-wide ${style.text}`}>
                {style.place}
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function formatCountdown(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0))
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function timerChipClass(remainingSeconds) {
  if (remainingSeconds <= 0) return 'border-rose-300 bg-rose-50 text-rose-800'
  if (remainingSeconds < 10) return 'border-amber-300 bg-amber-50 text-amber-900'
  return 'border-sky-200 bg-sky-50 text-sky-900'
}

function EmbedTimerChip({ label, remainingSeconds }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums ${timerChipClass(remainingSeconds)}`}
      title={`${label} remaining`}
    >
      <Timer className="size-3 shrink-0" aria-hidden />
      <span className="font-semibold uppercase tracking-wide opacity-80">{label}</span>
      <span>{formatCountdown(remainingSeconds)}</span>
    </span>
  )
}

/** Full-panel rankings view — replaces the host console until Back. */
function EmbedOverallRankingsPanel({
  entries,
  isLoading,
  broadcastEnabled,
  broadcastBusy,
  canEditLive,
  onBack,
  onToggleBroadcast,
}) {
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="rounded-xl border border-amber-200/80 bg-white p-2.5 shadow-sm">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-blue-200 bg-white px-2 text-[11px] font-semibold text-navy-800 transition hover:bg-blue-50"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            Back
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-700">
              Rankings
            </p>
            <p className="truncate text-sm font-bold text-navy-900">
              Overall leaderboard · Top {EMBED_HOST_LEADERBOARD_LIMIT}
            </p>
          </div>
          <Trophy className="size-4 shrink-0 text-amber-600" aria-hidden />
        </div>
        <button
          type="button"
          disabled={!canEditLive || broadcastBusy}
          onClick={() => onToggleBroadcast(!broadcastEnabled)}
          title={
            broadcastEnabled
              ? 'Hide overall rankings from participants (you can keep viewing here)'
              : 'Show overall rankings to participants'
          }
          className={`mt-2 inline-flex h-8 w-full items-center justify-center rounded-lg text-[11px] font-semibold transition disabled:opacity-50 ${
            broadcastEnabled
              ? 'border border-amber-300 bg-amber-100 text-amber-950'
              : 'bg-amber-600 text-white hover:bg-amber-700'
          }`}
        >
          {broadcastBusy
            ? 'Updating…'
            : broadcastEnabled
              ? 'Showing to participants · Hide'
              : 'Show rankings to participants'}
        </button>
        <p className="mt-1.5 text-[10px] leading-snug text-slate-500">
          This panel is host-only. Use the button above only when you want participants to see
          rankings too.
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-amber-200/80 bg-amber-50/50 p-2 shadow-sm">
        {isLoading && !normalizeLeaderboardEntries(entries).length ? (
          <p className="px-1 py-3 text-center text-xs text-slate-500">Loading rankings…</p>
        ) : (
          <EmbedLeaderboardRows
            entries={entries}
            emptyLabel="No scores yet. Rankings update as participants answer."
          />
        )}
      </div>
    </div>
  )
}

/** Collapsed by default so Zoom’s narrow panel keeps response bars / actions visible. */
function EmbedQuestionMediaToggle({ media }) {
  const [open, setOpen] = useState(false)
  const mediaKey = media?.url || ''

  useEffect(() => {
    setOpen(false)
  }, [mediaKey])

  if (!media?.url) return null

  return (
    <div className="mb-2">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="inline-flex h-7 items-center gap-1 rounded-lg border border-blue-200 bg-white px-2 text-[10px] font-semibold uppercase tracking-wide text-navy-800 transition hover:bg-blue-50"
      >
        <ImageIcon className="size-3 shrink-0" aria-hidden />
        {open ? 'Hide media' : 'Show media'}
      </button>
      {open ? (
        <div className="mt-1.5 overflow-hidden rounded-lg border border-blue-100 bg-slate-50/80 p-1.5">
          <QuestionMedia media={media} maxHeightClass="max-h-28" className="rounded-md" />
        </div>
      ) : null}
    </div>
  )
}

/** Same deck shape as Present mode so Zoom/embed Next lands on real question slides. */
function buildEmbedSlides(mappedQuestions, distributedPresentMode) {
  const list = [{ type: 'participants', label: 'Lobby' }]
  if (distributedPresentMode) {
    list.push({
      type: 'distributedQuiz',
      distributedMode: distributedPresentMode,
      label: 'Distributed quiz',
    })
  } else {
    mappedQuestions.forEach((question, index) => {
      list.push({
        type: 'question',
        question,
        questionNumber: index + 1,
        label: `Question ${index + 1}`,
      })
    })
  }
  if (sessionSupportsOverallLeaderboard(mappedQuestions)) {
    list.push({ type: 'leaderboard', label: 'Rankings' })
    list.push({ type: 'podium', label: 'Podium' })
  } else if (sessionSupportsSurveyEndingScreen(mappedQuestions)) {
    list.push({ type: 'surveyEnding', label: 'Survey ending' })
  }
  return list
}

/**
 * Compact host console for the narrow side panels that PowerPoint, Teams, and Zoom give add-ins.
 * It signs in inside the frame because browsers keep iframe storage separate from the main tab,
 * so an existing dashboard login is not visible here.
 */
export function EmbedShell({ children, brandTheme = false }) {
  return (
    <div
      className={`min-h-dvh px-3 py-3 text-slate-800 ${
        brandTheme
          ? 'bg-[linear-gradient(160deg,#DCEAF5_0%,#F3F7FA_42%,#EEF4F9_72%,#E8F0F6_100%)]'
          : 'bg-slate-50'
      }`}
      data-zoom-brand={brandTheme ? 'highvoltage' : undefined}
    >
      <div className="mx-auto max-w-md space-y-3">{children}</div>
    </div>
  )
}

export function InFrameSignIn({ bare = false }) {
  const login = useAuthStore((state) => state.login)
  const isLoading = useAuthStore((state) => state.isLoading)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    try {
      await login({ email, password, rememberMe: true })
    } catch (err) {
      setError(err?.message || 'Sign in failed')
    }
  }

  const card = (
    <div className="rounded-xl border border-blue-200/70 bg-white p-4 shadow-sm">
      <h1 className="text-base font-bold text-navy-900">Sign in to control the session</h1>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">
        This panel runs in its own sandbox, so it needs a separate sign in from your browser tab.
      </p>
      <form className="mt-3 space-y-2" onSubmit={submit}>
        <input
          type="email"
          required
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Work email"
          className="h-10 w-full rounded-lg border border-blue-200 bg-white px-3 text-sm outline-none focus:border-sky-400"
        />
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Password"
          className="h-10 w-full rounded-lg border border-blue-200 bg-white px-3 text-sm outline-none focus:border-sky-400"
        />
        {error ? <p className="text-xs font-semibold text-red-700">{error}</p> : null}
        <button
          type="submit"
          disabled={isLoading}
          className="h-10 w-full rounded-lg bg-navy-800 text-sm font-semibold text-white transition hover:bg-navy-900 disabled:opacity-60"
        >
          {isLoading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  )

  if (bare) return card
  return <EmbedShell>{card}</EmbedShell>
}

export function SessionCodePrompt({ onResolved, bare = false, initialCode = '' }) {
  const [code, setCode] = useState(() => String(initialCode || '').trim().toUpperCase())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const next = String(initialCode || '').trim().toUpperCase()
    if (next) setCode(next)
  }, [initialCode])

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const session = await lookupSessionByCodeApi(code.trim().toUpperCase())
      if (!session?.session_id) throw new Error('Session code not found')
      onResolved(String(session.session_id))
    } catch (err) {
      setError(err?.message || 'Session code not found')
    } finally {
      setBusy(false)
    }
  }

  const form = (
    <form
      onSubmit={submit}
      className="rounded-xl border border-blue-200/70 bg-white p-4 shadow-sm"
    >
      <h1 className="text-base font-bold text-navy-900">Pick a session</h1>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">
        Enter the 6-character session code shown on your dashboard.
      </p>
      <input
        value={code}
        onChange={(event) => setCode(event.target.value)}
        placeholder="ABC123"
        maxLength={6}
        className="mt-3 h-10 w-full rounded-lg border border-blue-200 bg-white px-3 font-mono text-sm font-semibold uppercase tracking-widest outline-none focus:border-sky-400"
      />
      {error ? <p className="mt-2 text-xs font-semibold text-red-700">{error}</p> : null}
      <button
        type="submit"
        disabled={busy || code.trim().length < 4}
        className="mt-3 h-10 w-full rounded-lg bg-navy-800 text-sm font-semibold text-white transition hover:bg-navy-900 disabled:opacity-60"
      >
        {busy ? 'Looking up…' : 'Continue'}
      </button>
    </form>
  )

  if (bare) return form
  return <EmbedShell>{form}</EmbedShell>
}

export function EmbedControls({ sessionId, bare = false, brandTheme = false }) {
  const accessToken = useAuthStore((state) => state.accessToken)
  const logout = useAuthStore((state) => state.logout)
  const queryClient = useQueryClient()
  const resultsListRef = useRef(null)
  const [error, setError] = useState('')
  const [hostLeaderboardOpen, setHostLeaderboardOpen] = useState(false)

  const {
    session,
    mappedQuestions,
    participants,
    liveParticipantsCount,
    responses,
    isLoading,
    isError,
  } = useLiveSession(accessToken, sessionId)

  useEffect(() => {
    setHostLeaderboardOpen(false)
  }, [sessionId])

  const distributedPresentMode = useMemo(
    () => getDistributedPresentMode(session, mappedQuestions),
    [session, mappedQuestions],
  )
  const slides = useMemo(
    () => buildEmbedSlides(mappedQuestions, distributedPresentMode),
    [mappedQuestions, distributedPresentMode],
  )
  const slideTotal = Math.max(1, slides.length)

  const slideQuery = useQuery({
    queryKey: ['embed-controls-slide', sessionId],
    queryFn: () => getPresentSlideApi(accessToken, sessionId),
    // Only poll once the host can actually load the session (avoids 403 spam).
    enabled: Boolean(accessToken && sessionId && session),
    refetchInterval: 4000,
    retry: (count, err) => (err?.status === 403 || err?.status === 401 ? false : count < 2),
  })

  const slideMutation = useMutation({
    mutationFn: ({ slideIndex, slideType }) =>
      setPresentSlideApi(accessToken, sessionId, {
        slideIndex,
        slideTotal,
        slideType: slideType || null,
      }),
    onSuccess: (data, variables) => {
      queryClient.setQueryData(['embed-controls-slide', sessionId], {
        slide_index: variables.slideIndex,
        slide_type: variables.slideType || null,
        ...(data && typeof data === 'object' ? data : {}),
      })
      queryClient.invalidateQueries({ queryKey: ['embed-controls-slide', sessionId] })
    },
    onError: (err) => setError(err?.message || 'Could not change the slide'),
  })

  const lifecycleMutation = useMutation({
    mutationFn: (action) => transitionSessionApi(accessToken, sessionId, action),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['live-session', sessionId] }),
    onError: (err) => setError(err?.message || 'Could not update the session'),
  })

  const onMutationError = useCallback((message) => setError(message), [])

  const clearSessionEndingScreens = useCallback(async () => {
    const current =
      queryClient.getQueryData(['live-session', sessionId]) ||
      queryClient.getQueryData(['live-session', sessionId, 'host']) ||
      session
    const clearLb = Boolean(current?.leaderboard_enabled)
    const clearCurrent = Boolean(current?.current_rankings_enabled)
    const clearSurvey = Boolean(current?.survey_results_enabled)
    const clearCertificate = Boolean(current?.certificate_download_enabled)
    if (!clearLb && !clearCurrent && !clearSurvey && !clearCertificate) return null

    const updated = await updateSessionApi(accessToken, sessionId, {
      ...(clearLb ? { leaderboard_enabled: false } : {}),
      ...(clearCurrent ? { current_rankings_enabled: false } : {}),
      ...(clearSurvey ? { survey_results_enabled: false } : {}),
      ...(clearCertificate ? { certificate_download_enabled: false } : {}),
    })
    if (updated) {
      const patch = {
        leaderboard_enabled: updated.leaderboard_enabled,
        current_rankings_enabled: updated.current_rankings_enabled,
        survey_results_enabled: updated.survey_results_enabled,
        certificate_download_enabled: Boolean(updated.certificate_download_enabled),
      }
      queryClient.setQueryData(['live-session', sessionId], (old) =>
        old ? { ...old, ...updated, ...patch } : updated,
      )
      queryClient.setQueryData(['live-session', sessionId, 'host'], (old) =>
        old ? { ...old, ...updated, ...patch } : old,
      )
    }
    queryClient.invalidateQueries({ queryKey: ['live-session', sessionId] })
    return updated
  }, [accessToken, sessionId, queryClient, session])

  const questionMutations = useHostQuestionMutations(accessToken, sessionId, {
    onMutationError,
    clearEndingScreensOnActivate: clearSessionEndingScreens,
  })

  const advancedSlotActivation = isAdvancedBuilderSession(session)
  const canToggleOverallLeaderboard = sessionSupportsOverallLeaderboard(mappedQuestions)
  const overallRankingsEnabled = Boolean(session?.leaderboard_enabled)

  const deactivateAllLiveQuestions = useCallback(async () => {
    const liveQuestions = (mappedQuestions || []).filter((question) => question.isLive)
    if (!liveQuestions.length) return
    await Promise.all(
      liveQuestions.map((question) => setQuestionLiveStateApi(accessToken, question.id, false)),
    )
    queryClient.invalidateQueries({ queryKey: ['live-questions', sessionId] })
  }, [accessToken, mappedQuestions, queryClient, sessionId])

  const sessionLeaderboardMutation = useMutation({
    mutationFn: async ({ enabled }) => {
      if (enabled) {
        if (advancedSlotActivation) {
          await deactivateAdvancedAssignmentSlotApi(accessToken, sessionId)
        } else {
          await deactivateAllLiveQuestions()
        }
      }
      return updateSessionApi(accessToken, sessionId, {
        leaderboard_enabled: enabled,
        ...(enabled
          ? {
              current_rankings_enabled: false,
              certificate_download_enabled: false,
              leaderboard_top_n: EMBED_HOST_LEADERBOARD_LIMIT,
            }
          : {}),
      })
    },
    onSuccess: (updated) => {
      if (updated) {
        const patch = {
          leaderboard_enabled: updated.leaderboard_enabled,
          current_rankings_enabled: updated.current_rankings_enabled,
          certificate_download_enabled: Boolean(updated.certificate_download_enabled),
          ...(advancedSlotActivation &&
          (updated.leaderboard_enabled || updated.current_rankings_enabled)
            ? { advanced_active_slot: null }
            : {}),
        }
        queryClient.setQueryData(['live-session', sessionId], (old) =>
          old ? { ...old, ...updated, ...patch } : updated,
        )
        queryClient.setQueryData(['live-session', sessionId, 'host'], (old) =>
          old ? { ...old, ...updated, ...patch } : updated,
        )
      }
      queryClient.invalidateQueries({ queryKey: ['live-session', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['live-questions', sessionId] })
      queryClient.invalidateQueries({
        queryKey: ['embed-host-leaderboard', sessionId],
      })
    },
    onError: (err) => setError(err?.message || 'Could not update overall rankings'),
  })

  const sessionCertificateMutation = useMutation({
    mutationFn: async (enabled) => {
      if (enabled) {
        if (advancedSlotActivation) {
          await deactivateAdvancedAssignmentSlotApi(accessToken, sessionId)
        } else {
          await deactivateAllLiveQuestions()
        }
      }
      return updateSessionApi(accessToken, sessionId, {
        certificate_download_enabled: enabled,
        ...(enabled
          ? {
              leaderboard_enabled: false,
              current_rankings_enabled: false,
              survey_results_enabled: false,
            }
          : {}),
      })
    },
    onSuccess: (updated) => {
      if (updated) {
        const patch = {
          certificate_download_enabled: Boolean(updated.certificate_download_enabled),
          leaderboard_enabled: updated.leaderboard_enabled,
          current_rankings_enabled: updated.current_rankings_enabled,
          survey_results_enabled: updated.survey_results_enabled,
          ...(advancedSlotActivation && updated.certificate_download_enabled
            ? { advanced_active_slot: null }
            : {}),
        }
        queryClient.setQueryData(['live-session', sessionId], (old) =>
          old ? { ...old, ...updated, ...patch } : updated,
        )
        queryClient.setQueryData(['live-session', sessionId, 'host'], (old) =>
          old ? { ...old, ...updated, ...patch } : updated,
        )
      }
      queryClient.invalidateQueries({ queryKey: ['live-session', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['live-questions', sessionId] })
    },
    onError: (err) => setError(err?.message || 'Could not update certificate download'),
  })

  const rawSlideIndex = Number(slideQuery.data?.slide_index)
  const slideIndex = Number.isFinite(rawSlideIndex)
    ? Math.min(Math.max(0, rawSlideIndex), slideTotal - 1)
    : 0
  const currentSlide = slides[slideIndex] || slides[0] || null
  const onRankingsOrPodiumSlide =
    currentSlide?.type === 'leaderboard' || currentSlide?.type === 'podium'
  const shouldFetchHostLeaderboard = hostLeaderboardOpen || onRankingsOrPodiumSlide

  const hostLeaderboardQuery = useQuery({
    queryKey: ['embed-host-leaderboard', sessionId, EMBED_HOST_LEADERBOARD_LIMIT],
    queryFn: () =>
      getSessionLeaderboardApi(accessToken, sessionId, {
        limit: EMBED_HOST_LEADERBOARD_LIMIT,
      }),
    enabled: Boolean(
      accessToken && sessionId && canToggleOverallLeaderboard && shouldFetchHostLeaderboard,
    ),
    refetchInterval:
      shouldFetchHostLeaderboard && (session?.status === 'live' || session?.status === 'paused')
        ? 4000
        : false,
  })
  // Question progress uses question count only — Rankings/Podium are separate ending slides.
  const questionSlides = useMemo(
    () => slides.filter((slide) => slide.type === 'question'),
    [slides],
  )
  const questionTotal = Math.max(1, questionSlides.length)
  const questionPosition = useMemo(() => {
    if (currentSlide?.type !== 'question') return 0
    const n = Number(currentSlide.questionNumber)
    return Number.isFinite(n) && n > 0 ? n : 0
  }, [currentSlide])
  const slideProgressLabel =
    currentSlide?.type === 'participants'
      ? 'Lobby'
      : currentSlide?.type === 'question'
        ? `Q${questionPosition || 1} of ${questionTotal}`
        : currentSlide?.type === 'leaderboard'
          ? 'Rankings'
          : currentSlide?.type === 'podium'
            ? 'Podium'
            : currentSlide?.label || 'Slide'
  const isLive = session?.status === 'live'
  const joinedCount = Math.max(
    participants.length,
    Number(session?.participants_count) || 0,
    Number(liveParticipantsCount) || 0,
  )
  const canEditLive = isLive
  const singleActiveQuestionMode = session?.participant_navigation_enabled === false
  const sessionQuizTotalTimeEnabled = isSessionQuizTotalTimeEnabled(session)
  const disableSingleActivation = useMemo(
    () => sessionRequiresActivateAllQuestions(session, mappedQuestions, sessionUsesQuestionSets),
    [session, mappedQuestions],
  )
  const showActivateAllQuestions = useMemo(
    () =>
      canHostActivateAllQuestions(mappedQuestions, {
        canEditLive,
        singleActiveQuestionMode,
      }) || (canEditLive && disableSingleActivation),
    [canEditLive, disableSingleActivation, mappedQuestions, singleActiveQuestionMode],
  )
  const showCloseAllQuestions = useMemo(
    () =>
      canHostCloseAllQuestions(mappedQuestions, {
        canEditLive,
        singleActiveQuestionMode,
      }),
    [canEditLive, mappedQuestions, singleActiveQuestionMode],
  )

  // Drive "current question" from the present slide only.
  // Do not fall back to Q1 while on Lobby — that made hosts see the same question twice.
  const activeQuestion = useMemo(() => {
    if (currentSlide?.type === 'question' && currentSlide.question) return currentSlide.question
    return null
  }, [currentSlide])

  const chartRawType = activeQuestion ? getQuestionChartRawType(activeQuestion) : null
  const currentResponses = useMemo(
    () =>
      (responses || []).filter(
        (row) => Number(row.question_id) === Number(activeQuestion?.id),
      ),
    [responses, activeQuestion?.id],
  )

  const questionResultsQuery = useQuery({
    queryKey: ['embed-question-results', activeQuestion?.id],
    queryFn: () => getQuestionResultsApi(accessToken, activeQuestion.id),
    enabled: Boolean(accessToken && activeQuestion?.id),
    refetchInterval: activeQuestion?.isLive ? 4000 : 8000,
  })

  const optionBreakdown = useMemo(() => {
    if (!activeQuestion) return []
    if (chartRawType === 'rating') {
      return buildRatingChartData(currentResponses, activeQuestion).map((row, index) => ({
        key: `rating-${row.name}-${index}`,
        label: row.name,
        count: Number(row.value) || 0,
        letter: null,
        color: getPresentOptionColor(row.name, index, chartRawType),
      }))
    }
    if (!questionUsesOptionChart(chartRawType)) return []
    return buildOptionChartData(
      activeQuestion,
      questionResultsQuery.data,
      currentResponses,
    ).map((row, index) => ({
      key: String(row.optionId ?? `${row.name}-${index}`),
      label: row.name,
      count: Number(row.value) || 0,
      letter: String.fromCharCode(65 + index),
      color: getPresentOptionColor(row.name, index, chartRawType),
      isCorrect: Boolean(
        (activeQuestion.options || []).find(
          (opt) =>
            Number(opt.option_id) === Number(row.optionId) ||
            String(opt.option_text).trim() === String(row.name).trim(),
        )?.is_correct,
      ),
    }))
  }, [activeQuestion, chartRawType, currentResponses, questionResultsQuery.data])

  const optionTotal = useMemo(
    () => optionBreakdown.reduce((sum, row) => sum + row.count, 0),
    [optionBreakdown],
  )

  // Zoom host panel is short — after "Show results", bring the breakdown into view.
  useEffect(() => {
    if (!activeQuestion?.showLeaderboard) return undefined
    const el = resultsListRef.current
    if (!el || typeof el.scrollIntoView !== 'function') return undefined
    const scrollToResults = () => {
      el.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' })
    }
    const frame = window.requestAnimationFrame(scrollToResults)
    const timer = window.setTimeout(scrollToResults, 160)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [activeQuestion?.showLeaderboard, activeQuestion?.id, optionBreakdown.length])

  const showQuizTimer = Boolean(sessionQuizTotalTimeEnabled && session?.started_at)
  const questionDeadlineMs = useMemo(() => {
    if (!activeQuestion?.isLive || activeQuestion?.isSurvey) return null
    if (Number(activeQuestion?.timeLimit) <= 0) return null
    return getQuestionDeadlineMs(activeQuestion)
  }, [activeQuestion])
  const showQuestionTimer = questionDeadlineMs != null
  const [timerTick, setTimerTick] = useState(0)

  useEffect(() => {
    if (!showQuizTimer && !showQuestionTimer) return undefined
    const id = window.setInterval(() => setTimerTick((value) => value + 1), 1000)
    return () => window.clearInterval(id)
  }, [showQuizTimer, showQuestionTimer, session?.started_at, activeQuestion?.id, activeQuestion?.liveActivatedAt])

  const quizRemainingSeconds = useMemo(() => {
    if (!showQuizTimer) return 0
    void timerTick
    return getQuizTotalRemainingSeconds(session)
  }, [showQuizTimer, session, timerTick])

  const questionRemainingSeconds = useMemo(() => {
    if (!showQuestionTimer || !activeQuestion) return 0
    void timerTick
    return getQuestionRemainingSeconds(activeQuestion)
  }, [showQuestionTimer, activeQuestion, timerTick])

  const goToSlide = useCallback(
    (nextIndex) => {
      const clamped = Math.min(Math.max(0, nextIndex), slideTotal - 1)
      if (clamped === slideIndex || slideMutation.isPending) return
      const target = slides[clamped]
      slideMutation.mutate({
        slideIndex: clamped,
        slideType: target?.type || null,
      })
    },
    [slideIndex, slideMutation, slideTotal, slides],
  )

  // Zoom/embed hosts: skip Lobby and land on the first question once the session is live.
  useEffect(() => {
    if (!isLive || slideMutation.isPending || !slides.length) return
    if (currentSlide?.type !== 'participants') return
    const firstContentIndex = slides.findIndex(
      (slide) => slide.type === 'question' || slide.type === 'distributedQuiz',
    )
    if (firstContentIndex <= 0) return
    goToSlide(firstContentIndex)
  }, [isLive, currentSlide?.type, slides, slideMutation.isPending, goToSlide])

  const certificateDownloadEnabled = Boolean(session?.certificate_download_enabled)
  const showCertificateControl =
    Boolean(session?.certificate_enabled) &&
    Boolean(session?.certificate_template_url) &&
    (isLive || session?.status === 'paused' || session?.status === 'completed')
  const leaderboardMutationPending = sessionLeaderboardMutation.isPending
  const certificateMutationPending = sessionCertificateMutation.isPending
  const wasOnRankingsOrPodiumRef = useRef(false)

  // Opening Rankings / Podium broadcasts scores; leaving those slides hides them.
  // Skip while certificates are on so the two ending screens do not fight.
  // Only disable on an actual leave (not whenever rankings are on from the host modal).
  useEffect(() => {
    const wasOn = wasOnRankingsOrPodiumRef.current
    wasOnRankingsOrPodiumRef.current = onRankingsOrPodiumSlide

    if (!isLive || !canToggleOverallLeaderboard) return
    if (leaderboardMutationPending || certificateMutationPending) return
    if (certificateDownloadEnabled) return

    if (onRankingsOrPodiumSlide) {
      if (!overallRankingsEnabled) {
        sessionLeaderboardMutation.mutate({ enabled: true })
      }
      return
    }

    if (wasOn && overallRankingsEnabled) {
      sessionLeaderboardMutation.mutate({ enabled: false })
    }
  }, [
    isLive,
    onRankingsOrPodiumSlide,
    canToggleOverallLeaderboard,
    overallRankingsEnabled,
    certificateDownloadEnabled,
    leaderboardMutationPending,
    certificateMutationPending,
  ])

  useEffect(() => {
    if (!error) return undefined
    const timer = setTimeout(() => setError(''), 4000)
    return () => clearTimeout(timer)
  }, [error])

  const openOverallRankings = useCallback(() => {
    // Host-only view — do not broadcast to participants until they use "Show rankings to participants".
    setHostLeaderboardOpen(true)
  }, [])

  const wrap = (node) =>
    bare ? node : <EmbedShell brandTheme={brandTheme}>{node}</EmbedShell>

  if (isError || (!isLoading && !session)) {
    return wrap(
      <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
        Could not load this session (access denied or missing). Link a session your account can
        manage, or unlink the meeting and try again.
      </p>,
    )
  }

  if (!session) {
    return wrap(
      <p className="rounded-xl border border-blue-200/70 bg-white p-4 text-sm text-slate-600">
        Loading session…
      </p>,
    )
  }

  const lifecycleLabel = isLive
    ? lifecycleMutation.isPending
      ? 'Ending…'
      : 'End'
    : lifecycleMutation.isPending
      ? 'Launching…'
      : 'Launch'

  if (hostLeaderboardOpen && canToggleOverallLeaderboard) {
    return wrap(
      <div className="space-y-2">
        {error ? (
          <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
            {error}
          </p>
        ) : null}
        <EmbedOverallRankingsPanel
          entries={hostLeaderboardQuery.data || []}
          isLoading={hostLeaderboardQuery.isLoading || hostLeaderboardQuery.isFetching}
          broadcastEnabled={overallRankingsEnabled}
          broadcastBusy={sessionLeaderboardMutation.isPending}
          canEditLive={canEditLive}
          onBack={() => {
            // Close host view only — leave participant visibility as the host set it.
            setHostLeaderboardOpen(false)
          }}
          onToggleBroadcast={(enabled) => sessionLeaderboardMutation.mutate({ enabled })}
        />
      </div>,
    )
  }

  return wrap(
    <div className={`space-y-2 ${brandTheme ? 'zoom-hv-host' : ''}`} data-zoom-brand={brandTheme ? 'highvoltage' : undefined}>
      <div
        className={`rounded-xl border bg-white p-2.5 shadow-sm ${
          brandTheme
            ? 'border-[#1365B0]/25 border-l-[4px] border-l-[#F2AF00] shadow-[#1365B0]/8'
            : 'border-blue-200/70'
        }`}
      >
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className={`truncate text-sm font-bold ${brandTheme ? 'text-[#0C4578]' : 'text-navy-900'}`}>
              {session.title}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex h-6 items-center rounded-md px-2 text-[10px] font-bold uppercase tracking-wide ${
                  isLive
                    ? brandTheme
                      ? 'bg-[#E8F3FB] text-[#0C4578]'
                      : 'bg-emerald-100 text-emerald-800'
                    : session?.status === 'paused'
                      ? brandTheme
                        ? 'bg-[#FFF6DB] text-[#8A6200]'
                        : 'bg-amber-100 text-amber-900'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {session.status}
              </span>
              <span
                className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold tabular-nums ${
                  brandTheme
                    ? 'border-[#1365B0]/20 bg-[#E8F3FB]/70 text-[#0C4578]'
                    : 'border-blue-100 bg-slate-50 text-navy-800'
                }`}
                title="Total participants who joined this session"
              >
                <Users className="size-3 text-slate-500" aria-hidden />
                <span>{joinedCount}</span>
                <span className="font-medium text-slate-500">joined</span>
              </span>
              {isLive ? (
                <span
                  className={`inline-flex h-6 items-center gap-1.5 rounded-md border px-2 text-[11px] font-semibold tabular-nums ${
                    brandTheme
                      ? 'border-[#1365B0]/25 bg-[#E8F3FB] text-[#0C4578]'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                  title="Participants currently connected"
                >
                  <span className="relative flex size-1.5 shrink-0" aria-hidden>
                    <span
                      className={`absolute inline-flex size-full animate-ping rounded-full opacity-75 ${
                        brandTheme ? 'bg-[#1365B0]' : 'bg-emerald-400'
                      }`}
                    />
                    <span
                      className={`relative inline-flex size-1.5 rounded-full ${
                        brandTheme ? 'bg-[#1365B0]' : 'bg-emerald-500'
                      }`}
                    />
                  </span>
                  <span>{liveParticipantsCount}</span>
                  <span className={`font-medium ${brandTheme ? 'text-[#1365B0]/80' : 'text-emerald-700/80'}`}>
                    live
                  </span>
                </span>
              ) : null}
              <span
                className={`inline-flex h-6 max-w-full items-center truncate rounded-md border bg-white px-2 text-[11px] font-semibold ${
                  brandTheme
                    ? 'border-[#1365B0]/25 text-[#0C4578]'
                    : 'border-blue-200/80 text-navy-800'
                }`}
                title={slideProgressLabel}
              >
                {slideProgressLabel}
              </span>
            </div>
          </div>
          <button
            type="button"
            disabled={lifecycleMutation.isPending || session.status === 'completed'}
            onClick={() => lifecycleMutation.mutate(isLive ? 'end' : 'start')}
            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold text-white transition disabled:opacity-50 ${
              isLive
                ? brandTheme
                  ? 'bg-[#DC222D] hover:bg-[#B81C25]'
                  : 'bg-rose-600 hover:bg-rose-700'
                : brandTheme
                  ? 'bg-[#1365B0] hover:bg-[#0F5A9E]'
                  : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {isLive ? <Square className="size-3" /> : <Rocket className="size-3" />}
            {lifecycleLabel}
          </button>
          <button
            type="button"
            onClick={logout}
            title="Sign out of this panel"
            className="shrink-0 rounded-lg border border-blue-200 p-1.5 text-slate-500 transition hover:bg-blue-50"
          >
            <LogOut className="size-3.5" />
          </button>
        </div>

        {showQuizTimer || showQuestionTimer ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {showQuizTimer ? (
              <EmbedTimerChip label="Quiz" remainingSeconds={quizRemainingSeconds} />
            ) : null}
            {showQuestionTimer ? (
              <EmbedTimerChip label="Question" remainingSeconds={questionRemainingSeconds} />
            ) : null}
          </div>
        ) : null}
      </div>

      {error ? (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
          {error}
        </p>
      ) : null}

      {activeQuestion ? (
        <div
          className={`rounded-xl border bg-white p-2.5 shadow-sm ${
            brandTheme
              ? 'border-[#1365B0]/25 border-l-[4px] border-l-[#F2AF00] shadow-[#1365B0]/8'
              : 'border-blue-200/70'
          }`}
        >
          <div className="mb-1.5 flex items-center justify-end gap-2">
            {optionTotal > 0 ? (
              <p className="mr-auto text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {optionTotal} answer{optionTotal === 1 ? '' : 's'}
              </p>
            ) : null}
            <button
              type="button"
              disabled={slideIndex <= 0 || slideMutation.isPending}
              onClick={() => goToSlide(slideIndex - 1)}
              className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-blue-200 bg-white px-2 text-[11px] font-semibold text-navy-800 transition hover:bg-blue-50 disabled:opacity-40"
            >
              <ChevronLeft className="size-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={slideIndex >= slideTotal - 1 || slideMutation.isPending}
              onClick={() => goToSlide(slideIndex + 1)}
              className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-blue-200 bg-white px-2 text-[11px] font-semibold text-navy-800 transition hover:bg-blue-50 disabled:opacity-40"
            >
              {slides[slideIndex + 1]?.type === 'question' ? 'Next Q' : 'Next'}
              <ChevronRight className="size-3.5" />
            </button>
          </div>

          <div className="mb-2 flex flex-wrap gap-1.5">
            {canEditLive && showActivateAllQuestions ? (
              <HostQuestionActionButton
                disabled={questionMutations.activateAllQuestionsMutation.isPending}
                icon={Play}
                label={
                  questionMutations.activateAllQuestionsMutation.isPending
                    ? 'Activating…'
                    : 'Activate all'
                }
                title="Make all questions live at once"
                tone="emerald"
                size="compact"
                onClick={() => questionMutations.activateAllQuestions()}
              />
            ) : null}
            {canEditLive && showCloseAllQuestions ? (
              <HostQuestionActionButton
                disabled={questionMutations.closeAllQuestionsMutation.isPending}
                icon={Layers}
                label={
                  questionMutations.closeAllQuestionsMutation.isPending
                    ? 'Closing…'
                    : 'Close all'
                }
                title="Stop accepting responses on all live untimed questions"
                tone="rose"
                size="compact"
                onClick={() => questionMutations.closeAllQuestions()}
              />
            ) : null}
            {canToggleOverallLeaderboard ? (
              <HostQuestionActionButton
                disabled={sessionLeaderboardMutation.isPending}
                icon={Trophy}
                label="Overall rankings"
                title={
                  overallRankingsEnabled
                    ? 'View rankings (currently also shown to participants — use Hide inside to stop sharing)'
                    : 'View rankings for host only — optionally show to participants from that screen'
                }
                active={overallRankingsEnabled}
                tone="amber"
                size="compact"
                onClick={openOverallRankings}
              />
            ) : null}
            {showCertificateControl ? (
              <HostQuestionActionButton
                disabled={sessionCertificateMutation.isPending}
                icon={Award}
                label={
                  sessionCertificateMutation.isPending
                    ? 'Updating…'
                    : certificateDownloadEnabled
                      ? 'Certificates on'
                      : 'Certificates'
                }
                title={
                  certificateDownloadEnabled
                    ? 'Hide certificate download and return participants to the session'
                    : 'Show certificate download to participants and close the live question / rankings'
                }
                active={certificateDownloadEnabled}
                tone="amber"
                size="compact"
                onClick={() =>
                  sessionCertificateMutation.mutate(!certificateDownloadEnabled)
                }
              />
            ) : null}
            <HostQuestionControls
              question={activeQuestion}
              canEditLive={canEditLive}
              singleActiveQuestionMode={singleActiveQuestionMode}
              sessionQuizTotalTimeEnabled={sessionQuizTotalTimeEnabled}
              disableSingleActivation={disableSingleActivation}
              size="compact"
              showLabel={false}
              questionLiveMutation={questionMutations.questionLiveMutation}
              answerRevealMutation={questionMutations.answerRevealMutation}
              questionLeaderboardMutation={questionMutations.questionLeaderboardMutation}
              closeQuestionMutation={questionMutations.closeQuestionMutation}
              reattemptMutation={questionMutations.reattemptMutation}
              onCloseQuestion={() => questionMutations.closeQuestion(activeQuestion)}
              onOpenForReattempt={() => questionMutations.openForReattempt(activeQuestion)}
            />
          </div>

          <div className="mb-2 flex items-start gap-2">
            <span
              className={`mt-0.5 inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                brandTheme
                  ? 'bg-[#E8F3FB] text-[#0C4578]'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {currentSlide?.type === 'question'
                ? `Q${currentSlide.questionNumber || ''}`
                : 'Q'}
            </span>
            <p className="min-w-0 flex-1 line-clamp-2 text-xs font-semibold leading-snug text-navy-900">
              {activeQuestion.text}
            </p>
          </div>

          <EmbedQuestionMediaToggle media={activeQuestion.media} />

          {optionBreakdown.length ? (
            <ul ref={resultsListRef} className="scroll-mt-2 space-y-1">
              {optionBreakdown.map((option) => {
                const percent =
                  optionTotal > 0 ? Math.round((option.count / optionTotal) * 100) : 0
                const isRevealedCorrect =
                  Boolean(option.isCorrect) && Boolean(activeQuestion.answerRevealed)
                return (
                  <li
                    key={option.key}
                    className={`relative overflow-hidden rounded-md border ${
                      isRevealedCorrect
                        ? 'border-[#1365B0]/50 border-l-[4px] border-l-[#1B8A5A] bg-[linear-gradient(135deg,#EDF8F1_0%,#EEF6FB_100%)]'
                        : 'border-slate-200/80 bg-white'
                    }`}
                  >
                    <div
                      className="pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-500 ease-out"
                      style={{
                        width: `${percent}%`,
                        background: isRevealedCorrect
                          ? 'linear-gradient(90deg, rgba(27,138,90,0.28) 0%, rgba(19,101,176,0.12) 100%)'
                          : `linear-gradient(90deg, ${option.color}33 0%, ${option.color}14 100%)`,
                      }}
                      aria-hidden
                    />
                    <div
                      className="pointer-events-none absolute inset-y-0 left-0 w-0.5"
                      style={{
                        backgroundColor: isRevealedCorrect ? '#1B8A5A' : option.color,
                      }}
                      aria-hidden
                    />
                    <div className="relative flex items-center gap-1.5 px-2 py-1.5">
                      {option.letter ? (
                        <span
                          className={`grid size-5 shrink-0 place-items-center rounded text-[10px] font-bold text-white ${
                            isRevealedCorrect ? 'bg-[#1B8A5A] shadow-[0_0_0_1px_rgba(19,101,176,0.35)]' : ''
                          }`}
                          style={
                            isRevealedCorrect ? undefined : { backgroundColor: option.color }
                          }
                        >
                          {option.letter}
                        </span>
                      ) : null}
                      <p
                        className={`min-w-0 flex-1 truncate text-[11px] font-semibold ${
                          isRevealedCorrect ? 'text-[#14532D]' : 'text-navy-900'
                        }`}
                      >
                        {option.label}
                        {isRevealedCorrect ? (
                          <span className="ml-1.5 inline-block rounded bg-[#1B8A5A] px-1 py-px text-[9px] font-bold uppercase tracking-wide text-white">
                            Correct
                          </span>
                        ) : null}
                      </p>
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white ${
                          isRevealedCorrect ? 'bg-[#1365B0]' : ''
                        }`}
                        style={isRevealedCorrect ? undefined : { backgroundColor: option.color }}
                        title={`${percent}% · ${option.count} vote${option.count === 1 ? '' : 's'}`}
                      >
                        {percent}%
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : Array.isArray(activeQuestion.options) && activeQuestion.options.length ? (
            <ul className="space-y-1 rounded-lg border border-blue-100 bg-slate-50/80 p-2">
              {activeQuestion.options.map((option, index) => (
                <li
                  key={String(option.option_id ?? index)}
                  className="flex gap-2 text-[11px] leading-snug text-slate-700"
                >
                  <span className="shrink-0 font-semibold text-navy-800">
                    {String.fromCharCode(65 + index)}.
                  </span>
                  <span className="min-w-0 truncate">{option.option_text}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : currentSlide ? (
        <div className="rounded-xl border border-blue-200/70 bg-white p-2.5 shadow-sm">
          <div className="mb-1.5 flex items-center gap-2">
            <p className="min-w-0 flex-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Current slide
            </p>
            <button
              type="button"
              disabled={slideIndex <= 0 || slideMutation.isPending}
              onClick={() => goToSlide(slideIndex - 1)}
              className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-blue-200 bg-white px-2 text-[11px] font-semibold text-navy-800 transition hover:bg-blue-50 disabled:opacity-40"
            >
              <ChevronLeft className="size-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={slideIndex >= slideTotal - 1 || slideMutation.isPending}
              onClick={() => goToSlide(slideIndex + 1)}
              className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-blue-200 bg-white px-2 text-[11px] font-semibold text-navy-800 transition hover:bg-blue-50 disabled:opacity-40"
            >
              {slides[slideIndex + 1]?.type === 'question' ? 'Next Q' : 'Next'}
              <ChevronRight className="size-3.5" />
            </button>
          </div>
          <div className="mb-1.5 flex items-center gap-1.5">
            {onRankingsOrPodiumSlide ? (
              <Trophy className="size-3.5 shrink-0 text-[#F2AF00]" aria-hidden />
            ) : null}
            <p className="min-w-0 flex-1 text-sm font-semibold text-navy-900">
              {currentSlide.label}
            </p>
            {showCertificateControl ? (
              <HostQuestionActionButton
                disabled={sessionCertificateMutation.isPending}
                icon={Award}
                label={certificateDownloadEnabled ? 'Certs on' : 'Certs'}
                title={
                  certificateDownloadEnabled
                    ? 'Hide certificate download and return participants to the session'
                    : 'Show certificate download to participants'
                }
                active={certificateDownloadEnabled}
                tone="amber"
                size="compact"
                onClick={() =>
                  sessionCertificateMutation.mutate(!certificateDownloadEnabled)
                }
              />
            ) : null}
          </div>
          {currentSlide.type === 'leaderboard' ? (
            <div className="mt-1 space-y-2">
              <p className="text-[11px] font-medium text-[#0C4578]/80">
                Overall rankings · Top {EMBED_HOST_LEADERBOARD_LIMIT}
                {overallRankingsEnabled ? ' · shown to participants' : ''}
              </p>
              <div className="max-h-64 overflow-y-auto rounded-xl border border-[#F2AF00]/35 bg-[linear-gradient(160deg,#FFFDF5_0%,#E8F3FB_55%,#FFFFFF_100%)] p-2 shadow-sm">
                {hostLeaderboardQuery.isLoading &&
                !normalizeLeaderboardEntries(hostLeaderboardQuery.data || []).length ? (
                  <p className="px-1 py-3 text-center text-xs text-slate-500">Loading rankings…</p>
                ) : (
                  <EmbedLeaderboardRows entries={hostLeaderboardQuery.data || []} />
                )}
              </div>
            </div>
          ) : currentSlide.type === 'podium' ? (
            <div className="mt-1 space-y-2">
              <p className="text-[11px] font-medium text-[#0C4578]/80">
                Top 3 podium
                {overallRankingsEnabled ? ' · shown to participants' : ''}
              </p>
              <div className="rounded-xl border border-[#F2AF00]/40 bg-[linear-gradient(160deg,#FFF6DB_0%,#E8F3FB_50%,#FFFFFF_100%)] px-1 py-2 shadow-sm">
                {hostLeaderboardQuery.isLoading &&
                !normalizeLeaderboardEntries(hostLeaderboardQuery.data || []).length ? (
                  <p className="px-1 py-3 text-center text-xs text-slate-500">Loading podium…</p>
                ) : (
                  <EmbedPodiumRows entries={hostLeaderboardQuery.data || []} />
                )}
              </div>
              {normalizeLeaderboardEntries(hostLeaderboardQuery.data || []).length > 3 ? (
                <div className="max-h-36 overflow-y-auto rounded-lg border border-amber-100 bg-white p-2">
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Also in top {EMBED_HOST_LEADERBOARD_LIMIT}
                  </p>
                  <EmbedLeaderboardRows
                    entries={normalizeLeaderboardEntries(hostLeaderboardQuery.data || []).slice(
                      3,
                      EMBED_HOST_LEADERBOARD_LIMIT,
                    )}
                    startRank={4}
                    limit={EMBED_HOST_LEADERBOARD_LIMIT - 3}
                  />
                </div>
              ) : null}
            </div>
          ) : (
            <p className="mt-1 text-[11px] text-slate-500">
              {currentSlide.type === 'participants'
                ? 'Lobby for join / waiting. Moving to Question 1…'
                : currentSlide.type === 'distributedQuiz'
                  ? 'Distributed quiz — use Activate all when live.'
                  : 'Ending slide for rankings or survey wrap-up.'}
            </p>
          )}
        </div>
      ) : null}
    </div>,
  )
}

export default function EmbedControlsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const user = useAuthStore((state) => state.user)
  const sessionId = searchParams.get('session') || ''

  if (!user) return <InFrameSignIn />

  if (!sessionId) {
    return (
      <SessionCodePrompt
        onResolved={(resolvedId) => {
          const next = new URLSearchParams(searchParams)
          next.set('session', resolvedId)
          setSearchParams(next, { replace: true })
        }}
      />
    )
  }

  return <EmbedControls sessionId={sessionId} />
}
