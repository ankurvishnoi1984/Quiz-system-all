import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useLocation, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useShallow } from 'zustand/shallow'
import {
  // askQaQuestionApi, // Q&A feature disabled
  getSessionLeaderboardApi,
  getParticipantSessionSurveySummaryApi,
  getParticipantSurveyQuestionResultsApi,
  joinSessionApi,
  reportTabSwitchApi,
  sendSessionJoinOtpApi,
  verifyCustomerMatchApi,
  verifySessionJoinOtpApi,
  // listQaQuestionsApi, // Q&A feature disabled
  listSessionQuestionsApi,
  lookupSessionApi,
  submitResponseApi,
  // upvoteQaApi, // Q&A feature disabled
} from '../../services/participantApi'
import { getOrCreateDeviceFingerprint } from '../../utils/deviceFingerprint'
import { createRealtimeClient, RealtimeEvent } from '../../services/realtimeClient'
import { useParticipantStore } from '../../store/participantStore'
import { useParticipantProgressPersistence } from '../../hooks/useParticipantProgressPersistence'
import { useParticipantPreJoinRealtime } from '../../hooks/useParticipantPreJoinRealtime'
import { hasSessionCodeInJoinPath, isParticipantEmbedPath, normalizeSessionCode } from '../../utils/joinUrl'
import { isRunningInIframe } from '../../utils/iframeEmbed'
import {
  canAutoJoinWithIdentity,
  getCustomerMatchGate,
  mergeJoinIdentity,
  parseJoinIdentityFromSearch,
} from '../../utils/embedJoinIdentity'
import { resolveJoinIdentityTokenApi } from '../../services/embedApi'
import { computeResponseTimeMs } from '../../utils/quizResponseTime'
import {
  playAnswerCorrect,
  playAnswerReveal,
  playAnswerWrong,
  playJoinedSession,
  playLeaderboardShown,
  playLeaderboardUpdate,
  playNewQuestion,
  playPickAnswer,
  playSessionEnded,
  playSubmitSuccess,
  playTabSwitchAlert,
  unlockTimerAudio,
} from '../../utils/timerSounds'
import {
  isAdvancedBuilderSession,
  isQuizTotalTimeSynced,
  isQuizTotalWithQuestionTimersEnabled,
  isSessionQuizTotalTimeEnabled,
  isSessionRandomQuestionOrderEnabled,
  isStrictLateJoinSession,
  isSyncedQuestionLockstep,
  sessionHasTimedQuestions,
} from '../../utils/sessionFlags'
import {
  buildParticipantThemeStyle,
  normalizeCustomThemeColors,
  normalizeParticipantTheme,
} from '../../utils/participantTheme'
import {
  questionSupportsLeaderboard,
  questionSupportsParticipantResults,
  sessionSupportsOverallLeaderboard,
  sessionSupportsSurveyEndingScreen,
} from '../../utils/livePresentation'
import { normalizeLeaderboardTopN } from '../../utils/leaderboard'
import { getPresentModeSettings } from '../../utils/presentModeSettings'
import {
  buildSyncedQuestionSchedule,
  filterActiveQuestionsForLateJoinPolicy,
  getCountdownEndsAtForQuestion,
  getQuestionDeadlineMs,
  getQuizTotalEndsAt,
  getRemainingQuestionSeconds,
  getSyncedQuestionIndex,
} from '../../utils/questionTimer'
import { ActiveQuestionPanel } from './components/ActiveQuestionPanel'
import { JoinFormView } from './components/JoinFormView'
import { SessionNotLiveView } from './components/SessionNotLiveView'
import { PageCenteredShell } from './components/PageCenteredShell'
import { ParticipantAlertModal } from './components/ParticipantAlertModal'
import { ParticipantSessionInactivityModal } from '../../components/session/ParticipantSessionInactivityModal'
// import { QaPanel } from './components/QaPanel' // Q&A feature disabled
import { OverallLeaderboardPanel } from './components/OverallLeaderboardPanel'
import { ParticipantPodiumPanel } from './components/ParticipantPodiumPanel'
import { SurveySessionEndingPanel } from './components/SurveySessionEndingPanel'
import { SessionHeader } from './components/SessionHeader'
import { SessionEndedBanner, SessionEndedPanel } from './components/SessionEndedBanner'
import { QuizCompletedThanksPanel } from './components/QuizCompletedThanksPanel'
import { CertificateReadyPanel } from './components/CertificateReadyPanel'
import { CertificateDownloadButton } from '../../components/participant-session/CertificateDownloadButton'
import { ParticipantInstructionsRail } from './components/ParticipantInstructionsRail'
import { WaitingForQuestion } from './components/WaitingForQuestion'
import { WaitingView } from './components/WaitingView'
import { isParticipantChoiceCorrect } from '../../utils/answerReveal'
import {
  applyParticipantQuestionOrder,
  buildResponsePayloadForQuestion,
  canShowPreviousForTimedMultiNav,
  canShowPreviousForUntimedMultiNav,
  canShowPreviousForQuizTotalTimeMultiNav,
  ensureParticipantQuestionOrder,
  isMultiNavLastQuestionFinalized,
  getLastActivatedLiveQuestion,
  canAutoNavigateToActivatedQuestion,
  clamp,
  findNextUnsubmittedActiveQuestion,
  getLockedNavigationQuestion,
  isParticipantAttemptingQuestion,
  mapParticipantQuestion,
  participantCanUpdateSubmittedResponse,
  participantWordCloudInputLocked,
  participantQuestionHasAnswer,
  shouldIncludeQuestionInFinalize,
} from './utils/questionUtils'
import {
  canReuseStoredParticipantSession,
  isSessionOpenForNewJoin,
} from './utils/joinFlow'

function ParticipantSessionPage({
  embed = false,
  brandTheme = null,
  sessionCode: sessionCodeProp = null,
}) {
  const { sessionId } = useParams()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const { participantToken, joinedUser, joinedSessionCode, setParticipant } = useParticipantStore()

  const embedMode = Boolean(embed) || isParticipantEmbedPath(location.pathname) || isRunningInIframe()
  const zoomBrandTheme =
    brandTheme === 'highvoltage' ||
    (embedMode && String(location.pathname || '').includes('/zoom'))
  const queryIdentity = useMemo(
    () => parseJoinIdentityFromSearch(searchParams.toString()),
    [searchParams],
  )
  const [tokenIdentity, setTokenIdentity] = useState(null)
  const [tokenIdentityError, setTokenIdentityError] = useState('')
  const [tokenIdentityLoading, setTokenIdentityLoading] = useState(() =>
    Boolean(queryIdentity.joinToken),
  )
  const resolvedIdentity = useMemo(
    () => mergeJoinIdentity(queryIdentity, tokenIdentity),
    [queryIdentity, tokenIdentity],
  )

  const hasSessionCodeInUrl = hasSessionCodeInJoinPath(location.pathname, sessionId)
  const [sessionCodeInput, setSessionCodeInput] = useState('')
  const forcedSessionCode = normalizeSessionCode(sessionCodeProp)
  // Zoom (and other shells) can pass a code without changing the route away from /zoom/app.
  const hasBoundSessionCode = Boolean(forcedSessionCode) || hasSessionCodeInUrl
  const effectiveSessionCode = normalizeSessionCode(
    forcedSessionCode || (hasSessionCodeInUrl ? sessionId : sessionCodeInput),
  )

  const canUseStoredJoin = useMemo(
    () =>
      canReuseStoredParticipantSession({
        hasSessionCodeInUrl: hasBoundSessionCode,
        participantToken,
        joinedSessionCode,
        effectiveSessionCode,
      }),
    [hasBoundSessionCode, participantToken, joinedSessionCode, effectiveSessionCode],
  )

  const {
    responses,
    questionIndex,
    liveQuestionId,
    submitted,
    quizCountdownByQuestion,
    quizSessionCountdown,
    quizQuestionOpenedAt,
    quizSubmittedQuestionIds,
    quizExplicitSubmittedQuestionIds,
    quizSubmittedAtSecondsByQuestion,
    quizQuestionOrder,
    setResponses,
    setQuestionIndex,
    setLiveQuestionId,
    setSubmitted,
    setQuizCountdown,
    startQuizSessionCountdown,
    syncQuizSessionCountdownEndsAt,
    freezeQuizSessionCountdown,
    resetQuizProgress,
    hydrateQuizProgress,
    freezeCountdownAfterSubmit,
    freezeAllCountdowns,
    markQuestionsSubmitted,
    markQuestionsExplicitlySubmitted,
    recordQuestionSubmittedAt,
    unlockQuestionForReattempt,
    markQuestionOpened,
    setQuizQuestionOrder,
  } = useParticipantStore(
    useShallow((s) => ({
      responses: s.quizResponses,
      questionIndex: s.quizQuestionIndex,
      liveQuestionId: s.quizLiveQuestionId,
      submitted: s.quizSubmitted,
      quizCountdownByQuestion: s.quizCountdownByQuestion,
      quizSessionCountdown: s.quizSessionCountdown,
      quizQuestionOpenedAt: s.quizQuestionOpenedAt,
      quizSubmittedQuestionIds: s.quizSubmittedQuestionIds,
      quizExplicitSubmittedQuestionIds: s.quizExplicitSubmittedQuestionIds,
      quizSubmittedAtSecondsByQuestion: s.quizSubmittedAtSecondsByQuestion,
      quizQuestionOrder: s.quizQuestionOrder,
      setResponses: s.setQuizResponses,
      setQuestionIndex: s.setQuizQuestionIndex,
      setLiveQuestionId: s.setQuizLiveQuestionId,
      setSubmitted: s.setQuizSubmitted,
      setQuizCountdown: s.setQuizCountdown,
      startQuizSessionCountdown: s.startQuizSessionCountdown,
      syncQuizSessionCountdownEndsAt: s.syncQuizSessionCountdownEndsAt,
      freezeQuizSessionCountdown: s.freezeQuizSessionCountdown,
      resetQuizProgress: s.resetQuizProgress,
      hydrateQuizProgress: s.hydrateQuizProgress,
      freezeCountdownAfterSubmit: s.freezeCountdownAfterSubmit,
      freezeAllCountdowns: s.freezeAllCountdowns,
      markQuestionsSubmitted: s.markQuestionsSubmitted,
      markQuestionsExplicitlySubmitted: s.markQuestionsExplicitlySubmitted,
      recordQuestionSubmittedAt: s.recordQuestionSubmittedAt,
      unlockQuestionForReattempt: s.unlockQuestionForReattempt,
      markQuestionOpened: s.markQuestionOpened,
      setQuizQuestionOrder: s.setQuizQuestionOrder,
    })),
  )

  const [participantHydrated, setParticipantHydrated] = useState(() =>
    useParticipantStore.persist.hasHydrated(),
  )
  const [countdownTick, setCountdownTick] = useState(0)
  const [step, setStep] = useState('join')
  /** Present Mode ending sub-screen: podium | leaderboard | null */
  const [presentEndingSlideType, setPresentEndingSlideType] = useState(null)
  const presentEndingSlideTypeRef = useRef(null)
  const [name, setName] = useState(() => queryIdentity.name || '')
  const [email, setEmail] = useState(() => queryIdentity.email || '')
  const [mobile, setMobile] = useState(() => queryIdentity.mobile || '')
  const [otpChannel, setOtpChannel] = useState('email')
  const [otpCode, setOtpCode] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [otpBusy, setOtpBusy] = useState(false)
  const [joinBusy, setJoinBusy] = useState(false)
  const [joinError, setJoinError] = useState('')
  const [tabAwayWarning, setTabAwayWarning] = useState(false)
  const [tabSwitchWarningCount, setTabSwitchWarningCount] = useState(0)
  const [quizBlockedByAnticheat, setQuizBlockedByAnticheat] = useState(false)
  const [replacedByNewDevice, setReplacedByNewDevice] = useState(false)
  const lastTabSwitchReportAtRef = useRef(0)
  const [autoJoinPending, setAutoJoinPending] = useState(false)
  const autoJoinAttemptedRef = useRef(false)
  const joinIdentityTokenRef = useRef(queryIdentity.joinToken || '')

  useEffect(() => {
    joinIdentityTokenRef.current = queryIdentity.joinToken || ''
  }, [queryIdentity.joinToken])

  useEffect(() => {
    if (resolvedIdentity.name) setName(resolvedIdentity.name)
    if (resolvedIdentity.email) setEmail(resolvedIdentity.email)
    if (resolvedIdentity.mobile) setMobile(resolvedIdentity.mobile)
  }, [resolvedIdentity.name, resolvedIdentity.email, resolvedIdentity.mobile])

  useEffect(() => {
    let cancelled = false
    const token = queryIdentity.joinToken
    if (!token || !effectiveSessionCode) {
      setTokenIdentity(null)
      setTokenIdentityError('')
      setTokenIdentityLoading(false)
      return undefined
    }

    setTokenIdentityLoading(true)
    setTokenIdentityError('')
    resolveJoinIdentityTokenApi(effectiveSessionCode, token)
      .then((data) => {
        if (cancelled) return
        setTokenIdentity({
          name: data?.name || '',
          email: data?.email || '',
          mobile: data?.mobile || '',
        })
        setTokenIdentityLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        setTokenIdentity(null)
        setTokenIdentityError(err?.message || 'Join token is invalid or expired')
        setTokenIdentityLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [queryIdentity.joinToken, effectiveSessionCode])

  const [transitioningLive, setTransitioningLive] = useState(false)
  const [tagsInput, setTagsInput] = useState('')
  // Q&A feature disabled — re-enable when bringing Q&A back
  // const [askText, setAskText] = useState('')
  // const [askAnonymous, setAskAnonymous] = useState(false)
  // const [upvotes, setUpvotes] = useState({})
  // const [ownQuestions, setOwnQuestions] = useState([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitModal, setSubmitModal] = useState(null)
  const [reattemptModal, setReattemptModal] = useState(null)
  const [closedByHostModal, setClosedByHostModal] = useState(null)
  const [allQuestionsClosedModal, setAllQuestionsClosedModal] = useState(null)
  const [allQuestionsClosedByHost, setAllQuestionsClosedByHost] = useState(false)
  const [sessionEndedModal, setSessionEndedModal] = useState(false)
  const closedNoticeShownRef = useRef(new Set())
  const allQuestionsClosedNoticeShownRef = useRef(false)
  const sessionEndedNotifiedRef = useRef(false)
  const quizExpiryFinalizeStartedRef = useRef(false)
  const [leaderboard, setLeaderboard] = useState([])
  const [leaderboardMe, setLeaderboardMe] = useState(null)
  const [questionLeaderboardByQuestion, setQuestionLeaderboardByQuestion] = useState({})
  const [questionLbVisibleByQuestion, setQuestionLbVisibleByQuestion] = useState({})
  const [answerRevealByQuestion, setAnswerRevealByQuestion] = useState({})
  const [ipBlocked, setIpBlocked] = useState(false)
  const [unseenActivatedQuestionIds, setUnseenActivatedQuestionIds] = useState(
    () => new Set(),
  )

  const sessionQuery = useQuery({
    queryKey: ['participant-session', effectiveSessionCode],
    queryFn: () => lookupSessionApi(effectiveSessionCode),
    enabled: Boolean(effectiveSessionCode) && !ipBlocked,
    // Retry transient network/5xx; never retry a real missing session.
    retry: (failureCount, error) => {
      if (Number(error?.status) === 404) return false
      return failureCount < 2
    },
    // After join, avoid immediate refetch storms on focus / CONNECTED.
    staleTime: participantToken || canUseStoredJoin ? 20_000 : 0,
    refetchOnWindowFocus: !(participantToken || canUseStoredJoin),
    refetchIntervalInBackground: true,
    refetchInterval: (query) => {
      if (ipBlocked) return false
      const status = query.state.data?.status
      const onJoinStep = step === 'join' && !participantToken && !canUseStoredJoin
      if (onJoinStep && !isSessionOpenForNewJoin(status)) return 3000
      if (onJoinStep && status === 'live') return 5000
      if (step === 'waiting' || status === 'draft') return 3000
      if (participantToken && (status === 'live' || status === 'paused')) return 5000
      return false
    },
  })

  useEffect(() => {
    const error = sessionQuery.error
    if (!error || error.status !== 403) return
    const code = error.details?.code
    if (code === 'ip_blocked' || /blocked by an administrator/i.test(error.message || '')) {
      setIpBlocked(true)
      useParticipantStore.getState().clearParticipant?.()
    }
  }, [sessionQuery.error])

  const preJoinRealtimeEnabled = Boolean(
    participantHydrated &&
      effectiveSessionCode &&
      step === 'join' &&
      !participantToken &&
      !canUseStoredJoin &&
      !ipBlocked,
  )

  useParticipantPreJoinRealtime({
    sessionCode: effectiveSessionCode,
    enabled: preJoinRealtimeEnabled,
  })

  const questionsQuery = useQuery({
    queryKey: ['participant-questions', sessionQuery.data?.session_id, participantToken],
    queryFn: () => listSessionQuestionsApi(participantToken, sessionQuery.data?.session_id),
    enabled: Boolean(participantToken && sessionQuery.data?.session_id) && !ipBlocked,
    // Embed/Zoom CEF can lag on WebSocket; poll faster there so activate is not ~5s late.
    refetchInterval:
      !ipBlocked && (step === 'active' || step === 'waiting')
        ? embedMode
          ? 1500
          : 5000
        : false,
  })

  useEffect(() => {
    const error = questionsQuery.error
    if (!error || error.status !== 403) return
    const code = error.details?.code
    if (code === 'ip_blocked' || /blocked by an administrator/i.test(error.message || '')) {
      setIpBlocked(true)
      useParticipantStore.getState().clearParticipant?.()
    }
  }, [questionsQuery.error])

  // Q&A feature disabled — re-enable when bringing Q&A back
  // const qaQuery = useQuery({
  //   queryKey: ['participant-qa', sessionQuery.data?.session_id, participantToken],
  //   queryFn: () => listQaQuestionsApi(participantToken, sessionQuery.data?.session_id),
  //   enabled: Boolean(participantToken && sessionQuery.data?.session_id),
  //   refetchInterval: 10000,
  // })

  const mappedQuestions = useMemo(
    () => (questionsQuery.data || []).map(mapParticipantQuestion),
    [questionsQuery.data],
  )

  useEffect(() => {
    setQuestionLbVisibleByQuestion((prev) => {
      const next = { ...prev }
      mappedQuestions.forEach((q) => {
        next[String(q.id)] = Boolean(q.showLeaderboard)
      })
      return next
    })
  }, [mappedQuestions])

  useEffect(() => {
    setAnswerRevealByQuestion((prev) => {
      const merged = { ...prev }
      mappedQuestions.forEach((q) => {
        const key = String(q.id)
        if (q.answerRevealed) {
          const apiIds = q.correctOptionIds || []
          const apiPairs = q.correctMatchingPairs || null
          const prevEntry = prev[key]
          const keepLocalIds =
            !apiIds.length && prevEntry?.correctOptionIds?.length
          const keepLocalPairs =
            !apiPairs &&
            prevEntry?.correctMatchingPairs &&
            typeof prevEntry.correctMatchingPairs === 'object'
          merged[key] = {
            revealed: true,
            correctOptionIds: keepLocalIds
              ? prevEntry.correctOptionIds
              : apiIds,
            correctMatchingPairs: keepLocalPairs
              ? prevEntry.correctMatchingPairs
              : apiPairs,
          }
        } else if (merged[key]) {
          merged[key] = {
            revealed: false,
            correctOptionIds: [],
            correctMatchingPairs: null,
          }
        }
      })
      return merged
    })
  }, [mappedQuestions])

  const session = sessionQuery.data
  const isSessionEnded =
    session?.status === 'completed' || session?.status === 'archived'
  const showOverallLeaderboard = Boolean(
    session?.leaderboard_enabled || session?.current_rankings_enabled,
  )
  const rankingsTitle = session?.current_rankings_enabled
    ? 'Current rankings'
    : 'Overall Rankings'
  const rankingsSubtitle = session?.current_rankings_enabled
    ? 'Based on questions attempted so far'
    : null
  // Rankings replace the live question — participants only see the leaderboard screen.
  const showOverallLeaderboardTab =
    showOverallLeaderboard &&
    (sessionSupportsOverallLeaderboard(mappedQuestions) || mappedQuestions.length === 0)
  const showSurveyResultsEnabled = Boolean(session?.survey_results_enabled)
  // Host toggle: live survey result charts (not tied to session end).
  // Trust the toggle even if question mapping briefly lags behind WS updates.
  const showSurveyResults =
    showSurveyResultsEnabled &&
    (sessionSupportsSurveyEndingScreen(mappedQuestions) || showSurveyResultsEnabled)
  // After the host ends a survey-style session, show thanks only (results are cleared).
  const showSurveyThanks =
    isSessionEnded &&
    !showSurveyResults &&
    sessionSupportsSurveyEndingScreen(mappedQuestions)
  const showSurveyEndingScreen = showSurveyResults || showSurveyThanks
  // Host Certificates toggle replaces the live question (same pattern as rankings).
  const showCertificateScreen = Boolean(
    session?.certificate_enabled && session?.certificate_download_enabled,
  )
  const endingScreenOnlyMode =
    showOverallLeaderboardTab || showSurveyEndingScreen || showCertificateScreen
  // Advanced is host-paced (one slot at a time) — no Previous/Next across assigned questions.
  const navigationEnabled =
    !isAdvancedBuilderSession(session) && session?.participant_navigation_enabled !== false
  const randomQuestionOrderEnabled = isSessionRandomQuestionOrderEnabled(session)
  const sessionQuizTotalTimeEnabled = useMemo(
    () => isSessionQuizTotalTimeEnabled(session),
    [session],
  )
  const quizTotalWithQuestionTimers = useMemo(
    () => isQuizTotalWithQuestionTimersEnabled(session),
    [session],
  )
  const quizTotalTimeSynced = useMemo(() => isQuizTotalTimeSynced(session), [session])
  const syncedQuestionLockstep = useMemo(() => isSyncedQuestionLockstep(session), [session])
  const presentModeSettings = useMemo(() => getPresentModeSettings(session), [session])
  const sessionQuizTotalTimeSeconds = sessionQuizTotalTimeEnabled
    ? Math.max(0, Number(session?.quiz_total_time_minutes) || 0) * 60
    : 0
  const allLiveQuestionsClosed = useMemo(() => {
    if (!navigationEnabled) return false
    const live = mappedQuestions.filter((q) => q.isLive)
    if (!live.length) return false
    return live.every((q) => q.submissionsClosed)
  }, [mappedQuestions, navigationEnabled])

  const strictLateJoin = useMemo(
    () => isStrictLateJoinSession(session, mappedQuestions),
    [session, mappedQuestions],
  )

  const activeQuestionsBase = useMemo(
    () => filterActiveQuestionsForLateJoinPolicy(mappedQuestions),
    [mappedQuestions],
  )

  useEffect(() => {
    if (!randomQuestionOrderEnabled || !navigationEnabled || !activeQuestionsBase.length) return
    const nextOrder = ensureParticipantQuestionOrder(activeQuestionsBase, quizQuestionOrder)
    const currentKey = (quizQuestionOrder || []).join(',')
    const nextKey = nextOrder.join(',')
    if (currentKey !== nextKey) {
      setQuizQuestionOrder(nextOrder)
    }
  }, [
    randomQuestionOrderEnabled,
    navigationEnabled,
    activeQuestionsBase,
    quizQuestionOrder,
    setQuizQuestionOrder,
  ])

  const activeQuestions = useMemo(() => {
    // Lockstep needs the same question order for every participant.
    if (syncedQuestionLockstep) return activeQuestionsBase
    if (!randomQuestionOrderEnabled || !quizQuestionOrder?.length) return activeQuestionsBase
    return applyParticipantQuestionOrder(activeQuestionsBase, quizQuestionOrder)
  }, [
    activeQuestionsBase,
    syncedQuestionLockstep,
    randomQuestionOrderEnabled,
    quizQuestionOrder,
  ])

  const syncedQuestionSchedule = useMemo(() => {
    if (!syncedQuestionLockstep) return []
    return buildSyncedQuestionSchedule(activeQuestions, session?.started_at)
  }, [syncedQuestionLockstep, activeQuestions, session?.started_at])

  const syncedScheduleIndex = useMemo(() => {
    if (!syncedQuestionSchedule.length) return 0
    return getSyncedQuestionIndex(syncedQuestionSchedule, Date.now())
  }, [syncedQuestionSchedule, countdownTick])

  const sessionLastQuestionId = useMemo(() => {
    if (!activeQuestions.length) return null
    // Always use participant navigation order. Re-sorting by host display_order breaks
    // Advanced assignments (and any custom order) — a mid-list question can look "final".
    return activeQuestions[activeQuestions.length - 1]?.id ?? null
  }, [activeQuestions])

  const participantEditPolicy = useMemo(
    () => ({
      sessionQuizTotalTimeEnabled,
      lastQuestionFinalized:
        navigationEnabled &&
        isMultiNavLastQuestionFinalized(activeQuestions, quizExplicitSubmittedQuestionIds, {
          useParticipantOrder: true,
        }),
    }),
    [
      sessionQuizTotalTimeEnabled,
      navigationEnabled,
      activeQuestions,
      quizExplicitSubmittedQuestionIds,
    ],
  )

  const { lastQuestionFinalized } = participantEditPolicy

  const question = useMemo(() => {
    if (!activeQuestions.length) return null
    if (!navigationEnabled) {
      return getLockedNavigationQuestion(
        activeQuestions,
        liveQuestionId,
        quizSubmittedQuestionIds,
      )
    }
    if (randomQuestionOrderEnabled) {
      const idx = clamp(questionIndex, 0, activeQuestions.length - 1)
      return activeQuestions[idx] ?? null
    }
    if (liveQuestionId) {
      const live = activeQuestions.find((q) => q.id === liveQuestionId)
      if (live) return live
    }
    const idx = clamp(questionIndex, 0, activeQuestions.length - 1)
    return activeQuestions[idx] ?? null
  }, [
    activeQuestions,
    liveQuestionId,
    questionIndex,
    navigationEnabled,
    randomQuestionOrderEnabled,
    quizSubmittedQuestionIds,
  ])

  const joinRequirement = session?.join_type || 'name'
  const sessionJoinOtpRequired = Boolean(session?.join_otp_required)
  // Server env MOBILE_OTP_ENABLED=false => join codes are always sent to email.
  const mobileOtpEnabled = session?.mobile_otp_enabled !== false
  const contactJoinTypes = useMemo(
    () => new Set(['name_email', 'name_mobile', 'name_email_mobile']),
    [],
  )
  const needsContactOtp =
    sessionJoinOtpRequired && contactJoinTypes.has(joinRequirement)
  useParticipantProgressPersistence({
    enabled: contactJoinTypes.has(joinRequirement) && Boolean(participantToken),
    participantToken,
  })
  const timeLimit = question?.timeLimit ?? 0
  // Quiz-total-only sessions ignore per-question limits even if left in the DB.
  const hasQuestionCountdown =
    Number(timeLimit) > 0 &&
    question?.type !== 'Survey' &&
    (!sessionQuizTotalTimeEnabled || quizTotalWithQuestionTimers)
  const hasQuizCountdown = sessionQuizTotalTimeEnabled && Boolean(session?.started_at)
  const hasCountdown = hasQuestionCountdown || hasQuizCountdown
  const questionLockedBySubmission = Boolean((quizSubmittedQuestionIds || {})[String(question?.id)])
  const dbSessionId = session?.session_id

  const questionCountdown = question?.id
    ? (quizCountdownByQuestion || {})[String(question.id)]
    : null
  const questionCountdownEndsAt = questionCountdown?.endsAt ?? null
  const questionCountdownFrozen = questionCountdown?.frozen ?? null
  const quizCountdownEndsAt = quizSessionCountdown?.endsAt ?? null
  const quizCountdownFrozen = quizSessionCountdown?.frozen ?? null

  const questionTimer = useMemo(() => {
    if (!hasQuestionCountdown) return 0
    if (isSessionEnded) {
      if (questionCountdownFrozen != null) return questionCountdownFrozen
      return 0
    }
    if (!questionCountdownEndsAt) return 0
    const limit = Number(question?.timeLimit ?? question?.time_limit_seconds ?? 0)
    return getRemainingQuestionSeconds(
      questionCountdownEndsAt,
      Date.now(),
      limit > 0 ? limit : null,
    )
  }, [
    isSessionEnded,
    hasQuestionCountdown,
    questionCountdownFrozen,
    questionCountdownEndsAt,
    question?.timeLimit,
    question?.time_limit_seconds,
    countdownTick,
  ])

  const quizTimer = useMemo(() => {
    if (!hasQuizCountdown) return 0
    if (isSessionEnded) {
      if (quizCountdownFrozen != null) return quizCountdownFrozen
      return 0
    }
    if (!quizCountdownEndsAt) return 0
    return getRemainingQuestionSeconds(quizCountdownEndsAt)
  }, [
    isSessionEnded,
    hasQuizCountdown,
    quizCountdownFrozen,
    quizCountdownEndsAt,
    countdownTick,
  ])

  // Backward-compatible single timer for callers that still expect one clock.
  const timer = hasQuizCountdown && !hasQuestionCountdown ? quizTimer : questionTimer
  const displayTimeLimit = hasQuizCountdown && !hasQuestionCountdown
    ? sessionQuizTotalTimeSeconds
    : timeLimit

  const sessionTimerExpired =
    hasQuizCountdown && quizCountdownEndsAt != null && quizTimer === 0

  const canEditResponses = useMemo(
    () =>
      !isSessionEnded &&
      !lastQuestionFinalized &&
      !(sessionQuizTotalTimeEnabled && sessionTimerExpired),
    [
      isSessionEnded,
      lastQuestionFinalized,
      sessionQuizTotalTimeEnabled,
      sessionTimerExpired,
    ],
  )

  const recordedSubmittedAtSeconds =
    question?.id != null
      ? (quizSubmittedAtSecondsByQuestion || {})[String(question.id)]
      : null
  const questionSubmittedAtSeconds =
    recordedSubmittedAtSeconds != null && Number.isFinite(Number(recordedSubmittedAtSeconds))
      ? Math.max(0, Number(recordedSubmittedAtSeconds))
      : questionCountdownFrozen != null && questionLockedBySubmission
        ? Math.max(0, Number(timeLimit) - Number(questionCountdownFrozen))
        : null
  const submittedAtSeconds =
    hasQuizCountdown && !hasQuestionCountdown
      ? quizCountdownFrozen != null && lastQuestionFinalized
        ? Math.max(0, Number(sessionQuizTotalTimeSeconds) - Number(quizCountdownFrozen))
        : null
      : questionSubmittedAtSeconds

  const submissionsClosed = Boolean(question?.submissionsClosed)
  const openForReattempt = Boolean(question?.openForReattempt)

  const inputsLocked =
    quizBlockedByAnticheat ||
    isSessionEnded ||
    (submissionsClosed && !openForReattempt) ||
    (navigationEnabled && allQuestionsClosedByHost && !openForReattempt) ||
    lastQuestionFinalized ||
    (sessionQuizTotalTimeEnabled && sessionTimerExpired) ||
    (question?.type === 'Emoji Reaction' && questionLockedBySubmission) ||
    (hasQuestionCountdown && (questionLockedBySubmission || questionTimer === 0))

  const wordCloudInputsLocked = useMemo(
    () =>
      participantWordCloudInputLocked({
        question,
        navigationEnabled,
        inputsLocked,
        submittedIds: quizSubmittedQuestionIds,
        editPolicy: participantEditPolicy,
      }),
    [question, navigationEnabled, inputsLocked, quizSubmittedQuestionIds, participantEditPolicy],
  )

  const showClosedByHostNotice = useCallback((questionText) => {
    const preview = String(questionText || '').trim()
    setClosedByHostModal({
      variant: 'info',
      title: 'Question closed',
      message: preview
        ? `This question was closed by the host and is no longer accepting submissions:\n\n“${preview.slice(0, 120)}${preview.length > 120 ? '…' : ''}”`
        : 'This question was closed by the host and is no longer accepting submissions.',
      confirmLabel: 'OK',
    })
  }, [])

  const showAllQuestionsClosedNotice = useCallback(() => {
    setAllQuestionsClosedModal({
      variant: 'info',
      title: 'All questions closed',
      message:
        'All questions were closed by the host and are no longer accepting submissions. You can still review them.',
      confirmLabel: 'OK',
    })
  }, [])

  useEffect(() => {
    if (!navigationEnabled) return
    if (allLiveQuestionsClosed) {
      setAllQuestionsClosedByHost(true)
      if (allQuestionsClosedNoticeShownRef.current) return
      allQuestionsClosedNoticeShownRef.current = true
      showAllQuestionsClosedNotice()
    } else {
      setAllQuestionsClosedByHost(false)
    }
  }, [navigationEnabled, allLiveQuestionsClosed, showAllQuestionsClosedNotice])

  useEffect(() => {
    if (!question?.id || !submissionsClosed || navigationEnabled) return
    const key = String(question.id)
    if (closedNoticeShownRef.current.has(key)) return
    closedNoticeShownRef.current.add(key)
    showClosedByHostNotice(question.text)
  }, [question?.id, question?.text, submissionsClosed, showClosedByHostNotice])

  const activeQuestionsRef = useRef(activeQuestions)
  activeQuestionsRef.current = activeQuestions

  const addUnseenActivatedQuestion = useCallback(
    (questionId) => {
      const qid = Number(questionId)
      if (!qid || !navigationEnabled) return
      const opened = useParticipantStore.getState().quizQuestionOpenedAt || {}
      if (opened[String(qid)]) return
      setUnseenActivatedQuestionIds((prev) => {
        if (prev.has(qid)) return prev
        const next = new Set(prev)
        next.add(qid)
        return next
      })
    },
    [navigationEnabled],
  )

  const clearUnseenActivatedQuestion = useCallback((questionId) => {
    const qid = Number(questionId)
    if (!qid) return
    setUnseenActivatedQuestionIds((prev) => {
      if (!prev.has(qid)) return prev
      const next = new Set(prev)
      next.delete(qid)
      return next
    })
  }, [])

  useEffect(() => {
    setUnseenActivatedQuestionIds(new Set())
  }, [effectiveSessionCode])

  useEffect(() => {
    setOtpSent(false)
    setOtpCode('')
    setOtpChannel(joinRequirement === 'name_mobile' ? 'mobile' : 'email')
  }, [effectiveSessionCode, joinRequirement])

  const liveUnseenSyncedRef = useRef(false)
  useEffect(() => {
    liveUnseenSyncedRef.current = false
  }, [effectiveSessionCode])

  useEffect(() => {
    if (!navigationEnabled || step !== 'active' || liveUnseenSyncedRef.current) return
    if (!activeQuestions.length) return
    liveUnseenSyncedRef.current = true
    const opened = quizQuestionOpenedAt || {}
    const toAdd = activeQuestions
      .filter((q) => q.isLive && !opened[String(q.id)])
      .map((q) => Number(q.id))
      .filter(Boolean)
    if (!toAdd.length) return
    setUnseenActivatedQuestionIds((prev) => {
      const next = new Set(prev)
      let changed = false
      for (const id of toAdd) {
        if (!next.has(id)) {
          next.add(id)
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [navigationEnabled, step, activeQuestions, quizQuestionOpenedAt])

  /** Host activated a question while participant was mid-timed-attempt — apply when idle. */
  const pendingActivatedQuestionIdRef = useRef(null)

  const tryApplyPendingActivatedQuestion = useCallback(() => {
    const pendingId = pendingActivatedQuestionIdRef.current
    if (pendingId == null) return false

    const visibleActiveQuestions = activeQuestionsRef.current
    if (!visibleActiveQuestions.some((q) => q.id === pendingId)) return false

    const store = useParticipantStore.getState()

    if (store.quizLiveQuestionId === pendingId) {
      pendingActivatedQuestionIdRef.current = null
      return false
    }

    const canNavigate = navigationEnabled
      ? canAutoNavigateToActivatedQuestion({
          activeQuestions: visibleActiveQuestions,
          liveQuestionId: store.quizLiveQuestionId,
          questionIndex: store.quizQuestionIndex,
          quizSubmittedQuestionIds: store.quizSubmittedQuestionIds,
        })
      : !isParticipantAttemptingQuestion(
          getLockedNavigationQuestion(
            visibleActiveQuestions,
            store.quizLiveQuestionId,
            store.quizSubmittedQuestionIds,
          ),
          store.quizSubmittedQuestionIds,
        )
    if (!canNavigate) return false

    pendingActivatedQuestionIdRef.current = null
    setStep('active')
    setLiveQuestionId(pendingId)
    setSubmitted(false)
    return true
  }, [navigationEnabled, setLiveQuestionId, setSubmitted])

  const advanceToNextUnsubmittedActiveQuestion = useCallback(() => {
    if (navigationEnabled) return false
    const store = useParticipantStore.getState()
    const submittedIds = store.quizSubmittedQuestionIds || {}
    const visible = activeQuestionsRef.current
    const currentId = store.quizLiveQuestionId ?? question?.id ?? null
    const next = findNextUnsubmittedActiveQuestion(visible, submittedIds, currentId)
    if (!next) return false
    setLiveQuestionId(next.id)
    setSubmitted(false)
    return true
  }, [navigationEnabled, question?.id, setLiveQuestionId, setSubmitted])

  const handleHostQuestionActivated = useCallback(
    (questionId) => {
      playNewQuestion()
      addUnseenActivatedQuestion(questionId)
      if (randomQuestionOrderEnabled) return
      pendingActivatedQuestionIdRef.current = questionId
      tryApplyPendingActivatedQuestion()
    },
    [
      addUnseenActivatedQuestion,
      randomQuestionOrderEnabled,
      tryApplyPendingActivatedQuestion,
    ],
  )

  useEffect(() => {
    tryApplyPendingActivatedQuestion()
  }, [tryApplyPendingActivatedQuestion, activeQuestions, quizSubmittedQuestionIds, step])

  useEffect(() => {
    setSubmitted(questionLockedBySubmission)
  }, [questionLockedBySubmission, setSubmitted])

  const client = useMemo(() => {
    if (!effectiveSessionCode || !participantToken) return null
    return createRealtimeClient(
      '',
      { session: effectiveSessionCode, token: participantToken, role: 'participant' },
      'participant',
    )
  }, [effectiveSessionCode, participantToken])

  useEffect(() => {
    presentEndingSlideTypeRef.current = presentEndingSlideType
  }, [presentEndingSlideType])

  useEffect(() => {
    const unsub = useParticipantStore.persist.onFinishHydration(() => {
      setParticipantHydrated(true)
    })
    if (useParticipantStore.persist.hasHydrated()) {
      setParticipantHydrated(true)
    }
    return unsub
  }, [])

  useEffect(() => {
    if (!participantHydrated || !effectiveSessionCode) return
    const { participantToken: token, joinedSessionCode, clearParticipant } =
      useParticipantStore.getState()
    if (token && joinedSessionCode && joinedSessionCode !== effectiveSessionCode) {
      clearParticipant()
      setStep('join')
    }
  }, [participantHydrated, effectiveSessionCode])

  useEffect(() => {
    if (!participantHydrated || !session || !effectiveSessionCode) return
    const { participantToken: token, joinedSessionCode } = useParticipantStore.getState()
    if (!token || joinedSessionCode !== effectiveSessionCode) return
    setStep((current) => {
      if (current !== 'join') return current
      const s = session.status
      if (s === 'completed' || s === 'archived') return 'active'
      if (s === 'live' || s === 'paused') return 'active'
      return 'waiting'
    })
  }, [participantHydrated, session, effectiveSessionCode])

  useEffect(() => {
    sessionEndedNotifiedRef.current = false
    setSessionEndedModal(false)
  }, [effectiveSessionCode])

  useEffect(() => {
    if (!participantToken || !session) return
    if (session.status !== 'completed' && session.status !== 'archived') return
    freezeAllCountdowns()
    if (sessionEndedNotifiedRef.current) return
    sessionEndedNotifiedRef.current = true
    playSessionEnded()
    setSessionEndedModal(true)
  }, [participantToken, session?.status, freezeAllCountdowns])

  useEffect(() => {
    if (!isSessionEnded) return
    freezeAllCountdowns()
  }, [isSessionEnded, freezeAllCountdowns])

  useEffect(() => {
    if (!client || !effectiveSessionCode || !participantToken || !dbSessionId) return

    const offConnected = client.on(RealtimeEvent.CONNECTED, () => {
      // Session status arrives via SESSION_UPDATED setQueryData — do not invalidate
      // the public join lookup here (causes thundering-herd 404/5xx flashes).
      queryClient.invalidateQueries({ queryKey: ['participant-questions', dbSessionId] })
    })

    const offIpBlocked = client.on(RealtimeEvent.CONNECTION_IP_BLOCKED, () => {
      setIpBlocked(true)
      useParticipantStore.getState().clearParticipant?.()
      client.disconnect()
    })

    const offAdminClosed = client.on(RealtimeEvent.CONNECTION_CLOSED_BY_ADMIN, () => {
      // Connection closed by admin — do not auto-rejoin until refresh
    })

    const offReplacedDevice = client.on(RealtimeEvent.REPLACED_BY_NEW_DEVICE, () => {
      setReplacedByNewDevice(true)
      useParticipantStore.getState().clearParticipant?.()
      client.disconnect()
    })

    const offAnticheat = client.on(RealtimeEvent.PARTICIPANT_ANTICHEAT, (data) => {
      const pid = Number(data?.participant_id)
      const myId = Number(useParticipantStore.getState().joinedUser?.id)
      if (!Number.isFinite(pid) || !Number.isFinite(myId) || pid !== myId) return
      const count = Number(data?.tab_switch_count) || 0
      if (count > 0) setTabSwitchWarningCount(count)
      if (data?.blocked) {
        setQuizBlockedByAnticheat(true)
        setTabAwayWarning(false)
      }
    })

    const offSession = client.on(RealtimeEvent.SESSION_UPDATED, (data) => {
      const nextStatus =
        typeof data?.status === 'string'
          ? data.status
          : data?.status?.status != null
            ? String(data.status.status)
            : null
      const hasStartedAtPatch = data != null && Object.prototype.hasOwnProperty.call(data, 'started_at')
      if (
        nextStatus ||
        data?.advanced_active_slot != null ||
        hasStartedAtPatch ||
        data?.quiz_reset
      ) {
        const ended = nextStatus === 'completed' || nextStatus === 'archived'
        queryClient.setQueryData(['participant-session', effectiveSessionCode], (old) =>
          old
            ? {
                ...old,
                ...(nextStatus ? { status: nextStatus } : {}),
                ...(data?.advanced_active_slot != null
                  ? { advanced_active_slot: data.advanced_active_slot }
                  : {}),
                ...(hasStartedAtPatch ? { started_at: data.started_at ?? null } : {}),
                // Match backend clearParticipantFacingDisplaysOnEnd before settings WS lands.
                ...(ended
                  ? {
                      leaderboard_enabled: false,
                      current_rankings_enabled: false,
                      survey_results_enabled: false,
                    }
                  : {}),
              }
            : old,
        )
        // Always refetch on lifecycle changes — Zoom / CDN can leave the public lookup stale.
        if (
          nextStatus === 'live' ||
          nextStatus === 'paused' ||
          nextStatus === 'completed' ||
          nextStatus === 'archived'
        ) {
          queryClient.invalidateQueries({ queryKey: ['participant-session', effectiveSessionCode] })
        }
      }
      if (data?.quiz_reset === true) {
        resetQuizProgress()
        setAnswerRevealByQuestion({})
        setAllQuestionsClosedByHost(false)
        closedNoticeShownRef.current.clear()
        allQuestionsClosedNoticeShownRef.current = false
        pendingActivatedQuestionIdRef.current = null
      }
      // Only refetch public lookup when the event has no status to apply locally.
      if (!nextStatus) {
        queryClient.invalidateQueries({ queryKey: ['participant-session', effectiveSessionCode] })
      }
      queryClient.invalidateQueries({ queryKey: ['participant-questions', dbSessionId] })
      if (nextStatus === 'completed' || nextStatus === 'live') {
        queryClient.invalidateQueries({ queryKey: ['participant-leaderboard', dbSessionId] })
        queryClient.invalidateQueries({ queryKey: ['participant-survey-summary', dbSessionId] })
      }
      if (nextStatus === 'completed' || nextStatus === 'archived') {
        freezeAllCountdowns()
        if (!sessionEndedNotifiedRef.current) {
          sessionEndedNotifiedRef.current = true
          playSessionEnded()
          setSessionEndedModal(true)
        }
      }
      if (Array.isArray(data.leaderboard)) {
        setLeaderboard(data.leaderboard)
      }
    })

    const handleReattemptOpened = (data) => {
      const qid = Number(data?.question_id)
      if (!qid) return

      closedNoticeShownRef.current.delete(String(qid))

      closedNoticeShownRef.current.delete(String(qid))
      setAllQuestionsClosedByHost(false)

      const cachedQuestions = queryClient.getQueryData([
        'participant-questions',
        dbSessionId,
        participantToken,
      ])
      const cachedQuestion = Array.isArray(cachedQuestions)
        ? cachedQuestions.find((q) => Number(q.question_id) === qid)
        : null
      const timeLimitSeconds =
        Number(data?.time_limit_seconds) ||
        Number(cachedQuestion?.time_limit_seconds) ||
        0
      const liveActivatedAt = data?.live_activated_at || new Date().toISOString()

      if (dbSessionId) {
        queryClient.setQueryData(
          ['participant-questions', dbSessionId, participantToken],
          (old) => {
          if (!Array.isArray(old)) return old
          return old.map((q) =>
            Number(q.question_id) === qid
              ? {
                  ...q,
                  is_live: true,
                  live_activated_at: liveActivatedAt,
                  open_for_reattempt: true,
                  submissions_closed: false,
                }
              : q,
          )
        })
      }

      unlockQuestionForReattempt(qid, { timeLimitSeconds })
      addUnseenActivatedQuestion(qid)
      setStep('active')
      setLiveQuestionId(qid)
      setSubmitted(false)
      const preview = String(data?.question_text || '').trim()
      setReattemptModal({
        variant: 'info',
        title: 'Question reopened',
        message: preview
          ? `The host has reopened this question for another attempt:\n\n“${preview.slice(0, 120)}${preview.length > 120 ? '…' : ''}”\n\nYour previous answer was cleared. Submit a new response.`
          : 'The host has reopened a question for another attempt. Your previous answer was cleared. Submit a new response.',
        confirmLabel: 'Go to question',
      })
      queryClient.invalidateQueries({ queryKey: ['participant-session', effectiveSessionCode] })
      if (dbSessionId) {
        queryClient.invalidateQueries({ queryKey: ['participant-questions', dbSessionId] })
      }
    }

    const offQuestion = client.on('question_changed', (data) => {
      if (dbSessionId && data?.question_id != null) {
        queryClient.setQueryData(
          ['participant-questions', dbSessionId, participantToken],
          (old) => {
          if (!Array.isArray(old)) return old
          const qid = Number(data.question_id)
          return old.map((q) => {
            if (Number(q.question_id) !== qid) return q
            return {
              ...q,
              is_live: Boolean(data.is_live),
              live_activated_at:
                data.is_live && data.live_activated_at != null
                  ? data.live_activated_at
                  : data.is_live
                    ? q.live_activated_at
                    : null,
              open_for_reattempt:
                data.open_for_reattempt !== undefined
                  ? Boolean(data.open_for_reattempt)
                  : q.open_for_reattempt,
              submissions_closed:
                data.submissions_closed !== undefined
                  ? Boolean(data.submissions_closed)
                  : q.submissions_closed,
            }
          })
        })
      }

      queryClient.invalidateQueries({ queryKey: ['participant-questions', dbSessionId] })

      if (!data.question_id) return

      if (data.is_live) {
        handleHostQuestionActivated(data.question_id)
      } else {
        if (pendingActivatedQuestionIdRef.current === data.question_id) {
          pendingActivatedQuestionIdRef.current = null
        }
        clearUnseenActivatedQuestion(data.question_id)
        setLiveQuestionId((current) => (current === data.question_id ? null : current))
      }
    })

    const offReattempt = client.on(RealtimeEvent.QUESTION_REATTEMPT_OPENED, handleReattemptOpened)

    const offSubmissionsClosed = client.on(
      RealtimeEvent.QUESTION_SUBMISSIONS_CLOSED,
      (data) => {
        const qid = Number(data?.question_id)
        if (!qid) return

        if (dbSessionId) {
          queryClient.setQueryData(
            ['participant-questions', dbSessionId, participantToken],
            (old) => {
            if (!Array.isArray(old)) return old
            return old.map((q) =>
              Number(q.question_id) === qid
                ? { ...q, submissions_closed: true }
                : q,
            )
          })
        }

        const key = String(qid)
        if (!closedNoticeShownRef.current.has(key)) {
          closedNoticeShownRef.current.add(key)
          if (!navigationEnabled) {
            showClosedByHostNotice(data?.question_text)
          }
        }
      },
    )

    const offAllQuestionsClosed = client.on(
      RealtimeEvent.ALL_QUESTIONS_SUBMISSIONS_CLOSED,
      () => {
        if (dbSessionId) {
          queryClient.setQueryData(
            ['participant-questions', dbSessionId, participantToken],
            (old) => {
            if (!Array.isArray(old)) return old
            return old.map((q) =>
              q.is_live === true || q.is_live === 1 || q.is_live === '1'
                ? { ...q, submissions_closed: true }
                : q,
            )
          })
        }
        setAllQuestionsClosedByHost(true)
        if (!allQuestionsClosedNoticeShownRef.current) {
          allQuestionsClosedNoticeShownRef.current = true
          showAllQuestionsClosedNotice()
        }
      },
    )

    const offAnswerReveal = client.on(RealtimeEvent.ANSWER_REVEALED, (data) => {
      const qid = String(data?.question_id ?? '')
      if (!qid) return
      const revealed = Boolean(data.answer_revealed)
      const correctOptionIds = (data.correct_option_ids || []).map(Number)
      const correctMatchingPairs = data.correct_matching_pairs || null
      setAnswerRevealByQuestion((prev) => ({
        ...prev,
        [qid]: {
          revealed,
          correctOptionIds,
          correctMatchingPairs,
        },
      }))
      if (revealed) {
        const state = useParticipantStore.getState()
        const q = activeQuestionsRef.current.find((item) => String(item.id) === qid)
        const response = state.quizResponses?.[qid] || state.quizResponses?.[Number(qid)]
        const submitted = Boolean((state.quizSubmittedQuestionIds || {})[qid])
        const isCorrect =
          submitted && q
            ? isParticipantChoiceCorrect(q, response, {
                revealed: true,
                correctOptionIds,
                correctMatchingPairs,
              })
            : null
        if (isCorrect === true) playAnswerCorrect()
        else if (isCorrect === false) playAnswerWrong()
        else playAnswerReveal()
      }
      queryClient.invalidateQueries({ queryKey: ['participant-questions', dbSessionId] })
    })

    const offResp = client.on('response_received', () => {
      // queryClient.invalidateQueries({ queryKey: ['participant-qa', dbSessionId] }) // Q&A feature disabled
      queryClient.invalidateQueries({ queryKey: ['participant-survey-results'] })
      queryClient.invalidateQueries({ queryKey: ['participant-survey-summary', dbSessionId] })
    })

    const offLeaderboard = client.on(RealtimeEvent.LEADERBOARD_UPDATE, (data) => {
      playLeaderboardUpdate()
      if (Array.isArray(data.leaderboard)) {
        setLeaderboard(data.leaderboard)
      }
      if (data.question_id != null && data.question_leaderboard) {
        setQuestionLeaderboardByQuestion((prev) => ({
          ...prev,
          [String(data.question_id)]: data.question_leaderboard,
        }))
      }
      // Refetch so "me" / out-of-top-10 rank stays accurate for this participant.
      if (dbSessionId) {
        queryClient.invalidateQueries({ queryKey: ['participant-leaderboard', dbSessionId] })
      }
    })

    const offSessionSettings = client.on(RealtimeEvent.SESSION_SETTINGS_UPDATED, (data) => {
      const previousSession = queryClient.getQueryData(['participant-session', effectiveSessionCode])
      const wasLeaderboardEnabled = Boolean(
        previousSession?.leaderboard_enabled || previousSession?.current_rankings_enabled,
      )
      const isLeaderboardEnabled =
        data.leaderboard_enabled !== undefined || data.current_rankings_enabled !== undefined
          ? Boolean(data.leaderboard_enabled) || Boolean(data.current_rankings_enabled)
          : wasLeaderboardEnabled
      const wasSurveyResultsEnabled = Boolean(previousSession?.survey_results_enabled)
      const isSurveyResultsEnabled =
        data.survey_results_enabled !== undefined
          ? Boolean(data.survey_results_enabled)
          : wasSurveyResultsEnabled
      const wasParticipantCountVisible = Boolean(previousSession?.show_participant_count)
      const isParticipantCountVisible =
        data.show_participant_count !== undefined
          ? Boolean(data.show_participant_count)
          : wasParticipantCountVisible

      queryClient.setQueryData(['participant-session', effectiveSessionCode], (old) =>
        old
          ? {
              ...old,
              leaderboard_enabled:
                data.leaderboard_enabled !== undefined
                  ? Boolean(data.leaderboard_enabled)
                  : old.leaderboard_enabled,
              current_rankings_enabled:
                data.current_rankings_enabled !== undefined
                  ? Boolean(data.current_rankings_enabled)
                  : old.current_rankings_enabled,
              leaderboard_top_n:
                data.leaderboard_top_n !== undefined
                  ? Number(data.leaderboard_top_n) || old.leaderboard_top_n
                  : old.leaderboard_top_n,
              survey_results_enabled: isSurveyResultsEnabled,
              show_participant_count: isParticipantCountVisible,
              show_session_title:
                data.show_session_title !== undefined
                  ? data.show_session_title !== false
                  : old.show_session_title,
              show_app_logo:
                data.show_app_logo !== undefined
                  ? data.show_app_logo !== false
                  : old.show_app_logo,
              participants_count: isParticipantCountVisible
                ? old.participants_count
                : null,
              live_participants_count: isParticipantCountVisible
                ? old.live_participants_count
                : null,
              participant_navigation_enabled:
                data.participant_navigation_enabled ?? old.participant_navigation_enabled,
              quiz_total_time_minutes:
                data.quiz_total_time_minutes !== undefined
                  ? data.quiz_total_time_minutes
                  : old.quiz_total_time_minutes,
              quiz_total_question_timers_enabled:
                data.quiz_total_question_timers_enabled !== undefined
                  ? Boolean(data.quiz_total_question_timers_enabled)
                  : old.quiz_total_question_timers_enabled,
              quiz_total_time_synced:
                data.quiz_total_time_synced !== undefined
                  ? Boolean(data.quiz_total_time_synced)
                  : old.quiz_total_time_synced,
              random_question_order_enabled:
                data.random_question_order_enabled ?? old.random_question_order_enabled,
              allow_late_join:
                data.allow_late_join !== undefined ? data.allow_late_join : old.allow_late_join,
              join_locked:
                data.join_locked !== undefined
                  ? Boolean(data.join_locked)
                  : old.join_locked,
              tab_switch_detection_enabled:
                data.tab_switch_detection_enabled !== undefined
                  ? Boolean(data.tab_switch_detection_enabled)
                  : old.tab_switch_detection_enabled,
              tab_switch_block_after:
                data.tab_switch_block_after !== undefined
                  ? data.tab_switch_block_after
                  : old.tab_switch_block_after,
              single_device_join_enabled:
                data.single_device_join_enabled !== undefined
                  ? Boolean(data.single_device_join_enabled)
                  : old.single_device_join_enabled,
              certificate_enabled:
                data.certificate_enabled !== undefined
                  ? Boolean(data.certificate_enabled)
                  : old.certificate_enabled,
              certificate_download_enabled:
                data.certificate_download_enabled !== undefined
                  ? Boolean(data.certificate_download_enabled)
                  : old.certificate_download_enabled,
              join_blocked:
                data.join_blocked !== undefined
                  ? Boolean(data.join_blocked)
                  : old.join_blocked,
              join_blocked_message:
                data.join_blocked_message !== undefined
                  ? data.join_blocked_message
                  : old.join_blocked_message,
              join_blocked_reason:
                data.join_blocked_reason !== undefined
                  ? data.join_blocked_reason
                  : old.join_blocked_reason,
              participant_theme:
                data.participant_theme !== undefined
                  ? normalizeParticipantTheme(data.participant_theme)
                  : old.participant_theme,
              participant_theme_custom:
                data.participant_theme_custom !== undefined
                  ? data.participant_theme_custom
                  : old.participant_theme_custom,
              present_mode_settings:
                data.present_mode_settings !== undefined
                  ? data.present_mode_settings
                  : old.present_mode_settings,
              present_theme_mode:
                data.present_theme_mode !== undefined
                  ? data.present_theme_mode
                  : old.present_theme_mode,
              present_theme:
                data.present_theme !== undefined ? data.present_theme : old.present_theme,
              present_theme_custom:
                data.present_theme_custom !== undefined
                  ? data.present_theme_custom
                  : old.present_theme_custom,
              logo_url: data.logo_url !== undefined ? data.logo_url : old.logo_url,
              session_logo_placement:
                data.session_logo_placement !== undefined
                  ? data.session_logo_placement
                  : old.session_logo_placement,
            }
          : old,
      )

      if (!wasParticipantCountVisible && isParticipantCountVisible) {
        queryClient.invalidateQueries({ queryKey: ['participant-session', effectiveSessionCode] })
      }

        if (!wasLeaderboardEnabled && isLeaderboardEnabled) {
        playLeaderboardShown()
        setStep((current) => {
          if (current === 'join' || current === 'waiting') return current
          return presentEndingSlideTypeRef.current === 'podium' ? 'podium' : 'leaderboard'
        })
        queryClient.invalidateQueries({ queryKey: ['participant-leaderboard', dbSessionId] })
        queryClient.invalidateQueries({ queryKey: ['participant-session', effectiveSessionCode] })
      }

      if (
        isLeaderboardEnabled &&
        data.leaderboard_top_n !== undefined &&
        Number(data.leaderboard_top_n) !== Number(previousSession?.leaderboard_top_n)
      ) {
        queryClient.invalidateQueries({ queryKey: ['participant-leaderboard', dbSessionId] })
      }

      if (wasLeaderboardEnabled && !isLeaderboardEnabled) {
        setPresentEndingSlideType(null)
        setStep((current) =>
          current === 'leaderboard' || current === 'podium' ? 'active' : current,
        )
      }

      if (!wasSurveyResultsEnabled && isSurveyResultsEnabled) {
        setStep((current) => {
          if (current === 'join' || current === 'waiting') return current
          return 'surveyEnding'
        })
        queryClient.invalidateQueries({ queryKey: ['participant-survey-summary', dbSessionId] })
        queryClient.invalidateQueries({ queryKey: ['participant-session', effectiveSessionCode] })
      }

      if (wasSurveyResultsEnabled && !isSurveyResultsEnabled) {
        setStep((current) => {
          if (current !== 'surveyEnding') return current
          const status = queryClient.getQueryData([
            'participant-session',
            effectiveSessionCode,
          ])?.status
          // Session end clears the toggle — stay on ending for thanks-only UI.
          if (status === 'completed' || status === 'archived') return current
          return 'active'
        })
      }
    })

    const offParticipantPresence = client.on(RealtimeEvent.PARTICIPANT_PRESENCE, (data) => {
      const liveCount = Number(data?.live_participants_count)
      if (!Number.isFinite(liveCount) || liveCount < 0) return
      queryClient.setQueryData(['participant-session', effectiveSessionCode], (old) => {
        if (!old?.show_participant_count) return old
        return {
          ...old,
          live_participants_count: liveCount,
          participants_count: liveCount,
        }
      })
    })

    const offQuestionLbVisibility = client.on(
      RealtimeEvent.QUESTION_LEADERBOARD_VISIBILITY,
      (data) => {
        const qid = String(data?.question_id ?? '')
        if (!qid) return
        setQuestionLbVisibleByQuestion((prev) => ({
          ...prev,
          [qid]: Boolean(data.show_leaderboard),
        }))
        if (data.show_leaderboard) {
          playLeaderboardShown()
        }
        if (!data.show_leaderboard) {
          setQuestionLeaderboardByQuestion((prev) => {
            const next = { ...prev }
            delete next[qid]
            return next
          })
        }
        queryClient.invalidateQueries({ queryKey: ['participant-survey-results'] })
        queryClient.invalidateQueries({ queryKey: ['participant-questions', dbSessionId] })
      },
    )

    const offPresentSlide = client.on(RealtimeEvent.PRESENT_SLIDE_CHANGED, (data) => {
      const slideType = data?.slide_type != null ? String(data.slide_type) : null
      if (slideType === 'podium') {
        setPresentEndingSlideType('podium')
        setStep((current) => {
          if (current === 'join' || current === 'waiting') return current
          return 'podium'
        })
        queryClient.invalidateQueries({ queryKey: ['participant-leaderboard', dbSessionId] })
        return
      }
      if (slideType === 'leaderboard') {
        setPresentEndingSlideType('leaderboard')
        setStep((current) => {
          if (current === 'join' || current === 'waiting') return current
          return 'leaderboard'
        })
        queryClient.invalidateQueries({ queryKey: ['participant-leaderboard', dbSessionId] })
        return
      }
      // Host left ending slides — clear podium/rankings ending sub-screen hint.
      if (slideType === 'question' || slideType === 'participants' || slideType === 'distributedQuiz') {
        setPresentEndingSlideType(null)
      }
    })

    client.connect()

    return () => {
      offConnected()
      offIpBlocked()
      offAdminClosed()
      offReplacedDevice()
      offAnticheat()
      offSession()
      offQuestion()
      offReattempt()
      offSubmissionsClosed()
      offAllQuestionsClosed()
      offAnswerReveal()
      offResp()
      offLeaderboard()
      offSessionSettings()
      offParticipantPresence()
      offQuestionLbVisibility()
      offPresentSlide()
      client.disconnect()
    }
  }, [
    client,
    effectiveSessionCode,
    participantToken,
    queryClient,
    dbSessionId,
    unlockQuestionForReattempt,
    setLiveQuestionId,
    handleHostQuestionActivated,
    freezeAllCountdowns,
    showClosedByHostNotice,
    showAllQuestionsClosedNotice,
    navigationEnabled,
    resetQuizProgress,
  ])

  useEffect(() => {
    if (showOverallLeaderboardTab && dbSessionId) {
      queryClient.invalidateQueries({ queryKey: ['participant-leaderboard', dbSessionId] })
    }
  }, [showOverallLeaderboardTab, dbSessionId, queryClient])

  useEffect(() => {
    if (showSurveyResults && dbSessionId) {
      queryClient.invalidateQueries({ queryKey: ['participant-survey-summary', dbSessionId] })
    }
  }, [showSurveyResults, dbSessionId, queryClient])

  useEffect(() => {
    if (step === 'join' || step === 'waiting') return
    if (showOverallLeaderboardTab) {
      const target =
        presentEndingSlideType === 'podium' ? 'podium' : 'leaderboard'
      if (step !== target) setStep(target)
      return
    }
    if (showSurveyEndingScreen && step !== 'surveyEnding') {
      setStep('surveyEnding')
      return
    }
    if (!showOverallLeaderboardTab && !showSurveyEndingScreen) {
      if (step === 'leaderboard' || step === 'podium' || step === 'surveyEnding') {
        setStep('active')
      }
    }
  }, [showOverallLeaderboardTab, showSurveyEndingScreen, presentEndingSlideType, step])

  // Q&A feature disabled — leave any stale 'qa' step
  useEffect(() => {
    if (step === 'qa') setStep('active')
  }, [step])

  useEffect(() => {
    if (!activeQuestions.length) {
      setLiveQuestionId(null)
      setQuestionIndex(0)
      return
    }

    if (!navigationEnabled) {
      const locked = getLockedNavigationQuestion(
        activeQuestions,
        liveQuestionId,
        quizSubmittedQuestionIds,
      )
      if (locked) {
        const idx = activeQuestions.findIndex((q) => q.id === locked.id)
        if (idx !== -1) setQuestionIndex(idx)
        if (liveQuestionId !== locked.id) {
          setLiveQuestionId(locked.id)
        }
      }
      return
    }

    if (randomQuestionOrderEnabled) {
      setQuestionIndex((prev) => clamp(prev, 0, activeQuestions.length - 1))
      return
    }

    if (liveQuestionId) {
      const idx = activeQuestions.findIndex((q) => q.id === liveQuestionId)
      if (idx !== -1) {
        setQuestionIndex(idx)
        return
      }
      setLiveQuestionId(null)
    }

    setQuestionIndex((prev) => clamp(prev, 0, activeQuestions.length - 1))
  }, [
    activeQuestions,
    liveQuestionId,
    navigationEnabled,
    randomQuestionOrderEnabled,
    quizSubmittedQuestionIds,
    setLiveQuestionId,
    setQuestionIndex,
  ])

  useEffect(() => {
    if (navigationEnabled || step !== 'active' || !activeQuestions.length) return
    const submittedIds = quizSubmittedQuestionIds || {}
    const currentId = question?.id
    if (!currentId || !submittedIds[String(currentId)]) return
    if (tryApplyPendingActivatedQuestion()) return
    advanceToNextUnsubmittedActiveQuestion()
  }, [
    navigationEnabled,
    step,
    activeQuestions,
    question?.id,
    quizSubmittedQuestionIds,
    tryApplyPendingActivatedQuestion,
    advanceToNextUnsubmittedActiveQuestion,
  ])

  const displayQuestionIndex = useMemo(() => {
    if (!question?.id || !activeQuestions.length) return 0
    const idx = activeQuestions.findIndex((q) => q.id === question.id)
    return idx !== -1 ? idx : clamp(questionIndex, 0, activeQuestions.length - 1)
  }, [question?.id, activeQuestions, questionIndex])

  // Serial for "Q#" labels. participantQuestions is live-only, so list findIndex is often 0
  // under one-at-a-time activation — prefer API display_order / Advanced slot first.
  const questionSerialNumber = useMemo(() => {
    if (!question?.id) return null
    if (randomQuestionOrderEnabled && activeQuestions.length > 1) {
      const navIdx = activeQuestions.findIndex((q) => Number(q.id) === Number(question.id))
      if (navIdx !== -1) return navIdx + 1
    }
    if (isAdvancedBuilderSession(session)) {
      const slot = Number(session?.advanced_active_slot)
      if (Number.isFinite(slot) && slot > 0) return slot
    }
    const order = Number(question.display_order)
    if (Number.isFinite(order) && order > 0) return order
    if (mappedQuestions.length > 1) {
      const overallIdx = mappedQuestions.findIndex((q) => Number(q.id) === Number(question.id))
      if (overallIdx !== -1) return overallIdx + 1
    }
    return displayQuestionIndex + 1
  }, [
    question?.id,
    question?.display_order,
    randomQuestionOrderEnabled,
    activeQuestions,
    mappedQuestions,
    displayQuestionIndex,
    session,
  ])

  // null total when live-only list would show a fake "/ 1" beside a higher serial.
  const questionSerialTotal = useMemo(() => {
    if (randomQuestionOrderEnabled && activeQuestions.length > 1) return activeQuestions.length
    if (mappedQuestions.length > 1) return mappedQuestions.length
    if (isAdvancedBuilderSession(session)) {
      const perParticipant = Number(session?.questions_per_participant)
      if (Number.isFinite(perParticipant) && perParticipant > 0) return perParticipant
    }
    const order = Number(question?.display_order)
    if (mappedQuestions.length <= 1 && Number.isFinite(order) && order > 1) return null
    return mappedQuestions.length || activeQuestions.length || null
  }, [
    randomQuestionOrderEnabled,
    activeQuestions.length,
    mappedQuestions.length,
    session,
    question?.display_order,
  ])

  /** Among questions reached so far (0..displayQuestionIndex): answered vs left blank.
   * Current unanswered question is omitted from left blank until its timer hits 0
   * (or until the participant navigates away if untimed). */
  const attemptStats = useMemo(() => {
    const list = activeQuestions
    const end = Math.min(Number(displayQuestionIndex) || 0, list.length - 1)
    if (end < 0 || !list.length) return { answered: 0, leftBlank: 0, reached: 0 }
    let answered = 0
    let leftBlank = 0
    for (let i = 0; i <= end; i += 1) {
      const q = list[i]
      const hasAnswer = participantQuestionHasAnswer(q, responses[q?.id])
      if (hasAnswer) {
        answered += 1
        continue
      }
      const isCurrent = i === end
      if (isCurrent) {
        const timerStillRunning = hasQuestionCountdown && questionTimer > 0
        if (timerStillRunning || !hasQuestionCountdown) continue
      }
      leftBlank += 1
    }
    return { answered, leftBlank, reached: end + 1 }
  }, [
    activeQuestions,
    displayQuestionIndex,
    responses,
    hasQuestionCountdown,
    questionTimer,
  ])

  const isLastDisplayedQuestion = useMemo(() => {
    if (!navigationEnabled) return true
    return activeQuestions.length > 0 && displayQuestionIndex === activeQuestions.length - 1
  }, [navigationEnabled, activeQuestions.length, displayQuestionIndex])

  const multiNavTimedSession = useMemo(
    () => navigationEnabled && sessionHasTimedQuestions(activeQuestions),
    [navigationEnabled, activeQuestions],
  )

  const lastActivatedLiveQuestion = useMemo(
    () => (multiNavTimedSession ? getLastActivatedLiveQuestion(activeQuestions) : null),
    [multiNavTimedSession, activeQuestions],
  )

  const canShowPreviousQuestion = useMemo(() => {
    if (!navigationEnabled) return false
    // Lockstep: everyone stays on the shared question until the schedule moves.
    if (syncedQuestionLockstep && !sessionTimerExpired && !isSessionEnded) return false
    if (sessionQuizTotalTimeEnabled) {
      return canShowPreviousForQuizTotalTimeMultiNav(
        mappedQuestions,
        quizExplicitSubmittedQuestionIds,
        sessionTimerExpired,
        allQuestionsClosedByHost,
      )
    }
    if (multiNavTimedSession) {
      return canShowPreviousForTimedMultiNav(
        activeQuestions,
        quizExplicitSubmittedQuestionIds,
      )
    }
    return canShowPreviousForUntimedMultiNav(activeQuestions)
  }, [
    navigationEnabled,
    syncedQuestionLockstep,
    isSessionEnded,
    sessionQuizTotalTimeEnabled,
    sessionTimerExpired,
    allQuestionsClosedByHost,
    mappedQuestions,
    multiNavTimedSession,
    activeQuestions,
    quizExplicitSubmittedQuestionIds,
  ])

  const highlightNextButton = useMemo(() => {
    if (!navigationEnabled || unseenActivatedQuestionIds.size === 0) return false
    const currentId = question?.id
    return activeQuestions.some(
      (q, idx) =>
        unseenActivatedQuestionIds.has(q.id) &&
        q.id !== currentId &&
        idx > displayQuestionIndex,
    )
  }, [
    navigationEnabled,
    unseenActivatedQuestionIds,
    activeQuestions,
    question?.id,
    displayQuestionIndex,
  ])

  const showNewQuestionAlert = useMemo(() => {
    if (!navigationEnabled || unseenActivatedQuestionIds.size === 0) return false
    const currentId = question?.id
    return [...unseenActivatedQuestionIds].some((id) => id !== currentId)
  }, [navigationEnabled, unseenActivatedQuestionIds, question?.id])

  const canSubmitCurrentQuestion = useMemo(() => {
    if (!question?.id) return false
    if ((quizSubmittedQuestionIds || {})[String(question.id)]) return false
    return participantQuestionHasAnswer(question, responses[question.id])
  }, [question, responses, quizSubmittedQuestionIds])

  const hasFinalizePayload = useMemo(
    () =>
      activeQuestions.some((q) =>
        shouldIncludeQuestionInFinalize(
          q,
          quizSubmittedQuestionIds,
          navigationEnabled,
          responses,
          participantEditPolicy,
        ),
      ),
    [activeQuestions, responses, quizSubmittedQuestionIds, navigationEnabled, participantEditPolicy],
  )

  const currentQuestionAnswered = useMemo(
    () => participantQuestionHasAnswer(question, responses[question?.id]),
    [question, responses],
  )

  const canGoToNextQuestion = useMemo(() => {
    if (sessionTimerExpired) return true
    if (!hasQuestionCountdown) return true
    if (questionTimer === 0) return true
    // Lockstep: never unlock Submit/Next early by selecting an answer.
    if (syncedQuestionLockstep) return false
    if (questionLockedBySubmission) return true
    return currentQuestionAnswered
  }, [
    sessionTimerExpired,
    hasQuestionCountdown,
    questionLockedBySubmission,
    questionTimer,
    currentQuestionAnswered,
    syncedQuestionLockstep,
  ])

  const goToQuestionIndex = useCallback(
    (nextIndex) => {
      if (!navigationEnabled || !activeQuestions.length) return
      // Lockstep navigation is driven by the shared schedule only.
      if (syncedQuestionLockstep && !sessionTimerExpired && !isSessionEnded) return
      const n = clamp(nextIndex, 0, activeQuestions.length - 1)
      if (
        hasQuestionCountdown &&
        !sessionTimerExpired &&
        n > displayQuestionIndex &&
        !canGoToNextQuestion
      ) {
        return
      }
      setLiveQuestionId(null)
      setQuestionIndex(n)
    },
    [
      activeQuestions.length,
      hasQuestionCountdown,
      sessionTimerExpired,
      displayQuestionIndex,
      canGoToNextQuestion,
      navigationEnabled,
      syncedQuestionLockstep,
      isSessionEnded,
      setLiveQuestionId,
      setQuestionIndex,
    ],
  )

  useEffect(() => {
    if (isSessionEnded) return
    if (step !== 'active') return
    if (!hasCountdown) return
    const id = setInterval(() => setCountdownTick((t) => t + 1), 1000)
    return () => clearInterval(id)
  }, [isSessionEnded, step, hasCountdown])

  useEffect(() => {
    if (isSessionEnded) return
    if (step !== 'active') return
    if (!sessionQuizTotalTimeEnabled) return
    if (!activeQuestions.length) return
    if (quizTotalTimeSynced) {
      const sharedEndsAt = getQuizTotalEndsAt(session)
      if (sharedEndsAt == null) return
      syncQuizSessionCountdownEndsAt(sharedEndsAt)
      return
    }
    startQuizSessionCountdown(Number(session?.quiz_total_time_minutes))
  }, [
    isSessionEnded,
    step,
    sessionQuizTotalTimeEnabled,
    quizTotalTimeSynced,
    activeQuestions.length,
    session?.quiz_total_time_minutes,
    session?.started_at,
    startQuizSessionCountdown,
    syncQuizSessionCountdownEndsAt,
    session,
  ])

  useEffect(() => {
    if (!sessionQuizTotalTimeEnabled || !sessionTimerExpired) return
    freezeQuizSessionCountdown()
  }, [sessionQuizTotalTimeEnabled, sessionTimerExpired, freezeQuizSessionCountdown])

  useEffect(() => {
    if (!sessionTimerExpired) {
      quizExpiryFinalizeStartedRef.current = false
    }
  }, [sessionTimerExpired])

  useEffect(() => {
    if (isSessionEnded) return
    if (step !== 'active' || !question?.id) return
    if (!hasQuestionCountdown) {
      return
    }
    const qid = question.id
    const s = useParticipantStore.getState()
    const submittedIds = s.quizSubmittedQuestionIds || {}
    const qidStr = String(qid)
    const byQuestion = s.quizCountdownByQuestion || {}
    const existingCountdown = byQuestion[qidStr]

    // Shared lockstep: always use the schedule slot end (same for every participant).
    if (syncedQuestionLockstep) {
      const slot =
        syncedQuestionSchedule.find((row) => String(row.questionId) === qidStr) ||
        syncedQuestionSchedule[syncedScheduleIndex]
      if (slot?.endMs) {
        if (
          !existingCountdown ||
          existingCountdown.frozen != null ||
          Math.abs((existingCountdown.endsAt || 0) - slot.endMs) > 250
        ) {
          setQuizCountdown({ questionId: qid, endsAt: slot.endMs })
        }
      }
      return
    }

    if (submittedIds[qidStr]) {
      if (!existingCountdown) {
        setQuizCountdown({ questionId: qid, endsAt: Date.now() })
        useParticipantStore.getState().freezeCountdownAfterSubmit(qid)
      }
      return
    }
    const hostDeadline = getQuestionDeadlineMs(question)
    // Strict late join: resync sticky early/fallback endsAt to the host deadline once known.
    // Quiz-total dual mode uses personal question clocks (strictLateJoin is already false).
    if (
      strictLateJoin &&
      hostDeadline != null &&
      existingCountdown?.endsAt != null &&
      existingCountdown.frozen == null &&
      Math.abs(existingCountdown.endsAt - hostDeadline) > 250
    ) {
      setQuizCountdown({ questionId: qid, endsAt: hostDeadline })
      return
    }
    if (existingCountdown?.endsAt != null && existingCountdown.endsAt > Date.now()) {
      return
    }
    const endsAt = getCountdownEndsAtForQuestion({
      question,
      strictLateJoin,
    })
    if (endsAt == null) return
    setQuizCountdown({ questionId: qid, endsAt })
  }, [
    isSessionEnded,
    step,
    question,
    hasQuestionCountdown,
    timeLimit,
    strictLateJoin,
    setQuizCountdown,
    quizSubmittedQuestionIds,
    syncedQuestionLockstep,
    syncedQuestionSchedule,
    syncedScheduleIndex,
  ])

  useEffect(() => {
    if (step !== 'active' || !question?.id) return
    markQuestionOpened(question.id)
    clearUnseenActivatedQuestion(question.id)
  }, [step, question?.id, markQuestionOpened, clearUnseenActivatedQuestion])

  useEffect(() => {
    if (!session) return
    if (session.status === 'live' && step === 'waiting') {
      setTransitioningLive(true)
      const id = setTimeout(() => {
        setTransitioningLive(false)
        setStep('active')
      }, 900)
      return () => clearTimeout(id)
    }
  }, [session, step])

  // Q&A feature disabled
  // const approvedQa = useMemo(
  //   () => (qaQuery.data || []).filter((q) => q.moderation_status === 'approved'),
  //   [qaQuery.data],
  // )

  const hasAnyQuestionSaved = useMemo(
    () => Object.keys(quizSubmittedQuestionIds || {}).length > 0,
    [quizSubmittedQuestionIds],
  )

  const leaderboardQuery = useQuery({
    queryKey: ['participant-leaderboard', dbSessionId, participantToken],
    queryFn: () => getSessionLeaderboardApi(participantToken, dbSessionId),
    enabled: Boolean(participantToken && dbSessionId && showOverallLeaderboardTab),
    staleTime: 5000,
  })

  const surveySummaryQuery = useQuery({
    queryKey: ['participant-survey-summary', dbSessionId, participantToken],
    queryFn: () => getParticipantSessionSurveySummaryApi(participantToken, dbSessionId),
    enabled: Boolean(
      participantToken &&
        dbSessionId &&
        showSurveyResults &&
        (hasAnyQuestionSaved ||
          session?.survey_results_enabled ||
          step === 'surveyEnding'),
    ),
    staleTime: 5000,
    retry: (failureCount, error) => {
      // Host just enabled results — short retry window for read-after-write / WS race.
      if (error?.status === 403 && failureCount < 4) return true
      return failureCount < 1
    },
    retryDelay: (attempt) => Math.min(400 * 2 ** attempt, 2500),
    refetchInterval: showSurveyResults ? 8000 : false,
  })

  useEffect(() => {
    if (leaderboardQuery.data == null) return
    if (Array.isArray(leaderboardQuery.data)) {
      setLeaderboard(leaderboardQuery.data)
      return
    }
    if (Array.isArray(leaderboardQuery.data.leaderboard)) {
      setLeaderboard(leaderboardQuery.data.leaderboard)
    }
    setLeaderboardMe(leaderboardQuery.data.me ?? null)
  }, [leaderboardQuery.data])

  const currentResponse = responses[question?.id] || {}
  const hasSubmittedQuestion = questionLockedBySubmission
  const isAnswerRevealedByHost = Boolean(
    answerRevealByQuestion[String(question?.id)]?.revealed ?? question?.answerRevealed,
  )
  const canSeeAnswerReveal =
    !question?.isSurvey &&
    question?.type !== 'Poll' &&
    question?.isQuizMode !== false &&
    isAnswerRevealedByHost
  const answerRevealMeta = canSeeAnswerReveal
    ? {
        revealed: true,
        correctOptionIds:
          answerRevealByQuestion[String(question?.id)]?.correctOptionIds ??
          question?.correctOptionIds ??
          [],
        correctMatchingPairs:
          answerRevealByQuestion[String(question?.id)]?.correctMatchingPairs ??
          question?.correctMatchingPairs ??
          null,
      }
    : null
  const participantAnswerIsCorrect = useMemo(() => {
    if (!canSeeAnswerReveal || !hasSubmittedQuestion || !question) return null
    return isParticipantChoiceCorrect(question, currentResponse, answerRevealMeta)
  }, [
    canSeeAnswerReveal,
    hasSubmittedQuestion,
    question,
    currentResponse,
    answerRevealMeta,
  ])
  const currentQuestionLeaderboard = question?.id
    ? questionLeaderboardByQuestion[String(question.id)] || []
    : []
  const isCurrentQuestionLeaderboardVisible = question?.id
    ? Boolean(questionLbVisibleByQuestion[String(question.id)])
    : false
  const hasLocalAnswerForResults = Boolean(
    question && participantQuestionHasAnswer(question, currentResponse),
  )
  const canShowHostResults =
    step === 'active' &&
    isCurrentQuestionLeaderboardVisible &&
    Boolean(questionLockedBySubmission || submitted || hasLocalAnswerForResults)

  const showCurrentQuestionLeaderboard =
    !question?.isSurvey &&
    questionSupportsLeaderboard(question) &&
    canShowHostResults

  const showCurrentSurveyResults =
    questionSupportsParticipantResults(question) && canShowHostResults

  const tabSwitchDetectionEnabled = Boolean(session?.tab_switch_detection_enabled)
  const tabSwitchBlockAfter =
    session?.tab_switch_block_after != null && Number(session.tab_switch_block_after) > 0
      ? Number(session.tab_switch_block_after)
      : null
  const monitoringQuizTab =
    tabSwitchDetectionEnabled &&
    !quizBlockedByAnticheat &&
    step === 'active' &&
    Boolean(question) &&
    !isSessionEnded &&
    !question?.isSurvey &&
    question?.isQuizMode !== false &&
    !hasSubmittedQuestion

  useEffect(() => {
    if (!monitoringQuizTab || !participantToken || !dbSessionId) return undefined

    const reportLeave = () => {
      const now = Date.now()
      if (now - lastTabSwitchReportAtRef.current < 2500) return
      lastTabSwitchReportAtRef.current = now
      unlockTimerAudio()
      playTabSwitchAlert()
      void reportTabSwitchApi(participantToken, dbSessionId, question?.id)
        .then((result) => {
          const count = Number(result?.tab_switch_count) || 0
          if (count > 0) setTabSwitchWarningCount(count)
          if (result?.blocked) {
            setQuizBlockedByAnticheat(true)
            setTabAwayWarning(false)
            return
          }
          setTabAwayWarning(true)
        })
        .catch(() => {
          setTabAwayWarning(true)
        })
    }

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') reportLeave()
    }
    const onBlur = () => {
      if (document.visibilityState === 'hidden') return
      reportLeave()
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', onBlur)
    }
  }, [
    monitoringQuizTab,
    participantToken,
    dbSessionId,
    question?.id,
  ])

  const surveyResultsQuery = useQuery({
    queryKey: ['participant-survey-results', question?.id, participantToken],
    queryFn: () => getParticipantSurveyQuestionResultsApi(participantToken, question.id),
    enabled: Boolean(showCurrentSurveyResults && participantToken && question?.id),
    refetchInterval: showCurrentSurveyResults ? 5000 : false,
  })

  const buildFinalPayload = useCallback(() => {
    const { quizCountdownByQuestion: countdowns, quizQuestionOpenedAt: openedAt } =
      useParticipantStore.getState()
    const submittedIds = quizSubmittedQuestionIds || {}
    return activeQuestions
      .filter((q) =>
        shouldIncludeQuestionInFinalize(
          q,
          submittedIds,
          navigationEnabled,
          responses,
          participantEditPolicy,
        ),
      )
      .map((q) => {
        const payload = buildResponsePayloadForQuestion(q, responses[q.id])
        if (!payload) return null
        const responseTimeMs = computeResponseTimeMs(q, countdowns, openedAt)
        if (responseTimeMs != null) {
          payload.response_time_ms = responseTimeMs
        }
        return payload
      })
      .filter(Boolean)
  }, [activeQuestions, responses, quizSubmittedQuestionIds, navigationEnabled, participantEditPolicy])

  const submitQuestionById = useCallback(
    async (questionId) => {
      if (isSessionEnded) return false
      if (!participantToken || !questionId) return false
      const q = activeQuestions.find((item) => item.id === questionId)
      if (!q) return false
      const payload = buildResponsePayloadForQuestion(q, responses[questionId])
      if (!payload) return false
      const alreadySubmitted = Boolean((quizSubmittedQuestionIds || {})[String(questionId)])
      if (
        alreadySubmitted &&
        !participantCanUpdateSubmittedResponse(q, navigationEnabled, participantEditPolicy)
      ) {
        return true
      }

      const responseTimeMs = computeResponseTimeMs(
        q,
        useParticipantStore.getState().quizCountdownByQuestion,
        useParticipantStore.getState().quizQuestionOpenedAt,
      )
      if (responseTimeMs != null) {
        payload.response_time_ms = responseTimeMs
      }

      if (q.submissionsClosed && !q.openForReattempt) {
        setSubmitModal({
          variant: 'error',
          title: 'Question closed',
          message:
            'This question was closed by the host and is no longer accepting submissions.',
          confirmLabel: 'OK',
        })
        return false
      }

      try {
        await submitResponseApi(participantToken, payload)
        markQuestionsSubmitted([questionId])
        const limitSeconds = Math.max(0, Math.floor(Number(q.timeLimit) || 0))
        if (limitSeconds > 0) {
          const entry =
            useParticipantStore.getState().quizCountdownByQuestion?.[String(questionId)]
          const remaining =
            entry?.endsAt != null
              ? getRemainingQuestionSeconds(entry.endsAt)
              : Number(questionId) === Number(question?.id)
                ? questionTimer
                : 0
          recordQuestionSubmittedAt({
            questionId,
            elapsedSeconds: Math.max(0, limitSeconds - Math.max(0, remaining)),
          })
        }
        // Lockstep early save: keep the shared wall-clock countdown running.
        const skipFreezeForLockstep =
          syncedQuestionLockstep && hasQuestionCountdown && questionTimer > 0
        if (limitSeconds > 0 && !skipFreezeForLockstep) {
          freezeCountdownAfterSubmit(questionId)
        }
        playSubmitSuccess()
        return true
      } catch (err) {
        const message = err?.message || ''
        if (/closed/i.test(message)) {
          setSubmitModal({
            variant: 'error',
            title: 'Question closed',
            message:
              'This question was closed by the host and is no longer accepting submissions.',
            confirmLabel: 'OK',
          })
        }
        console.error(err)
        return false
      }
    },
    [
      isSessionEnded,
      participantToken,
      activeQuestions,
      responses,
      quizSubmittedQuestionIds,
      markQuestionsSubmitted,
      freezeCountdownAfterSubmit,
      recordQuestionSubmittedAt,
      navigationEnabled,
      participantEditPolicy,
      syncedQuestionLockstep,
      hasQuestionCountdown,
      questionTimer,
      question?.id,
    ],
  )

  // Lockstep: keep everyone on the shared schedule index; submit when the schedule advances.
  // No confirmation popup — save selection and move with the wall clock.
  useEffect(() => {
    if (!syncedQuestionLockstep || !navigationEnabled) return
    if (step !== 'active') return
    if (isSessionEnded || sessionTimerExpired) return
    if (!syncedQuestionSchedule.length) return
    const target = clamp(syncedScheduleIndex, 0, activeQuestions.length - 1)
    if (target === questionIndex) return

    const leaving = activeQuestions[questionIndex]
    const leavingId = leaving?.id
    let cancelled = false
    ;(async () => {
      if (leavingId != null && target > questionIndex) {
        await submitQuestionById(leavingId)
      }
      if (cancelled) return
      setLiveQuestionId(null)
      setQuestionIndex(target)
      setSubmitted(false)
    })()
    return () => {
      cancelled = true
    }
  }, [
    syncedQuestionLockstep,
    navigationEnabled,
    step,
    isSessionEnded,
    sessionTimerExpired,
    syncedQuestionSchedule.length,
    syncedScheduleIndex,
    questionIndex,
    activeQuestions,
    submitQuestionById,
    setLiveQuestionId,
    setQuestionIndex,
  ])

  const handleSubmitResponse = async () => {
    if (isSessionEnded || lastQuestionFinalized) return false
    const payloads = buildFinalPayload()
    if (!payloads.length || !participantToken) return false

    setIsSubmitting(true)
    try {
      await Promise.all(payloads.map((p) => submitResponseApi(participantToken, p)))
      const submittedIds = payloads.map((p) => p.question_id)
      markQuestionsSubmitted(submittedIds)
      if (
        navigationEnabled &&
        sessionLastQuestionId != null &&
        question?.id != null &&
        Number(question.id) === Number(sessionLastQuestionId)
      ) {
        markQuestionsExplicitlySubmitted([sessionLastQuestionId])
      }
      if (hasQuestionCountdown && question?.id) {
        const limitSeconds = Math.max(0, Math.floor(Number(question.timeLimit) || 0))
        if (limitSeconds > 0) {
          const entry =
            useParticipantStore.getState().quizCountdownByQuestion?.[String(question.id)]
          const remaining =
            entry?.endsAt != null
              ? getRemainingQuestionSeconds(entry.endsAt)
              : questionTimer
          recordQuestionSubmittedAt({
            questionId: question.id,
            elapsedSeconds: Math.max(0, limitSeconds - Math.max(0, remaining)),
          })
        }
        freezeCountdownAfterSubmit(question.id)
      }
      if (
        hasQuizCountdown &&
        navigationEnabled &&
        sessionLastQuestionId != null &&
        question?.id != null &&
        Number(question.id) === Number(sessionLastQuestionId)
      ) {
        freezeQuizSessionCountdown()
      }
      if (dbSessionId) {
        queryClient.invalidateQueries({ queryKey: ['participant-leaderboard', dbSessionId] })
      }
      playSubmitSuccess()
      return true
    } catch (err) {
      console.error(err)
      return false
    } finally {
      setIsSubmitting(false)
    }
  }

  // Quiz total expired: silently save any answered-but-unsubmitted questions once, then finish.
  useEffect(() => {
    if (!sessionQuizTotalTimeEnabled || !sessionTimerExpired || isSessionEnded) return
    if (step !== 'active') return
    if (quizExpiryFinalizeStartedRef.current) return
    quizExpiryFinalizeStartedRef.current = true

    ;(async () => {
      try {
        if (participantToken) {
          const payloads = buildFinalPayload()
          if (payloads.length) {
            await Promise.all(payloads.map((p) => submitResponseApi(participantToken, p)))
            markQuestionsSubmitted(payloads.map((p) => p.question_id))
          }
        }
        if (sessionLastQuestionId != null) {
          markQuestionsExplicitlySubmitted([sessionLastQuestionId])
        }
        freezeQuizSessionCountdown()
        if (dbSessionId) {
          queryClient.invalidateQueries({ queryKey: ['participant-leaderboard', dbSessionId] })
        }
      } catch (err) {
        console.error(err)
        // Still mark finished so the participant leaves the question UI.
        if (sessionLastQuestionId != null) {
          markQuestionsExplicitlySubmitted([sessionLastQuestionId])
        }
        freezeQuizSessionCountdown()
      }
    })()
  }, [
    sessionQuizTotalTimeEnabled,
    sessionTimerExpired,
    isSessionEnded,
    step,
    participantToken,
    buildFinalPayload,
    markQuestionsSubmitted,
    markQuestionsExplicitlySubmitted,
    sessionLastQuestionId,
    freezeQuizSessionCountdown,
    dbSessionId,
    queryClient,
  ])

  const handleSubmitCurrentQuestion = async () => {
    if (isSessionEnded || !question?.id) return
    if (
      (submissionsClosed && !question?.openForReattempt) ||
      (navigationEnabled && allQuestionsClosedByHost && !question?.openForReattempt)
    ) {
      if (navigationEnabled && allQuestionsClosedByHost) {
        showAllQuestionsClosedNotice()
      } else {
        showClosedByHostNotice(question.text)
      }
      return
    }
    if ((quizSubmittedQuestionIds || {})[String(question.id)]) {
      const moved = tryApplyPendingActivatedQuestion() || advanceToNextUnsubmittedActiveQuestion()
      if (!moved) {
        setSubmitModal({
          variant: 'success',
          title: 'Already submitted',
          message: 'Please wait for the host to open the next question.',
          confirmLabel: 'OK',
        })
      }
      return
    }
    setIsSubmitting(true)
    try {
      const ok = await submitQuestionById(question.id)
      if (ok) {
        setSubmitted(true)
        const moved =
          tryApplyPendingActivatedQuestion() || advanceToNextUnsubmittedActiveQuestion()
        if (moved) {
          setSubmitted(false)
        }
        setSubmitModal({
          variant: 'success',
          title: 'Submission successful',
          message: moved
            ? 'Your answer was submitted. Continue with the next question when you are ready.'
            : 'Your answer was submitted. Please wait for the host to open the next question.',
          confirmLabel: 'Continue',
        })
      } else {
        setSubmitModal({
          variant: 'error',
          title: 'Submission failed',
          message: 'We could not submit your answer. Check your connection and try again.',
          confirmLabel: 'Try again',
        })
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleNext = async () => {
    if (isSessionEnded || !navigationEnabled) return
    if (!question?.id || isLastDisplayedQuestion) return
    const submissionsBlocked =
      (submissionsClosed && !question?.openForReattempt) ||
      (allQuestionsClosedByHost && !question?.openForReattempt)
    if (
      !submissionsBlocked &&
      participantQuestionHasAnswer(question, responses[question.id])
    ) {
      await submitQuestionById(question.id)
    }
    if (tryApplyPendingActivatedQuestion()) {
      setSubmitted(false)
      return
    }
    goToQuestionIndex(displayQuestionIndex + 1)
    setSubmitted(false)
  }

  const handlePrevious = () => {
    if (!navigationEnabled || !canShowPreviousQuestion || displayQuestionIndex <= 0) return
    goToQuestionIndex(displayQuestionIndex - 1)
  }

  const handleSubmit = async () => {
    if (isSessionEnded || lastQuestionFinalized) return
    if (!isLastDisplayedQuestion) return
    const ok = await handleSubmitResponse()
    if (ok) {
      setSubmitModal({
        variant: 'success',
        title: 'Submission successful',
        message:
          'Your answers were submitted successfully. You can review questions, but answers can no longer be changed.',
          // Q&A feature disabled — was: "...or open Q&A..."
        confirmLabel: 'Continue',
      })
    } else {
      setSubmitModal({
        variant: 'error',
        title: 'Submission failed',
        message: 'We could not submit your answers. Check your connection and try again.',
        confirmLabel: 'Try again',
      })
    }
  }

  const handleNextOrSubmit = async () => {
    if (isSessionEnded || quizBlockedByAnticheat) return
    // Lockstep: Submit saves the answer only; schedule advances when the shared timer ends.
    if (syncedQuestionLockstep && !sessionTimerExpired) {
      if (question?.id) await submitQuestionById(question.id)
      return
    }
    if (!navigationEnabled) {
      await handleSubmitCurrentQuestion()
      return
    }
    if (isLastDisplayedQuestion) {
      await handleSubmit()
      return
    }
    await handleNext()
  }

  const handleTimerFinalize = async () => {
    if (!question?.id) return
    if (isLastDisplayedQuestion) {
      await handleSubmitResponse()
      tryApplyPendingActivatedQuestion()
      return
    }
    await handleNext()
  }

  useEffect(() => {
    if (isSessionEnded) return
    if (step !== 'active') return
    if (!hasQuestionCountdown) return
    // Quiz total expiry wins: lock all, no auto-advance / auto-submit.
    if (sessionTimerExpired) return
    if (questionTimer > 0) return

    const qid = question?.id

    // Lockstep: schedule effect saves + advances with the wall clock (no popup).
    // Last slot still finalizes at timer 0 even if the participant saved early.
    if (syncedQuestionLockstep) {
      if (isLastDisplayedQuestion) {
        const timeout = setTimeout(() => {
          handleTimerFinalize()
        }, 500)
        return () => clearTimeout(timeout)
      }
      return
    }

    if (questionLockedBySubmission) return

    if (!navigationEnabled) {
      const timeout = setTimeout(async () => {
        if (qid != null) {
          await submitQuestionById(qid)
        }
        setSubmitted(true)
        if (tryApplyPendingActivatedQuestion()) {
          setSubmitted(false)
        }
      }, 800)
      return () => clearTimeout(timeout)
    }

    const isLast = isLastDisplayedQuestion

    if (!isLast) {
      const nextIdx = displayQuestionIndex + 1
      const timeout = setTimeout(async () => {
        if (qid != null) {
          await submitQuestionById(qid)
        }
        if (tryApplyPendingActivatedQuestion()) return
        setLiveQuestionId(null)
        setQuestionIndex(nextIdx)
      }, 800)

      return () => clearTimeout(timeout)
    }

    if (!questionLockedBySubmission) {
      const timeout = setTimeout(() => {
        handleTimerFinalize()
      }, 500)
      return () => clearTimeout(timeout)
    }
  }, [
    isSessionEnded,
    navigationEnabled,
    syncedQuestionLockstep,
    questionTimer,
    step,
    displayQuestionIndex,
    activeQuestions.length,
    questionLockedBySubmission,
    hasQuestionCountdown,
    question?.id,
    isLastDisplayedQuestion,
    sessionTimerExpired,
    submitQuestionById,
    tryApplyPendingActivatedQuestion,
    advanceToNextUnsubmittedActiveQuestion,
    setLiveQuestionId,
    setQuestionIndex,
  ])

  const isAlreadyJoined =
    Boolean(participantToken) &&
    Boolean(joinedSessionCode) &&
    Boolean(effectiveSessionCode) &&
    joinedSessionCode === effectiveSessionCode

  const lookupErrorStatus = Number(sessionQuery.error?.status) || 0
  // Hard "Session not found" only when there is no cached session AND the API said 404
  // (or returned empty). Transient refetch errors must not replace the live quiz UI.
  const sessionLookupFailed =
    Boolean(effectiveSessionCode) &&
    !isAlreadyJoined &&
    !session &&
    sessionQuery.isFetched &&
    !sessionQuery.isLoading &&
    (sessionQuery.isError ? lookupErrorStatus === 404 : true)

  const sessionLookupTransient =
    Boolean(effectiveSessionCode) &&
    !isAlreadyJoined &&
    !session &&
    sessionQuery.isFetched &&
    !sessionQuery.isLoading &&
    sessionQuery.isError &&
    lookupErrorStatus !== 404

  const handleJoin = async (event, options = {}) => {
    event?.preventDefault?.()
    setJoinError('')
    unlockTimerAudio()

    const abortJoin = (message) => {
      setJoinError(message)
      setAutoJoinPending(false)
      setJoinBusy(false)
    }

    if (!effectiveSessionCode) {
      abortJoin('Please enter a session code')
      return
    }

    if (!session) {
      abortJoin('Session not found. Check the code and try again.')
      return
    }

    if (session.join_blocked && session.join_blocked_reason !== 'plan_limit') {
      abortJoin(session.join_blocked_message || 'Session has already started')
      return
    }

    const identity = options.identity || {
      name,
      email,
      mobile,
    }
    const formName = String(identity.name || '').trim()
    const formEmail = String(identity.email || '').trim()
    const formMobile = String(identity.mobile || '').trim()
    const skipOtpRequirement = Boolean(options.skipOtp)
    const customerMatchGate = getCustomerMatchGate(session, {
      email: formEmail || resolvedIdentity?.email,
    })

    try {
      let nickname = null
      let checkEmail = null
      let checkMobile = null
      let isAnonymous = false
      const needsContactOtp =
        !skipOtpRequirement &&
        sessionJoinOtpRequired &&
        contactJoinTypes.has(joinRequirement)

      if (customerMatchGate.required && !customerMatchGate.ready) {
        abortJoin(
          'This session requires customer verification. Enter your email or use a join link that includes your email.',
        )
        return
      }

      if (joinRequirement === 'anonymous') {
        isAnonymous = true
      } else if (joinRequirement === 'name') {
        if (!formName) {
          abortJoin('Please enter your name')
          return
        }
        nickname = formName
      } else if (joinRequirement === 'name_email') {
        if (!formName) {
          abortJoin('Please enter your name')
          return
        }
        if (!formEmail) {
          abortJoin('Please enter your email')
          return
        }
        nickname = formName
        checkEmail = formEmail
      } else if (joinRequirement === 'name_mobile') {
        if (!formName) {
          abortJoin('Please enter your name')
          return
        }
        if (!formMobile) {
          abortJoin('Please enter your mobile number')
          return
        }
        nickname = formName
        checkMobile = formMobile
      } else if (joinRequirement === 'name_email_mobile') {
        if (!formName) {
          abortJoin('Please enter your name')
          return
        }
        if (!formEmail) {
          abortJoin('Please enter your email')
          return
        }
        if (!formMobile) {
          abortJoin('Please enter your mobile number')
          return
        }
        nickname = formName
        checkEmail = formEmail
        checkMobile = formMobile
      } else {
        abortJoin('Unsupported join requirement for this session')
        return
      }

      let otpToken = null
      if (needsContactOtp) {
        const channel =
          joinRequirement === 'name_mobile'
            ? 'mobile'
            : joinRequirement === 'name_email'
              ? 'email'
              : mobileOtpEnabled
                ? otpChannel
                : 'email'
        if (!otpSent) {
          abortJoin('Send a verification code first')
          return
        }
        if (!/^\d{6}$/.test(String(otpCode || '').trim())) {
          abortJoin('Enter the 6-digit verification code')
          return
        }
        setJoinBusy(true)
        const verified = await verifySessionJoinOtpApi(effectiveSessionCode, {
          nickname,
          email: checkEmail,
          mobile: checkMobile,
          channel,
          code: otpCode.trim(),
        })
        otpToken = verified.otpToken
        if (!otpToken) {
          abortJoin('Verification failed. Please try again.')
          return
        }
      } else {
        setJoinBusy(true)
      }

      const matchEmail = checkEmail || formEmail || String(resolvedIdentity?.email || '').trim()
      if (customerMatchGate.required) {
        setJoinError('Verifying…')
        const matchResult = await verifyCustomerMatchApi({
          sessionCode: effectiveSessionCode,
          email: matchEmail,
        })
        if (matchResult.match !== true) {
          abortJoin(
            'You are not allowed to join this session.',
          )
          return
        }
        setJoinError('')
      }

      const joinPayload = {
        email: checkEmail || (customerMatchGate.required ? matchEmail : null),
        mobile: checkMobile,
        is_anonymous: isAnonymous,
        device_fingerprint: getOrCreateDeviceFingerprint(),
      }
      if (nickname) joinPayload.nickname = nickname
      if (otpToken) joinPayload.otp_token = otpToken
      const signedJoinToken =
        options.joinIdentityToken || joinIdentityTokenRef.current || ''
      if (signedJoinToken) joinPayload.join_identity_token = signedJoinToken

      const result = await joinSessionApi(effectiveSessionCode, joinPayload)
      if (result.isReturning && result.sessionState) {
        hydrateQuizProgress(result.sessionState)
        if (result.sessionState?.anticheat?.blocked) {
          setQuizBlockedByAnticheat(true)
          setTabSwitchWarningCount(
            Number(result.sessionState.anticheat.tab_switch_count) || 0,
          )
        }
      } else {
        resetQuizProgress()
        setQuizBlockedByAnticheat(false)
        setTabSwitchWarningCount(0)
      }
      setParticipant({
        token: result.token,
        refreshToken: result.refreshToken,
        participant: {
          id: result.participant.participant_id ?? result.participant.id ?? null,
          name: result.participant.nickname || 'Anonymous',
          email: result.participant.email,
          mobile: result.participant.mobile,
          anonymous: result.participant.is_anonymous,
        },
        sessionCode: effectiveSessionCode,
      })
      if (session.status === 'completed' || session.status === 'archived') {
        setStep('active')
      } else if (session.status === 'live' || session.status === 'paused') {
        setStep('active')
      } else {
        setStep('waiting')
      }
      setJoinError('')
      setAutoJoinPending(false)
      playJoinedSession()
    } catch (err) {
      setJoinError(err.message || 'Failed to join session')
      setAutoJoinPending(false)
    } finally {
      setJoinBusy(false)
    }
  }

  useEffect(() => {
    if (autoJoinAttemptedRef.current) return
    if (!participantHydrated) return
    if (canUseStoredJoin || participantToken) return
    if (step !== 'join') return
    if (!session || sessionQuery.isLoading) return
    if (tokenIdentityLoading) return
    if (tokenIdentityError) return
    if (!isSessionOpenForNewJoin(session.status)) return
    if (session.join_blocked && session.join_blocked_reason !== 'plan_limit') return
    if (!canAutoJoinWithIdentity(session, resolvedIdentity)) return
    const matchGate = getCustomerMatchGate(session, resolvedIdentity)
    if (matchGate.required && !matchGate.ready) return

    autoJoinAttemptedRef.current = true
    setAutoJoinPending(true)
    void handleJoin(null, {
      identity: resolvedIdentity,
      joinIdentityToken: joinIdentityTokenRef.current || undefined,
    })
    // Intentional: run once when session + query identity become eligible.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- auto-join bootstrap
  }, [
    participantHydrated,
    canUseStoredJoin,
    participantToken,
    step,
    session,
    sessionQuery.isLoading,
    tokenIdentityLoading,
    tokenIdentityError,
    resolvedIdentity,
  ])

  const handleSendJoinOtp = async () => {
    setJoinError('')
    if (!effectiveSessionCode || !session) {
      setJoinError('Session not found. Check the code and try again.')
      return
    }

    try {
      if (!name?.trim()) {
        setJoinError('Please enter your name')
        return
      }
      if (
        (joinRequirement === 'name_email' || joinRequirement === 'name_email_mobile') &&
        !email?.trim()
      ) {
        setJoinError('Please enter your email')
        return
      }
      if (
        (joinRequirement === 'name_mobile' || joinRequirement === 'name_email_mobile') &&
        !mobile?.trim()
      ) {
        setJoinError('Please enter your mobile number')
        return
      }

      const channel =
        joinRequirement === 'name_mobile'
          ? 'mobile'
          : joinRequirement === 'name_email'
            ? 'email'
            : mobileOtpEnabled
              ? otpChannel
              : 'email'

      setOtpBusy(true)
      await sendSessionJoinOtpApi(effectiveSessionCode, {
        nickname: name.trim(),
        email: email?.trim() || undefined,
        mobile: mobile?.trim() || undefined,
        channel,
      })
      setOtpSent(true)
      setOtpCode('')
    } catch (err) {
      setJoinError(err.message || 'Failed to send verification code')
    } finally {
      setOtpBusy(false)
    }
  }

  // Q&A feature disabled — re-enable when bringing Q&A back
  // const allowAnonymousQa = session?.allow_anonymous_qa || false
  //
  // const handleAskQuestion = async () => {
  //   if (!dbSessionId || !askText.trim() || !participantToken) return
  //
  //   try {
  //     const newQ = await askQaQuestionApi(participantToken, dbSessionId, {
  //       question_text: askText.trim(),
  //       is_anonymous: allowAnonymousQa ? askAnonymous : false,
  //     })
  //     if (newQ) {
  //       setOwnQuestions((prev) => [
  //         { id: newQ.qa_question_id, text: newQ.question_text, status: newQ.moderation_status },
  //         ...prev,
  //       ])
  //     }
  //     setAskText('')
  //     setAskAnonymous(false)
  //   } catch (err) {
  //     console.error('Failed to ask question:', err)
  //   }
  // }

  // const handleUpvote = async (qaId) => {
  //   if (!participantToken) return
  //   try {
  //     await upvoteQaApi(participantToken, qaId)
  //     setUpvotes((prev) => ({ ...prev, [qaId]: (prev[qaId] || 0) + 1 }))
  //   } catch (err) {
  //     console.error('Failed to upvote:', err)
  //   }
  // }

  const updateResponse = useCallback(
    (questionId, patch) => {
      if (!canEditResponses) return
      setResponses((prev) => ({
        ...prev,
        [questionId]: { ...prev[questionId], ...patch },
      }))
    },
    [canEditResponses, setResponses],
  )

  const handleSelectOption = useCallback(
    (questionId, optionText) => {
      if (!canEditResponses) return
      const q = activeQuestions.find((item) => item.id === questionId)
      if (!q) return
      playPickAnswer()
      if (q.allowMultipleSelect) {
        setResponses((prev) => {
          const current = prev[questionId] || {}
          const list = Array.isArray(current.selectedOptions) ? [...current.selectedOptions] : []
          const idx = list.indexOf(optionText)
          if (idx >= 0) list.splice(idx, 1)
          else list.push(optionText)
          return {
            ...prev,
            [questionId]: {
              ...current,
              selectedOptions: list,
              selectedOption: list[0] || '',
            },
          }
        })
        return
      }
      updateResponse(questionId, { selectedOption: optionText, selectedOptions: [optionText] })
    },
    [canEditResponses, activeQuestions, setResponses, updateResponse],
  )

  const handleToggleEmojiOption = useCallback(
    (questionId, emoji) => {
      if (!canEditResponses) return
      const q = activeQuestions.find((item) => item.id === questionId)
      if (!q || q.type !== 'Emoji Reaction') return
      playPickAnswer()
      setResponses((prev) => {
        const current = prev[questionId] || {}
        const selected = String(current.selectedOption || '').trim()
        const nextSelected = selected === emoji ? '' : emoji
        return {
          ...prev,
          [questionId]: {
            ...current,
            selectedOption: nextSelected,
            selectedOptions: nextSelected ? [nextSelected] : [],
          },
        }
      })
    },
    [canEditResponses, activeQuestions, setResponses],
  )

  const handleAddWordCloudTag = useCallback(
    (questionId) => {
      if (!canEditResponses) return
      if (
        String(questionId) === String(question?.id) &&
        wordCloudInputsLocked
      ) {
        return
      }
      const t = tagsInput.trim()
      if (!t) return
      playPickAnswer()
      setResponses((prev) => ({
        ...prev,
        [questionId]: {
          ...prev[questionId],
          tags: [...(prev[questionId]?.tags || []), t].slice(0, 10),
        },
      }))
      setTagsInput('')
    },
    [canEditResponses, question?.id, wordCloudInputsLocked, tagsInput, setResponses],
  )

  const handleLeaveInactiveSession = useCallback(() => {
    useParticipantStore.getState().clearParticipant()
    setStep('join')
  }, [])

  const participantTheme = normalizeParticipantTheme(session?.participant_theme)
  const participantThemeCustom = normalizeCustomThemeColors(
    session?.participant_theme_custom,
  )
  const participantThemeStyle = buildParticipantThemeStyle(
    participantTheme,
    participantThemeCustom,
  )

  if (!participantHydrated) {
    return (
      <PageCenteredShell
        compact={embedMode}
        theme={participantTheme}
        customTheme={participantThemeCustom}
      >
        <p className="text-slate-600">Restoring session...</p>
      </PageCenteredShell>
    )
  }

  if (ipBlocked) {
    return (
      <PageCenteredShell
        compact={embedMode}
        theme={participantTheme}
        customTheme={participantThemeCustom}
      >
        <h1 className="text-2xl font-bold text-navy-900">Access blocked</h1>
        <p className="mt-2 text-slate-600">
          This IP address has been blocked by an administrator. You cannot join or stay in this
          session from this network.
        </p>
      </PageCenteredShell>
    )
  }

  const showJoinForm = !canUseStoredJoin && step === 'join'
  const showSessionNotLive =
    showJoinForm &&
    Boolean(session) &&
    !isSessionOpenForNewJoin(session.status)

  if (showJoinForm && (autoJoinPending || tokenIdentityLoading) && !joinError && !tokenIdentityError) {
    return (
      <PageCenteredShell
        compact={embedMode}
        theme={participantTheme}
        customTheme={participantThemeCustom}
      >
        <p className="text-sm font-semibold text-navy-900">
          {tokenIdentityLoading ? 'Checking signed join link…' : 'Joining session…'}
        </p>
        <p className="mt-2 text-sm text-slate-600">
          Using your name and contact details from the link.
        </p>
      </PageCenteredShell>
    )
  }

  const handleUseDifferentSessionCode = () => {
    setSessionCodeInput('')
    setJoinError('')
    queryClient.removeQueries({ queryKey: ['participant-session', effectiveSessionCode] })
  }

  if (showSessionNotLive) {
    return (
      <SessionNotLiveView
        session={session}
        hasSessionCodeInUrl={hasBoundSessionCode}
        isRefreshing={sessionQuery.isFetching}
        onUseDifferentCode={hasBoundSessionCode ? undefined : handleUseDifferentSessionCode}
      />
    )
  }

  if (showJoinForm) {
    const joinBlocked = Boolean(session?.join_blocked)
    const joinBlockedMessage =
      session?.join_blocked_message || 'Session has already started'

    return (
      <JoinFormView
        hasSessionCodeInUrl={hasBoundSessionCode}
        sessionCodeInput={sessionCodeInput}
        onSessionCodeChange={setSessionCodeInput}
        sessionLookupFailed={sessionLookupFailed}
        sessionLookupTransient={sessionLookupTransient}
        effectiveSessionCode={effectiveSessionCode}
        sessionQueryLoading={sessionQuery.isLoading}
        showJoinDetails={Boolean(session)}
        session={session}
        joinRequirement={joinRequirement}
        name={name}
        onNameChange={setName}
        email={email}
        onEmailChange={setEmail}
        mobile={mobile}
        onMobileChange={setMobile}
        otpEnabled={needsContactOtp}
        otpChannel={otpChannel}
        mobileOtpEnabled={mobileOtpEnabled}
        onOtpChannelChange={setOtpChannel}
        otpCode={otpCode}
        onOtpCodeChange={setOtpCode}
        otpSent={otpSent}
        otpBusy={otpBusy}
        joinBusy={joinBusy}
        onSendOtp={handleSendJoinOtp}
        joinError={joinError || tokenIdentityError}
        joinBlocked={joinBlocked}
        joinBlockedMessage={joinBlockedMessage}
        joinBlockedReason={session?.join_blocked_reason || ''}
        onSubmit={handleJoin}
      />
    )
  }

  if (effectiveSessionCode && sessionQuery.isLoading) {
    return (
      <PageCenteredShell
        compact={embedMode}
        theme={participantTheme}
        customTheme={participantThemeCustom}
      >
        <p className="text-slate-600">Loading session...</p>
      </PageCenteredShell>
    )
  }

  if (effectiveSessionCode && sessionLookupFailed) {
    return (
      <PageCenteredShell
        compact={embedMode}
        theme={participantTheme}
        customTheme={participantThemeCustom}
      >
        <h1 className="text-2xl font-bold text-navy-900">Session not found</h1>
        <p className="mt-2 text-slate-600">The join link is invalid or this session was removed.</p>
      </PageCenteredShell>
    )
  }

  if (effectiveSessionCode && sessionLookupTransient) {
    return (
      <PageCenteredShell
        compact={embedMode}
        theme={participantTheme}
        customTheme={participantThemeCustom}
      >
        <h1 className="text-2xl font-bold text-navy-900">Could not load session</h1>
        <p className="mt-2 text-slate-600">
          A temporary network error occurred. Retrying automatically…
        </p>
      </PageCenteredShell>
    )
  }

  if (!session) {
    return (
      <PageCenteredShell
        compact={embedMode}
        theme={participantTheme}
        customTheme={participantThemeCustom}
      >
        <p className="text-slate-600">Loading session...</p>
      </PageCenteredShell>
    )
  }

  const inactivityModal = (
    <ParticipantSessionInactivityModal
      enabled={Boolean(participantToken)}
      session={session}
      participantToken={participantToken}
      sessionQueryKey={['participant-session', effectiveSessionCode]}
      onLeave={handleLeaveInactiveSession}
    />
  )

  if (step === 'waiting') {
    return (
      <>
        <WaitingView session={session} transitioningLive={transitioningLive} />
        {inactivityModal}
      </>
    )
  }

  const showParticipantPodium =
    showOverallLeaderboardTab &&
    (presentEndingSlideType === 'podium' || step === 'podium')

  const participantInstructionNotes = presentModeSettings.customInstructions || []
  const showParticipantInstructions =
    step === 'active' &&
    Boolean(presentModeSettings.showCustomInstructions) &&
    participantInstructionNotes.length > 0

  return (
    <main
      className={`participant-session-bg ${
        showParticipantPodium ? 'participant-session-bg--plain' : ''
      } ${
        zoomBrandTheme ? 'zoom-hv-session' : ''
      } ${
        showParticipantPodium
          ? embedMode
            ? 'flex h-dvh min-h-dvh flex-col overflow-hidden p-2 sm:p-3'
            : 'flex h-dvh min-h-dvh flex-col overflow-hidden p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-4'
          : embedMode
            ? 'h-dvh min-h-dvh overflow-x-hidden overflow-y-auto overscroll-y-contain p-3 pb-8 sm:p-4'
            : 'h-dvh min-h-dvh overflow-x-hidden overflow-y-auto overscroll-y-contain p-4 pb-[max(2rem,env(safe-area-inset-bottom))] md:h-auto md:min-h-screen md:overflow-visible md:pb-6 md:p-6'
      }`}
      data-participant-theme={participantTheme}
      data-zoom-brand={zoomBrandTheme ? 'highvoltage' : undefined}
      style={participantThemeStyle}
    >
      {showParticipantInstructions ? (
        <ParticipantInstructionsRail instructions={participantInstructionNotes} />
      ) : null}
      <div
        className={`mx-auto flex w-full flex-col ${
          showParticipantPodium
            ? 'h-full max-w-none min-h-0 flex-1'
            : 'max-w-6xl space-y-4 pb-4'
        }`}
      >
        {!showParticipantPodium ? (
          <SessionHeader
            session={session}
            joinedUser={joinedUser}
            hasQuizCountdown={hasQuizCountdown && step === 'active' && !isSessionEnded}
            quizTimer={quizTimer}
            quizTimeLimit={sessionQuizTotalTimeSeconds}
          />
        ) : null}

        {!showParticipantPodium && isSessionEnded && endingScreenOnlyMode ? (
          <SessionEndedBanner />
        ) : null}

        {showOverallLeaderboardTab ? (
          <>
            {showParticipantPodium ? (
              <ParticipantPodiumPanel
                leaderboard={leaderboard}
                compact={Boolean(embedMode)}
              />
            ) : (
              <OverallLeaderboardPanel
                leaderboard={leaderboard}
                sessionStatus={session?.status}
                isLoading={leaderboardQuery.isLoading}
                title={rankingsTitle}
                subtitle={rankingsSubtitle}
                viewerEntry={leaderboardMe}
                highlightParticipantId={
                  joinedUser?.id ?? leaderboardMe?.participant_id ?? null
                }
                topN={normalizeLeaderboardTopN(session?.leaderboard_top_n)}
                brandTheme={zoomBrandTheme}
                compact={Boolean(embedMode)}
              />
            )}
            <CertificateDownloadButton
              enabled={showCertificateScreen}
              participantToken={participantToken}
              sessionId={dbSessionId}
              className="mt-2"
            />
          </>
        ) : showSurveyEndingScreen ? (
          <SurveySessionEndingPanel
            sessionTitle={session?.show_session_title !== false ? session.title : ''}
            summary={showSurveyResults ? surveySummaryQuery.data : null}
            isLoading={showSurveyResults ? surveySummaryQuery.isLoading : false}
            thanksOnly={showSurveyThanks}
            error={
              showSurveyResults && surveySummaryQuery.isError
                ? surveySummaryQuery.error?.message || 'Unable to load survey results.'
                : ''
            }
            certificateDownloadEnabled={showCertificateScreen}
            participantToken={participantToken}
            sessionId={dbSessionId}
          />
        ) : showCertificateScreen ? (
          <CertificateReadyPanel
            sessionTitle={session?.show_session_title !== false ? session?.title : ''}
            participantToken={participantToken}
            sessionId={dbSessionId}
          />
        ) : (
          <>
            {step === 'active' && isSessionEnded ? (
              <SessionEndedPanel
                thanksImageUrl={session?.thanks_screen_image_url || ''}
                certificateDownloadEnabled={showCertificateScreen}
                participantToken={participantToken}
                sessionId={dbSessionId}
              />
            ) : null}

            {step === 'active' && quizBlockedByAnticheat && !isSessionEnded ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-8 text-center shadow-sm">
                <p className="text-lg font-bold text-red-900">Removed from quiz</p>
                <p className="mt-2 text-sm text-red-800/90">
                  You left the quiz tab too many times
                  {tabSwitchBlockAfter
                    ? ` (${tabSwitchWarningCount || tabSwitchBlockAfter} of ${tabSwitchBlockAfter})`
                    : ''}
                  . You can no longer answer questions in this session.
                </p>
              </div>
            ) : null}

            {step === 'active' &&
              !question &&
              !isSessionEnded &&
              !quizBlockedByAnticheat &&
              !(
                sessionQuizTotalTimeEnabled &&
                (lastQuestionFinalized || sessionTimerExpired)
              ) && (
                <WaitingForQuestion
                  quizTotalWaiting={Boolean(sessionQuizTotalTimeEnabled)}
                  waitingImageUrl={session?.waiting_screen_image_url || ''}
                  waitingMediaType={
                    session?.waiting_screen_image_url
                      ? session?.waiting_screen_media_type || 'image'
                      : null
                  }
                />
              )}


            {step === 'active' &&
              !isSessionEnded &&
              !quizBlockedByAnticheat &&
              sessionQuizTotalTimeEnabled &&
              (lastQuestionFinalized || sessionTimerExpired) && (
                <QuizCompletedThanksPanel
                  sessionTitle={
                    session?.show_session_title !== false ? session?.title : ''
                  }
                  thanksImageUrl={session?.thanks_screen_image_url || ''}
                  onPrevious={handlePrevious}
                  canGoPrevious={canShowPreviousQuestion && displayQuestionIndex > 0}
                  certificateDownloadEnabled={Boolean(
                    session?.certificate_enabled && session?.certificate_download_enabled,
                  )}
                  participantToken={participantToken}
                  sessionId={dbSessionId}
                />
              )}

            {step === 'active' &&
              question &&
              !isSessionEnded &&
              !quizBlockedByAnticheat &&
              !(
                sessionQuizTotalTimeEnabled &&
                (lastQuestionFinalized || sessionTimerExpired)
              ) && (
              <ActiveQuestionPanel
            question={question}
            activeQuestions={activeQuestions}
            displayQuestionIndex={displayQuestionIndex}
            questionSerialNumber={questionSerialNumber}
            questionSerialTotal={questionSerialTotal}
            answeredCount={attemptStats.answered}
            leftBlankCount={attemptStats.leftBlank}
            hasCountdown={hasCountdown}
            hasQuestionCountdown={hasQuestionCountdown}
            canGoToNextQuestion={canGoToNextQuestion}
            inputsLocked={inputsLocked}
            wordCloudInputsLocked={wordCloudInputsLocked}
            submissionsClosed={submissionsClosed}
            allQuestionsClosedByHost={allQuestionsClosedByHost}
            hasAnyQuestionSaved={hasAnyQuestionSaved}
            timeLimit={displayTimeLimit}
            timer={timer}
            questionTimer={questionTimer}
            questionTimeLimit={timeLimit}
            submittedAtSeconds={submittedAtSeconds}
            questionSubmittedAtSeconds={questionSubmittedAtSeconds}
            sessionQuizTotalTimeEnabled={sessionQuizTotalTimeEnabled}
            lastQuestionFinalized={lastQuestionFinalized}
            currentResponse={currentResponse}
            answerRevealMeta={answerRevealMeta}
            hasSubmittedQuestion={hasSubmittedQuestion}
            canSeeAnswerReveal={canSeeAnswerReveal}
            participantAnswerIsCorrect={participantAnswerIsCorrect}
            sessionEnded={isSessionEnded}
            tagsInput={tagsInput}
            submitted={submitted}
            navigationEnabled={navigationEnabled}
            syncedQuestionLockstep={syncedQuestionLockstep}
            canShowPreviousQuestion={canShowPreviousQuestion}
            lastActivatedLiveQuestion={lastActivatedLiveQuestion}
            highlightNextButton={highlightNextButton}
            showNewQuestionAlert={showNewQuestionAlert}
            isLastDisplayedQuestion={isLastDisplayedQuestion}
            isSubmitting={isSubmitting}
            hasFinalizePayload={navigationEnabled ? hasFinalizePayload : canSubmitCurrentQuestion}
            showCurrentQuestionLeaderboard={showCurrentQuestionLeaderboard}
            currentQuestionLeaderboard={currentQuestionLeaderboard}
            showCurrentSurveyResults={showCurrentSurveyResults}
            surveyResults={surveyResultsQuery.data}
            surveyResultsLoading={surveyResultsQuery.isLoading}
            brandTheme={zoomBrandTheme}
            compactLayout={Boolean(embed || zoomBrandTheme)}
            onTagsInputChange={setTagsInput}
            onAddTag={handleAddWordCloudTag}
            onSelectOption={handleSelectOption}
            onToggleEmojiOption={handleToggleEmojiOption}
            onSelectRating={(questionId, rating) => {
              playPickAnswer()
              updateResponse(questionId, { rating })
            }}
            onTextChange={(questionId, text) => updateResponse(questionId, { textResponse: text })}
            onRankingChange={(questionId, rankingOrder) => {
              playPickAnswer()
              updateResponse(questionId, { rankingOrder })
            }}
            onMatchingChange={(questionId, matchingPairs) => {
              playPickAnswer()
              updateResponse(questionId, { matchingPairs })
            }}
            onPrevious={handlePrevious}
            onNextOrSubmit={handleNextOrSubmit}
            // onGoToQa={() => setStep('qa')} // Q&A feature disabled
          />
            )}

            {/* Q&A feature disabled — re-enable when bringing Q&A back
            {step === 'qa' && (
              <QaPanel
                askText={askText}
                onAskTextChange={setAskText}
                allowAnonymousQa={allowAnonymousQa}
                askAnonymous={askAnonymous}
                onAskAnonymousChange={setAskAnonymous}
                onAskQuestion={handleAskQuestion}
                ownQuestions={ownQuestions}
                approvedQa={approvedQa}
                upvotes={upvotes}
                onUpvote={handleUpvote}
              />
            )}
            */}
          </>
        )}
      </div>

      <ParticipantAlertModal
        open={Boolean(submitModal)}
        variant={submitModal?.variant ?? 'success'}
        title={submitModal?.title ?? ''}
        message={submitModal?.message ?? ''}
        confirmLabel={submitModal?.confirmLabel ?? 'Continue'}
        onClose={() => setSubmitModal(null)}
      />

      <ParticipantAlertModal
        open={Boolean(reattemptModal)}
        variant={reattemptModal?.variant ?? 'info'}
        title={reattemptModal?.title ?? 'Question reopened'}
        message={reattemptModal?.message ?? ''}
        confirmLabel={reattemptModal?.confirmLabel ?? 'Go to question'}
        onClose={() => setReattemptModal(null)}
      />

      <ParticipantAlertModal
        open={Boolean(closedByHostModal)}
        variant={closedByHostModal?.variant ?? 'info'}
        title={closedByHostModal?.title ?? 'Question closed'}
        message={closedByHostModal?.message ?? ''}
        confirmLabel={closedByHostModal?.confirmLabel ?? 'OK'}
        onClose={() => setClosedByHostModal(null)}
      />

      <ParticipantAlertModal
        open={Boolean(allQuestionsClosedModal)}
        variant={allQuestionsClosedModal?.variant ?? 'info'}
        title={allQuestionsClosedModal?.title ?? 'All questions closed'}
        message={allQuestionsClosedModal?.message ?? ''}
        confirmLabel={allQuestionsClosedModal?.confirmLabel ?? 'OK'}
        onClose={() => setAllQuestionsClosedModal(null)}
      />

      <ParticipantAlertModal
        open={sessionEndedModal}
        variant="info"
        title="Session ended"
        message="The host has ended this session. Thank you for participating!"
        confirmLabel="OK"
        onClose={() => setSessionEndedModal(false)}
      />

      <ParticipantAlertModal
        open={tabAwayWarning && !quizBlockedByAnticheat}
        variant="error"
        title="Return to the quiz"
        message={
          tabSwitchBlockAfter
            ? `You left the quiz tab (warning ${tabSwitchWarningCount || 1} of ${tabSwitchBlockAfter}). Stay on this page or you will be blocked from the quiz.`
            : 'You left the quiz tab. Please stay on this page while answering scored questions.'
        }
        confirmLabel="I'm back"
        onClose={() => setTabAwayWarning(false)}
      />

      <ParticipantAlertModal
        open={replacedByNewDevice}
        variant="info"
        title="Joined from another device"
        message="This session allows one active device. Your previous connection was closed because you joined again elsewhere."
        confirmLabel="OK"
        onClose={() => setReplacedByNewDevice(false)}
      />

      {inactivityModal}

    </main>
  )
}

export default ParticipantSessionPage
