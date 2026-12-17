import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BarChart3, Layers, Maximize2, Minimize2, Play, Trophy } from 'lucide-react'
// import { Users } from 'lucide-react' // Participant count live toggle (kept for future)
import { HostAlertModal } from '../../components/live/HostAlertModal'
import { HostSessionInactivityModal } from '../../components/session/HostSessionInactivityModal'
import { HostQuestionActionButton } from '../../components/live/HostQuestionActionButton'
import { HostQuestionControls } from '../../components/live/HostQuestionControls'
import { LeaderboardLimitSelect } from '../../components/leaderboard/LeaderboardLimitSelect'
import { SessionLeaderboardModal } from '../../components/leaderboard/SessionLeaderboardModal'
import { useAuthStore } from '../../store/authStore'
import { useHostQuestionMutations } from '../../hooks/useHostQuestionMutations'
import { useLiveSession } from '../../hooks/useLiveSession'
import {
  activateAdvancedAssignmentSlotApi,
  deactivateAdvancedAssignmentSlotApi,
  getSessionLeaderboardApi,
  getSessionSurveySummaryApi,
  // listQaQuestionsApi, // Q&A feature disabled
  listSessionQuestionAssignmentsApi,
  setPresentSlideApi,
  setQuestionLiveStateApi,
  updateSessionApi,
} from '../../services/liveApi'
import {
  getPresentViewSlideApi,
  getPresentViewSurveySummaryApi,
  listPresentViewQuestionAssignmentsApi,
  // listPresentViewQaApi, // Q&A feature disabled
} from '../../services/presentViewApi'
import {
  canHostActivateAllQuestions,
  canHostCloseAllQuestions,
  sessionRequiresActivateAllQuestions,
  sessionUsesAdvancedSlotActivation,
} from '../../utils/hostQuestionControls'
import { broadcastPreviewFollow } from '../../utils/previewFollow'
import {
  getDistributedPresentMode,
  sessionSupportsOverallLeaderboard,
  sessionSupportsSurveyEndingScreen,
  sessionUsesQuestionSets,
} from '../../utils/livePresentation'
import { normalizeLeaderboardTopN, SESSION_LEADERBOARD_TOP_N } from '../../utils/leaderboard'
import { isAdvancedBuilderSession, isSessionQuizTotalTimeEnabled } from '../../utils/sessionFlags'
import { getQuizTotalRemainingSeconds } from '../../utils/questionTimer'
import { getPresentModeSettings } from '../../utils/presentModeSettings'
import { resolveSessionLogoUrl } from '../../utils/sessionLogo'
import {
  HOST_EXTRA_SOUNDS_ENABLED,
  playLeaderboardShown,
  playPodiumCelebration,
  playSlideChanged,
} from '../../utils/timerSounds'
import { getLastActivatedLiveQuestion } from '../participant-session/utils/questionUtils'
import { useUserLocale } from '../../hooks/useUserLocale'
import { formatScheduledSessionForDisplay } from '../../utils/sessionSchedule'
import { LeaderboardSlide } from './LeaderboardSlide'
import { Top3PodiumSlide } from './Top3PodiumSlide'
import { PresentSurveyEndingSlide } from './PresentSurveyEndingSlide'
import { ParticipantsSlide } from './ParticipantsSlide'
import { PresentNavButton, PresentShell, PresentSlideHeader } from './PresentShell'
import { PresentJoinBar } from './PresentJoinInfo'
import { PresentParticipantsModal } from './PresentParticipantsModal'
// import { PresentQaModal } from './PresentQaModal' // Q&A feature disabled
import { DistributedQuizSlide } from './DistributedQuizSlide'
import { QuestionSlide } from './QuestionSlide'

function PresentModePage({
  readOnly = false,
  viewerToken = '',
  sessionIdOverride = '',
  /** Chrome-less mode for iframes inside PowerPoint / Teams / Slides: no footer, no join bar. */
  embed = false,
} = {}) {
  const [searchParams] = useSearchParams()
  const sessionId = sessionIdOverride || searchParams.get('session') || ''
  const hostAccessToken = useAuthStore((state) => state.accessToken)
  const accessToken = readOnly ? viewerToken : hostAccessToken
  const { locale } = useUserLocale()
  const queryClient = useQueryClient()
  const slideTotalRef = useRef(1)
  const didBootstrapSlideRef = useRef(false)
  const prevLeaderboardEnabledRef = useRef(undefined)
  const prevEndingSlideRef = useRef(false)
  const [slideIndex, setSlideIndex] = useState(0)
  const [inspectQuestionId, setInspectQuestionId] = useState(null)

  const applySyncedSlide = useCallback((data) => {
    const idx = Number(data?.slide_index)
    if (!Number.isFinite(idx)) return
    const total = slideTotalRef.current
    setSlideIndex(Math.min(Math.max(0, idx), Math.max(0, total - 1)))
  }, [])

  const { session, mappedQuestions, responses, participants, liveParticipantsCount, liveParticipantIds, leaderboard, isLoading, isError } =
    useLiveSession(accessToken, sessionId, {
      mode: readOnly ? 'viewer' : 'host',
      sessionSounds: HOST_EXTRA_SOUNDS_ENABLED,
      onPresentSlideChanged: readOnly ? applySyncedSlide : undefined,
    })

  const isViewWaiting = readOnly && session?.status === 'draft'

  const [isFullscreen, setIsFullscreen] = useState(false)
  const [hostAlert, setHostAlert] = useState(null)
  const [participantsModalOpen, setParticipantsModalOpen] = useState(false)
  const [hostLeaderboardOpen, setHostLeaderboardOpen] = useState(false)
  const [hostLeaderboardLimit, setHostLeaderboardLimit] = useState(SESSION_LEADERBOARD_TOP_N)
  // Q&A feature disabled — re-enable when bringing Q&A back
  // const [qaModalOpen, setQaModalOpen] = useState(false)

  const openParticipantsModal = useCallback(() => setParticipantsModalOpen(true), [])
  const openHostLeaderboardModal = useCallback(() => setHostLeaderboardOpen(true), [])
  // const openQaModal = useCallback(() => setQaModalOpen(true), [])

  useEffect(() => {
    if (session?.leaderboard_top_n == null) return
    setHostLeaderboardLimit(normalizeLeaderboardTopN(session.leaderboard_top_n))
  }, [session?.leaderboard_top_n])

  const persistLeaderboardTopN = useCallback(
    async (nextLimit) => {
      const normalized = normalizeLeaderboardTopN(nextLimit)
      setHostLeaderboardLimit(normalized)
      if (readOnly || !hostAccessToken || !sessionId) return
      try {
        const updated = await updateSessionApi(hostAccessToken, sessionId, {
          leaderboard_top_n: normalized,
        })
        if (updated) {
          const patch = {
            leaderboard_top_n: normalizeLeaderboardTopN(
              updated.leaderboard_top_n ?? normalized,
            ),
          }
          queryClient.setQueryData(['live-session', sessionId, 'host'], (old) =>
            old ? { ...old, ...updated, ...patch } : updated,
          )
          queryClient.setQueryData(['live-session', sessionId], (old) =>
            old ? { ...old, ...updated, ...patch } : old,
          )
        }
      } catch {
        // Keep local selection; next session refetch will correct if save failed.
      }
    },
    [readOnly, hostAccessToken, sessionId, queryClient],
  )

  // const qaQuery = useQuery({
  //   queryKey: ['live-qa', sessionId, readOnly ? 'viewer' : 'host'],
  //   queryFn: () =>
  //     readOnly
  //       ? listPresentViewQaApi(accessToken, sessionId)
  //       : listQaQuestionsApi(accessToken, sessionId),
  //   enabled: Boolean(accessToken && sessionId),
  //   refetchInterval: session?.status === 'live' ? 5000 : false,
  // })

  // const qaQuestions = qaQuery.data || []
  // const qaCount = qaQuestions.length

  const canEditLive = !readOnly && session?.status === 'live'
  const showSessionControls = !readOnly && (session?.status === 'live' || session?.status === 'paused')
  const canToggleOverallLeaderboard = sessionSupportsOverallLeaderboard(mappedQuestions)
  const canToggleSurveyResults = sessionSupportsSurveyEndingScreen(mappedQuestions)
  const singleActiveQuestionMode = session?.participant_navigation_enabled === false
  const sessionQuizTotalTimeEnabled = isSessionQuizTotalTimeEnabled(session)
  const sessionQuizTotalTimeSeconds = sessionQuizTotalTimeEnabled
    ? Math.max(0, Number(session?.quiz_total_time_minutes) || 0) * 60
    : 0
  const [quizCountdownTick, setQuizCountdownTick] = useState(0)
  useEffect(() => {
    if (!sessionQuizTotalTimeEnabled) return undefined
    const id = setInterval(() => setQuizCountdownTick((t) => t + 1), 1000)
    return () => clearInterval(id)
  }, [sessionQuizTotalTimeEnabled, session?.started_at, session?.quiz_total_time_minutes])
  const presentQuizTimer = useMemo(() => {
    if (!sessionQuizTotalTimeEnabled) return 0
    void quizCountdownTick
    return getQuizTotalRemainingSeconds(session)
  }, [
    sessionQuizTotalTimeEnabled,
    session,
    session?.started_at,
    session?.quiz_total_time_minutes,
    quizCountdownTick,
  ])
  const headerQuizTimerProps =
    sessionQuizTotalTimeEnabled && session?.started_at
      ? {
          hasQuizCountdown: true,
          quizTimer: presentQuizTimer,
          quizTimeLimit: sessionQuizTotalTimeSeconds,
        }
      : {}
  const advancedBuilderEnabled = isAdvancedBuilderSession(session)
  const advancedSlotActivation = sessionUsesAdvancedSlotActivation(session)
  const distributedPresentMode = getDistributedPresentMode(session, mappedQuestions)
  const distributedPresentEnabled = distributedPresentMode != null

  const assignmentsQuery = useQuery({
    queryKey: ['present-question-assignments', sessionId, readOnly ? 'viewer' : 'host'],
    queryFn: () =>
      readOnly
        ? listPresentViewQuestionAssignmentsApi(accessToken, sessionId)
        : listSessionQuestionAssignmentsApi(hostAccessToken, sessionId),
    enabled: Boolean(
      accessToken &&
        sessionId &&
        advancedBuilderEnabled &&
        !isViewWaiting &&
        (readOnly ? viewerToken : hostAccessToken),
    ),
    refetchInterval: session?.status === 'live' ? 8000 : false,
  })
  const assignmentRows = assignmentsQuery.data?.assignments || []

  const disableSingleActivation = useMemo(
    () => sessionRequiresActivateAllQuestions(session, mappedQuestions, sessionUsesQuestionSets),
    [session, mappedQuestions],
  )

  const showActivateAllQuestionsButton = useMemo(
    () =>
      !advancedSlotActivation &&
      canHostActivateAllQuestions(mappedQuestions, {
        canEditLive,
        singleActiveQuestionMode,
        sessionQuizTotalTimeEnabled,
      }),
    [
      advancedSlotActivation,
      mappedQuestions,
      canEditLive,
      singleActiveQuestionMode,
      sessionQuizTotalTimeEnabled,
    ],
  )

  const activateAssignmentSlotMutation = useMutation({
    mutationFn: (slot) =>
      activateAdvancedAssignmentSlotApi(hostAccessToken, sessionId, slot),
    onSuccess: (result) => {
      const patch = {
        advanced_active_slot:
          result?.advanced_active_slot ?? result?.slot ?? undefined,
        leaderboard_enabled: false,
        current_rankings_enabled: false,
      }
      queryClient.setQueryData(['live-session', sessionId], (old) =>
        old ? { ...old, ...patch } : old,
      )
      queryClient.setQueryData(['live-session', sessionId, 'host'], (old) =>
        old ? { ...old, ...patch } : old,
      )
      queryClient.invalidateQueries({ queryKey: ['live-questions', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['live-session', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['live-session', sessionId, 'host'] })
      queryClient.invalidateQueries({ queryKey: ['live-dept-sessions'] })
    },
    onError: (error) => {
      setHostAlert({
        variant: 'error',
        title: 'Could not activate question',
        message: error?.message || 'Unable to activate this question slot. Please try again.',
        confirmLabel: 'Close',
      })
    },
  })

  const deactivateAssignmentSlotMutation = useMutation({
    mutationFn: async () => {
      await deactivateAdvancedAssignmentSlotApi(hostAccessToken, sessionId)
      const current =
        queryClient.getQueryData(['live-session', sessionId]) ||
        queryClient.getQueryData(['live-session', sessionId, 'host']) ||
        session
      if (current?.leaderboard_enabled || current?.current_rankings_enabled) {
        await updateSessionApi(hostAccessToken, sessionId, {
          leaderboard_enabled: false,
          current_rankings_enabled: false,
        })
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['live-questions', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['live-session', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['live-session', sessionId, 'host'] })
      queryClient.invalidateQueries({ queryKey: ['live-dept-sessions'] })
    },
    onError: (error) => {
      setHostAlert({
        variant: 'error',
        title: 'Could not inactivate question',
        message: error?.message || 'Unable to inactivate this question. Please try again.',
        confirmLabel: 'Close',
      })
    },
  })

  const slotControlPending =
    activateAssignmentSlotMutation.isPending || deactivateAssignmentSlotMutation.isPending

  const showCloseAllQuestionsButton = useMemo(
    () =>
      canHostCloseAllQuestions(mappedQuestions, {
        canEditLive,
        singleActiveQuestionMode,
      }),
    [mappedQuestions, canEditLive, singleActiveQuestionMode],
  )

  const canViewHostOverallRankings = !readOnly && canToggleOverallLeaderboard
  const hostLeaderboardQuery = useQuery({
    queryKey: ['live-leaderboard', sessionId, 'present-host-modal', hostLeaderboardLimit],
    queryFn: () =>
      getSessionLeaderboardApi(hostAccessToken, sessionId, { limit: hostLeaderboardLimit }),
    enabled: Boolean(
      canViewHostOverallRankings && hostAccessToken && sessionId && hostLeaderboardOpen,
    ),
    refetchInterval:
      hostLeaderboardOpen && (session?.status === 'live' || session?.status === 'paused')
        ? 4000
        : false,
  })

  const clearSessionEndingScreens = useCallback(async () => {
    if (readOnly || !hostAccessToken) return null
    const current =
      queryClient.getQueryData(['live-session', sessionId]) ||
      queryClient.getQueryData(['live-session', sessionId, 'host']) ||
      session
    const clearLb = Boolean(current?.leaderboard_enabled)
    const clearCurrent = Boolean(current?.current_rankings_enabled)
    const clearSurvey = Boolean(current?.survey_results_enabled)
    if (!clearLb && !clearCurrent && !clearSurvey) return null

    const updated = await updateSessionApi(hostAccessToken, sessionId, {
      ...(clearLb ? { leaderboard_enabled: false } : {}),
      ...(clearCurrent ? { current_rankings_enabled: false } : {}),
      ...(clearSurvey ? { survey_results_enabled: false } : {}),
    })
    if (updated) {
      const patch = {
        leaderboard_enabled: updated.leaderboard_enabled,
        current_rankings_enabled: updated.current_rankings_enabled,
        survey_results_enabled: updated.survey_results_enabled,
      }
      queryClient.setQueryData(['live-session', sessionId], (old) =>
        old ? { ...old, ...updated, ...patch } : updated,
      )
      queryClient.setQueryData(['live-session', sessionId, 'host'], (old) =>
        old ? { ...old, ...updated, ...patch } : old,
      )
    }
    queryClient.invalidateQueries({ queryKey: ['live-session', sessionId] })
    queryClient.invalidateQueries({ queryKey: ['live-dept-sessions'] })
    return updated
  }, [readOnly, hostAccessToken, queryClient, sessionId, session])

  const deactivateAllLiveQuestions = useCallback(async () => {
    if (readOnly || !hostAccessToken) return
    const liveQuestions = mappedQuestions.filter((q) => q.isLive)
    if (!liveQuestions.length) return
    await Promise.all(
      liveQuestions.map((q) => setQuestionLiveStateApi(hostAccessToken, q.id, false)),
    )
    queryClient.invalidateQueries({ queryKey: ['live-questions', sessionId] })
  }, [readOnly, hostAccessToken, mappedQuestions, queryClient, sessionId])

  const sessionLeaderboardMutation = useMutation({
    mutationFn: async ({ enabled, mode = 'overall' }) => {
      if (enabled) {
        if (advancedSlotActivation) {
          await deactivateAdvancedAssignmentSlotApi(hostAccessToken, sessionId)
        } else {
          await deactivateAllLiveQuestions()
        }
      }
      if (mode === 'current') {
        return updateSessionApi(hostAccessToken, sessionId, {
          current_rankings_enabled: enabled,
          ...(enabled ? { leaderboard_enabled: false } : {}),
        })
      }
      return updateSessionApi(hostAccessToken, sessionId, {
        leaderboard_enabled: enabled,
        ...(enabled ? { current_rankings_enabled: false } : {}),
      })
    },
    onSuccess: (updated) => {
      if (updated) {
        const patch = {
          leaderboard_enabled: updated.leaderboard_enabled,
          current_rankings_enabled: updated.current_rankings_enabled,
          ...(advancedSlotActivation &&
          (updated.leaderboard_enabled || updated.current_rankings_enabled)
            ? { advanced_active_slot: null }
            : {}),
        }
        queryClient.setQueryData(['live-session', sessionId], (old) =>
          old
            ? {
                ...old,
                ...updated,
                ...patch,
              }
            : updated,
        )
        queryClient.setQueryData(['live-session', sessionId, 'host'], (old) =>
          old
            ? {
                ...old,
                ...updated,
                ...patch,
              }
            : old,
        )
      }
      queryClient.invalidateQueries({ queryKey: ['live-session', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['live-questions', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['live-dept-sessions'] })
    },
    onError: () => {
      setHostAlert({
        variant: 'error',
        title: 'Could not update rankings',
        message: 'Unable to update the rankings setting. Please try again.',
        confirmLabel: 'Close',
      })
    },
  })

  const sessionSurveyResultsMutation = useMutation({
    mutationFn: async (enabled) => {
      if (enabled) await deactivateAllLiveQuestions()
      return updateSessionApi(hostAccessToken, sessionId, { survey_results_enabled: enabled })
    },
    onSuccess: (updated) => {
      if (updated) {
        queryClient.setQueryData(['live-session', sessionId], (old) =>
          old
            ? {
                ...old,
                ...updated,
                survey_results_enabled: updated.survey_results_enabled,
              }
            : updated,
        )
        queryClient.setQueryData(['live-session', sessionId, 'host'], (old) =>
          old
            ? {
                ...old,
                ...updated,
                survey_results_enabled: updated.survey_results_enabled,
              }
            : old,
        )
      }
      queryClient.invalidateQueries({ queryKey: ['live-session', sessionId] })
      queryClient.invalidateQueries({ queryKey: ['live-dept-sessions'] })
    },
    onError: () => {
      setHostAlert({
        variant: 'error',
        title: 'Could not update survey results',
        message: 'Unable to update the survey results setting. Please try again.',
        confirmLabel: 'Close',
      })
    },
  })

  // Live toggle for participant count — set at session create instead; keep for future.
  // const sessionParticipantCountMutation = useMutation({
  //   mutationFn: (enabled) =>
  //     updateSessionApi(hostAccessToken, sessionId, { show_participant_count: enabled }),
  //   onSuccess: (updated) => {
  //     if (updated) {
  //       queryClient.setQueryData(['live-session', sessionId], (old) =>
  //         old
  //           ? {
  //               ...old,
  //               ...updated,
  //               show_participant_count: updated.show_participant_count,
  //             }
  //           : updated,
  //       )
  //       queryClient.setQueryData(['live-session', sessionId, 'host'], (old) =>
  //         old
  //           ? {
  //               ...old,
  //               ...updated,
  //               show_participant_count: updated.show_participant_count,
  //             }
  //           : old,
  //       )
  //     }
  //     queryClient.invalidateQueries({ queryKey: ['live-session', sessionId] })
  //     queryClient.invalidateQueries({ queryKey: ['live-dept-sessions'] })
  //   },
  //   onError: () => {
  //     setHostAlert({
  //       variant: 'error',
  //       title: 'Could not update participant count',
  //       message: 'Unable to update the participant count setting. Please try again.',
  //       confirmLabel: 'Close',
  //     })
  //   },
  // })

  const {
    questionLiveMutation,
    questionLeaderboardMutation,
    answerRevealMutation,
    closeQuestionMutation,
    closeAllQuestionsMutation,
    activateAllQuestionsMutation,
    reattemptMutation,
    openForReattempt,
    closeQuestion,
    closeAllQuestions,
    activateAllQuestions,
  } = useHostQuestionMutations(hostAccessToken, sessionId, {
    clearEndingScreensOnActivate: clearSessionEndingScreens,
    onQuestionLiveSuccess: (variables, updatedQuestion) => {
      if (!variables?.isLive || variables.questionId == null || !sessionId) return
      const activatedId = Number(variables.questionId)
      queryClient.setQueryData(['live-questions', sessionId, 'host'], (old) => {
        if (!Array.isArray(old)) return old
        const activatedAt =
          updatedQuestion?.live_activated_at ??
          updatedQuestion?.liveActivatedAt ??
          null
        return old.map((q) => {
          const id = Number(q.question_id)
          if (id === activatedId) {
            return {
              ...q,
              is_live: true,
              live_activated_at: activatedAt,
              submissions_closed: false,
              open_for_reattempt: false,
            }
          }
          if (q.is_live) return { ...q, is_live: false, live_activated_at: null }
          return q
        })
      })
      const idx = mappedQuestions.findIndex((q) => Number(q.id) === activatedId)
      broadcastPreviewFollow(sessionId, {
        screen: 'question',
        questionId: activatedId,
        questionIndex: idx >= 0 ? idx : null,
      })
    },
    onCloseQuestionSuccess: (questionText) => {
      const preview = String(questionText || '').trim()
      setHostAlert({
        variant: 'success',
        title: 'Question closed',
        message: preview
          ? `Participants can still see this question but can no longer submit answers:\n\n“${preview.slice(0, 120)}${preview.length > 120 ? '…' : ''}”`
          : 'Participants can still see this question but can no longer submit answers.',
        confirmLabel: 'OK',
      })
    },
    onCloseQuestionError: (error) => {
      setHostAlert({
        variant: 'error',
        title: 'Could not close question',
        message: error.message || 'Something went wrong. Please try again.',
        confirmLabel: 'Close',
      })
    },
    onCloseAllQuestionsSuccess: (closedCount) => {
      setHostAlert({
        variant: 'success',
        title: 'All questions closed',
        message:
          closedCount > 0
            ? `All ${closedCount} live question${closedCount === 1 ? '' : 's'} ${closedCount === 1 ? 'was' : 'were'} successfully closed.`
            : 'All questions were successfully closed.',
        confirmLabel: 'OK',
      })
    },
    onCloseAllQuestionsError: (error) => {
      setHostAlert({
        variant: 'error',
        title: 'Could not close all questions',
        message: error.message || 'Something went wrong. Please try again.',
        confirmLabel: 'Close',
      })
    },
    onActivateAllQuestionsSuccess: (activatedCount) => {
      setHostAlert({
        variant: 'success',
        title: 'All questions activated',
        message:
          activatedCount > 0
            ? `${activatedCount} question${activatedCount === 1 ? '' : 's'} ${activatedCount === 1 ? 'is' : 'are'} now live.`
            : 'All questions are now live.',
        confirmLabel: 'OK',
      })
    },
    onActivateAllQuestionsError: (error) => {
      setHostAlert({
        variant: 'error',
        title: 'Could not activate all questions',
        message: error.message || 'Something went wrong. Please try again.',
        confirmLabel: 'Close',
      })
    },
    onReattemptSuccess: (questionText) => {
      const preview = String(questionText || '').trim()
      setHostAlert({
        variant: 'success',
        title: 'Opened for reattempt',
        message: preview
          ? `Past responses for this question were cleared. Participants can answer again:\n\n“${preview.slice(0, 120)}${preview.length > 120 ? '…' : ''}”`
          : 'Past responses for this question were cleared. Participants can answer again.',
        confirmLabel: 'OK',
      })
    },
    onReattemptError: (error) => {
      setHostAlert({
        variant: 'error',
        title: 'Could not open for reattempt',
        message: error.message || 'Something went wrong. Please try again.',
        confirmLabel: 'Close',
      })
    },
  })

  const slides = useMemo(() => {
    const list = [{ type: 'participants' }]
    if (distributedPresentMode) {
      list.push({ type: 'distributedQuiz', distributedMode: distributedPresentMode })
    } else {
      mappedQuestions.forEach((q, i) =>
        list.push({ type: 'question', question: q, questionNumber: i + 1 }),
      )
    }
    if (sessionSupportsOverallLeaderboard(mappedQuestions)) {
      list.push({ type: 'leaderboard' })
      list.push({ type: 'podium' })
    } else if (sessionSupportsSurveyEndingScreen(mappedQuestions)) {
      list.push({ type: 'surveyEnding' })
    }
    return list
  }, [mappedQuestions, distributedPresentMode])

  const surveySummaryQuery = useQuery({
    queryKey: ['present-survey-summary', sessionId, readOnly ? 'viewer' : 'host'],
    queryFn: () =>
      readOnly
        ? getPresentViewSurveySummaryApi(accessToken, sessionId)
        : getSessionSurveySummaryApi(accessToken, sessionId),
    enabled: Boolean(
      accessToken &&
        sessionId &&
        sessionSupportsSurveyEndingScreen(mappedQuestions) &&
        !isViewWaiting,
    ),
    staleTime: 5000,
    refetchInterval: session?.status === 'live' ? 5000 : false,
  })

  const slideTotal = slides.length
  slideTotalRef.current = slideTotal
  const currentSlide = slides[slideIndex]
  const inspectQuestion = useMemo(
    () =>
      mappedQuestions.find((q) => Number(q.id) === Number(inspectQuestionId)) ?? null,
    [mappedQuestions, inspectQuestionId],
  )
  const currentQuestion =
    currentSlide?.type === 'question'
      ? currentSlide.question
      : currentSlide?.type === 'distributedQuiz' && inspectQuestion
        ? inspectQuestion
        : null

  const goPrev = useCallback(() => {
    const next = Math.max(0, slideIndex - 1)
    if (next === slideIndex) return
    setInspectQuestionId(null)
    setSlideIndex(next)
    // Podium fanfare always plays; other present cues stay behind the host-extra flag.
    if (slides[next]?.type === 'podium') {
      playPodiumCelebration()
      return
    }
    if (!HOST_EXTRA_SOUNDS_ENABLED) return
    if (slides[next]?.type === 'leaderboard') playLeaderboardShown()
    else playSlideChanged()
  }, [slideIndex, slides])

  const goNext = useCallback(() => {
    const next = Math.min(slideTotal - 1, slideIndex + 1)
    if (next === slideIndex) return
    setInspectQuestionId(null)
    setSlideIndex(next)
    // Podium fanfare always plays; other present cues stay behind the host-extra flag.
    if (slides[next]?.type === 'podium') {
      playPodiumCelebration()
      return
    }
    if (!HOST_EXTRA_SOUNDS_ENABLED) return
    if (slides[next]?.type === 'leaderboard') playLeaderboardShown()
    else playSlideChanged()
  }, [slideIndex, slideTotal, slides])

  useEffect(() => {
    didBootstrapSlideRef.current = false
    prevLeaderboardEnabledRef.current = undefined
    prevEndingSlideRef.current = false
    setSlideIndex(0)
    setInspectQuestionId(null)
    setHostLeaderboardOpen(false)
  }, [sessionId])

  // Host open: prefer survey ending if enabled, else latest live question.
  // Rankings for the host uses a fullscreen modal, not the podium/leaderboard slides.
  useEffect(() => {
    if (readOnly || isViewWaiting || isLoading || !session || !sessionId) return
    if (didBootstrapSlideRef.current) return

    didBootstrapSlideRef.current = true
    prevLeaderboardEnabledRef.current = Boolean(
      session.leaderboard_enabled || session.current_rankings_enabled,
    )

    if (session.survey_results_enabled) {
      const surveyIndex = slides.findIndex((slide) => slide.type === 'surveyEnding')
      if (surveyIndex >= 0) {
        setSlideIndex(surveyIndex)
        return
      }
    }

    if (distributedPresentEnabled) {
      const overviewIndex = slides.findIndex((slide) => slide.type === 'distributedQuiz')
      if (overviewIndex >= 0) setSlideIndex(overviewIndex)
      return
    }

    const liveQuestions = mappedQuestions.filter((question) => question.isLive)
    const target =
      liveQuestions.length > 0
        ? getLastActivatedLiveQuestion(liveQuestions) || liveQuestions[0]
        : null
    if (!target) return

    const targetIndex = slides.findIndex(
      (slide) =>
        slide.type === 'question' && Number(slide.question.id) === Number(target.id),
    )
    if (targetIndex >= 0) setSlideIndex(targetIndex)
  }, [
    readOnly,
    isViewWaiting,
    isLoading,
    session,
    sessionId,
    mappedQuestions,
    slides,
    distributedPresentEnabled,
  ])

  // When rankings is toggled on: open fullscreen host modal + sync Preview for participants.
  // Do not jump Present to the podium/leaderboard slides.
  useEffect(() => {
    if (readOnly || isViewWaiting || isLoading || !session || !sessionId) return
    if (!didBootstrapSlideRef.current) return

    const enabled = Boolean(session.leaderboard_enabled || session.current_rankings_enabled)
    const previous = prevLeaderboardEnabledRef.current
    if (previous === undefined || previous === enabled) {
      prevLeaderboardEnabledRef.current = enabled
      return
    }
    prevLeaderboardEnabledRef.current = enabled

    const isRankingsSlide = (type) => type === 'leaderboard' || type === 'podium'

    if (enabled) {
      if (HOST_EXTRA_SOUNDS_ENABLED) playLeaderboardShown()
      // Ending slides (podium / session rankings) are full-deck screens for participants —
      // do not cover them with the host rankings modal.
      const onEndingSlide =
        currentSlide?.type === 'podium' || currentSlide?.type === 'leaderboard'
      if (!onEndingSlide) setHostLeaderboardOpen(true)
      broadcastPreviewFollow(sessionId, { screen: 'leaderboard' })
      return
    }

    setHostLeaderboardOpen(false)

    if (distributedPresentEnabled) {
      const overviewIndex = slides.findIndex((slide) => slide.type === 'distributedQuiz')
      if (overviewIndex >= 0) {
        setSlideIndex((current) =>
          isRankingsSlide(slides[current]?.type) ? overviewIndex : current,
        )
      }
      broadcastPreviewFollow(sessionId, { screen: 'join' })
      return
    }

    const liveQuestions = mappedQuestions.filter((question) => question.isLive)
    const liveTarget =
      liveQuestions.length > 0
        ? getLastActivatedLiveQuestion(liveQuestions) || liveQuestions[0]
        : null
    const questionIndex =
      liveTarget != null
        ? slides.findIndex(
            (slide) =>
              slide.type === 'question' && Number(slide.question.id) === Number(liveTarget.id),
          )
        : slides.findIndex((slide) => slide.type === 'question')

    if (questionIndex >= 0) {
      const question = slides[questionIndex].question
      setSlideIndex((current) =>
        isRankingsSlide(slides[current]?.type) ? questionIndex : current,
      )
      broadcastPreviewFollow(sessionId, {
        screen: 'question',
        questionId: question.id,
        questionIndex: Math.max(0, Number(slides[questionIndex].questionNumber || 1) - 1),
      })
      return
    }

    setSlideIndex((current) => (isRankingsSlide(slides[current]?.type) ? 0 : current))
    broadcastPreviewFollow(sessionId, { screen: 'join' })
  }, [
    readOnly,
    isViewWaiting,
    isLoading,
    session,
    sessionId,
    session?.leaderboard_enabled,
    session?.current_rankings_enabled,
    mappedQuestions,
    slides,
    distributedPresentEnabled,
    currentSlide?.type,
  ])

  useEffect(() => {
    setSlideIndex((index) => Math.min(index, Math.max(0, slideTotal - 1)))
  }, [slideTotal])

  useEffect(() => {
    if (!readOnly || !accessToken || !sessionId || isViewWaiting) return
    getPresentViewSlideApi(accessToken, sessionId).then(applySyncedSlide).catch(() => {})
  }, [readOnly, accessToken, sessionId, isViewWaiting, applySyncedSlide, slideTotal])

  useEffect(() => {
    if (readOnly || !hostAccessToken || !sessionId || isViewWaiting || slideTotal < 1) return
    setPresentSlideApi(hostAccessToken, sessionId, {
      slideIndex,
      slideTotal,
      slideType: currentSlide?.type || null,
    }).catch(() => {})
  }, [
    readOnly,
    hostAccessToken,
    sessionId,
    slideIndex,
    slideTotal,
    isViewWaiting,
    currentSlide?.type,
  ])

  // After last question: podium / session rankings slides unlock participant ending screens.
  useEffect(() => {
    if (readOnly || isViewWaiting || isLoading || !session || !hostAccessToken) return
    if (!didBootstrapSlideRef.current) return
    if (sessionLeaderboardMutation.isPending) return

    const onEndingSlide =
      currentSlide?.type === 'podium' || currentSlide?.type === 'leaderboard'
    const rankingsOn = Boolean(
      session.leaderboard_enabled || session.current_rankings_enabled,
    )
    const wasOnEndingSlide = prevEndingSlideRef.current
    prevEndingSlideRef.current = onEndingSlide

    if (onEndingSlide && !rankingsOn) {
      sessionLeaderboardMutation.mutate({ enabled: true, mode: 'overall' })
      return
    }

    if (wasOnEndingSlide && !onEndingSlide && rankingsOn) {
      sessionLeaderboardMutation.mutate({
        enabled: false,
        mode: session.current_rankings_enabled ? 'current' : 'overall',
      })
    }
  }, [
    readOnly,
    isViewWaiting,
    isLoading,
    session,
    hostAccessToken,
    currentSlide?.type,
    session?.leaderboard_enabled,
    session?.current_rankings_enabled,
    sessionLeaderboardMutation.isPending,
    sessionLeaderboardMutation.mutate,
  ])

  useEffect(() => {
    if (isViewWaiting || readOnly) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        goPrev()
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        goNext()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [goPrev, goNext, isViewWaiting])

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [])

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await document.documentElement.requestFullscreen()
      }
    } catch {
      /* ignore */
    }
  }

  if (!sessionId) {
    return (
      <div className="grid min-h-dvh place-items-center bg-linear-to-br from-slate-50 via-blue-50 to-indigo-100/70 p-8">
        <p className="text-center text-lg text-slate-600">
          {readOnly
            ? 'Invalid display link. Ask the host for a new view-only link.'
            : 'Missing session. Open present mode from the Live page.'}
        </p>
      </div>
    )
  }

  if (readOnly && !viewerToken) {
    return (
      <div className="grid min-h-dvh place-items-center bg-linear-to-br from-slate-50 via-blue-50 to-indigo-100/70 p-8">
        <p className="text-center text-lg text-slate-600">
          This display link is missing its access token. Ask the host to share a new link.
        </p>
      </div>
    )
  }

  if (!readOnly && !hostAccessToken) {
    return (
      <div className="grid min-h-dvh place-items-center bg-linear-to-br from-slate-50 via-blue-50 to-indigo-100/70 p-8">
        <p className="text-center text-lg text-slate-600">Sign in as host to use present mode.</p>
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-linear-to-br from-slate-50 via-blue-50 to-indigo-100/70">
        <p className="text-lg font-medium text-slate-600">Loading presentation…</p>
      </div>
    )
  }

  if (isError || !session) {
    return (
      <div className="grid min-h-dvh place-items-center bg-linear-to-br from-slate-50 via-blue-50 to-indigo-100/70 p-8">
        <p className="text-center text-lg text-red-700">
          {readOnly
            ? 'This display link is invalid or has expired. Ask the host for a new link.'
            : 'Session not found.'}
        </p>
      </div>
    )
  }

  const sessionTitle = session.title || 'Live session'
  const sessionLogoUrl = resolveSessionLogoUrl(session, 'present')
  const showAppLogo = session?.show_app_logo !== false
  const participantCount = participants.length
  const liveParticipantCount = liveParticipantsCount
  const isSessionLive = session.status === 'live'
  const scheduledLabel = formatScheduledSessionForDisplay(
    session?.scheduled_date,
    session?.scheduled_time,
    { locale },
  )
  const presentSettings = getPresentModeSettings(session)
  // Join info sits under Responses on question slides; keep top bar elsewhere (not on join slide).
  const showPersistentJoinBar =
    presentSettings.showSessionInfo &&
    !embed &&
    (isViewWaiting ||
      (currentSlide?.type !== 'participants' &&
        currentSlide?.type !== 'question' &&
        !(currentSlide?.type === 'distributedQuiz' && inspectQuestion)))
  const headerRankingsProps = canViewHostOverallRankings
    ? {
        onOverallRankingsClick: openHostLeaderboardModal,
        overallRankingsActive: hostLeaderboardOpen,
      }
    : {}
  const headerParticipantProps = {
    showParticipantStats: presentSettings.showParticipantStats,
    ...(presentSettings.showParticipantStats
      ? { onParticipantsClick: openParticipantsModal }
      : {}),
  }

  const renderFooterNav = () => {
    if (isViewWaiting || readOnly) {
      return (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-2 rounded-xl border border-blue-200/80 bg-white/90 px-4 py-3 text-sm font-semibold text-navy-800 shadow-sm transition hover:bg-white"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="size-4" />
                Exit fullscreen
              </>
            ) : (
              <>
                <Maximize2 className="size-4" />
                Fullscreen
              </>
            )}
          </button>
        </div>
      )
    }

    return (
      <div className="flex flex-wrap items-center justify-between gap-4">
        <PresentNavButton
          direction="prev"
          label="Previous"
          onClick={goPrev}
          disabled={slideIndex <= 0}
        />
        <div className="flex flex-col items-center gap-2 sm:flex-row">
          <p className="hidden text-xs font-medium text-slate-500 sm:block">
            {distributedPresentEnabled
              ? 'Join → pool overview → rankings (not synced to participant screens)'
              : '← → arrow keys to change slides'}
          </p>
          {!readOnly && canToggleOverallLeaderboard && showSessionControls ? (
            <LeaderboardLimitSelect
              id="present-rankings-top-n"
              value={hostLeaderboardLimit}
              onChange={persistLeaderboardTopN}
            />
          ) : null}
          {!readOnly && canToggleOverallLeaderboard && showSessionControls ? (
            <HostQuestionActionButton
              disabled={sessionLeaderboardMutation.isPending}
              icon={Trophy}
              size="compact"
              label={
                sessionLeaderboardMutation.isPending ? 'Updating…' : 'Current rankings'
              }
              title={
                session?.current_rankings_enabled
                  ? 'Hide current rankings from participants'
                  : 'Show current rankings for questions attempted so far and close the live question'
              }
              active={Boolean(session?.current_rankings_enabled)}
              tone="amber"
              onClick={() =>
                sessionLeaderboardMutation.mutate({
                  enabled: !session?.current_rankings_enabled,
                  mode: 'current',
                })
              }
            />
          ) : null}
          {!readOnly && canToggleOverallLeaderboard && showSessionControls ? (
            <HostQuestionActionButton
              disabled={sessionLeaderboardMutation.isPending}
              icon={Trophy}
              size="compact"
              label={
                sessionLeaderboardMutation.isPending ? 'Updating…' : 'Overall rankings'
              }
              title={
                session?.leaderboard_enabled
                  ? 'Hide overall rankings from participants'
                  : advancedSlotActivation
                    ? 'Show overall rankings and close the live question'
                    : 'Show overall rankings to participants and open the host rankings modal'
              }
              active={Boolean(session?.leaderboard_enabled)}
              tone="amber"
              onClick={() =>
                sessionLeaderboardMutation.mutate({
                  enabled: !session?.leaderboard_enabled,
                  mode: 'overall',
                })
              }
            />
          ) : null}
          {!readOnly && canToggleSurveyResults && showSessionControls ? (
            <HostQuestionActionButton
              disabled={sessionSurveyResultsMutation.isPending}
              icon={BarChart3}
              size="compact"
              label={
                sessionSurveyResultsMutation.isPending ? 'Updating…' : 'Survey results'
              }
              title={
                session?.survey_results_enabled
                  ? 'Hide the survey ending screen from participants'
                  : 'Show the survey ending screen to participants before the session ends'
              }
              active={Boolean(session?.survey_results_enabled)}
              tone="sky"
              onClick={() =>
                sessionSurveyResultsMutation.mutate(!session?.survey_results_enabled)
              }
            />
          ) : null}
          {/* Participant count live toggle — configure in New Session modal instead; keep for future.
          {!readOnly && showSessionControls ? (
            <HostQuestionActionButton
              disabled={sessionParticipantCountMutation.isPending}
              icon={Users}
              size="compact"
              label={
                sessionParticipantCountMutation.isPending
                  ? 'Updating…'
                  : 'Participant count'
              }
              title={
                session?.show_participant_count
                  ? 'Hide participant count from participant screens'
                  : 'Show participant count on participant screens (count only, no names)'
              }
              active={Boolean(session?.show_participant_count)}
              tone="indigo"
              onClick={() =>
                sessionParticipantCountMutation.mutate(!session?.show_participant_count)
              }
            />
          ) : null}
          */}
          {!readOnly && showActivateAllQuestionsButton ? (
            <HostQuestionActionButton
              disabled={activateAllQuestionsMutation.isPending}
              icon={Play}
              size="compact"
              label={
                activateAllQuestionsMutation.isPending ? 'Activating…' : 'Activate all questions'
              }
              title={
                advancedBuilderEnabled
                  ? 'Activate the full pool at once — each participant only sees their random subset'
                  : 'Make all questions live at once (timed questions share the same start time)'
              }
              tone="emerald"
              onClick={activateAllQuestions}
            />
          ) : null}
          {!readOnly && showCloseAllQuestionsButton ? (
            <HostQuestionActionButton
              disabled={closeAllQuestionsMutation.isPending}
              icon={Layers}
              size="compact"
              label={closeAllQuestionsMutation.isPending ? 'Closing…' : 'Close all questions'}
              title="Stop accepting responses on all live untimed questions"
              tone="rose"
              onClick={closeAllQuestions}
            />
          ) : null}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-2 rounded-xl border border-blue-200/80 bg-white/90 px-4 py-3 text-sm font-semibold text-navy-800 shadow-sm transition hover:bg-white"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="size-4" />
                Exit fullscreen
              </>
            ) : (
              <>
                <Maximize2 className="size-4" />
                Fullscreen
              </>
            )}
          </button>
        </div>
        <PresentNavButton
          direction="next"
          label="Next"
          onClick={goNext}
          disabled={slideIndex >= slideTotal - 1}
        />
      </div>
    )
  }

  return (
    <PresentShell
      embed={embed}
      session={session}
      plainBackground={!isViewWaiting && currentSlide?.type === 'podium'}
      footer={
        embed ? null : (
        <footer className="relative z-20 flex shrink-0 flex-col gap-3 border-t border-blue-200/50 bg-white/60 px-[clamp(1rem,3vw,3rem)] py-4 backdrop-blur-sm">
          {!readOnly && !isViewWaiting && currentQuestion ? (
            <div className="w-full rounded-xl border border-blue-200/70 bg-white/90 px-4 py-3 shadow-sm">
              {canEditLive && currentSlide?.type === 'distributedQuiz' ? (
                <p className="mb-2 rounded-lg border border-amber-200/80 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-900">
                  Inspecting one question for results only — participants are not necessarily on this
                  question.
                </p>
              ) : null}
              {canEditLive && advancedBuilderEnabled && currentSlide?.type !== 'distributedQuiz' ? (
                <p className="mb-2 rounded-lg border border-emerald-200/80 bg-emerald-50 px-3 py-1.5 text-[11px] font-medium text-emerald-900">
                  Advanced pool: activate all questions together — participants each get a random subset.
                </p>
              ) : null}
              <HostQuestionControls
                question={currentQuestion}
                canEditLive={canEditLive}
                singleActiveQuestionMode={singleActiveQuestionMode}
                sessionQuizTotalTimeEnabled={sessionQuizTotalTimeEnabled}
                disableSingleActivation={disableSingleActivation}
                size="compact"
                showLabel
                questionLiveMutation={questionLiveMutation}
                answerRevealMutation={answerRevealMutation}
                questionLeaderboardMutation={questionLeaderboardMutation}
                closeQuestionMutation={closeQuestionMutation}
                reattemptMutation={reattemptMutation}
                onCloseQuestion={() => closeQuestion(currentQuestion)}
                onOpenForReattempt={() => openForReattempt(currentQuestion)}
              />
            </div>
          ) : null}

          {renderFooterNav()}
        </footer>
        )
      }
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden">
        {showPersistentJoinBar ? (
          <div className="mb-[clamp(0.65rem,1.5vh,1rem)] min-w-0 shrink-0">
            <PresentJoinBar session={session} />
          </div>
        ) : null}

        {isViewWaiting ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <PresentSlideHeader
              sessionTitle={sessionTitle}
              sessionLogoUrl={sessionLogoUrl}
              showAppLogo={showAppLogo}
              participantCount={participantCount}
              liveParticipantCount={liveParticipantCount}
              // qaCount={qaCount} // Q&A feature disabled
              isSessionLive={false}
              {...headerParticipantProps}
              {...headerRankingsProps}
              {...headerQuizTimerProps}
              // onQaClick={openQaModal} // Q&A feature disabled
              readOnly
            />
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-[clamp(1rem,4vw,3rem)] text-center">
              <div className="participant-surface quiz-enter max-w-2xl rounded-3xl border border-blue-200/70 bg-white/95 px-[clamp(1.5rem,4vw,3rem)] py-[clamp(2rem,6vh,3.5rem)] shadow-xl shadow-navy-900/10">
                <p className="text-[clamp(0.75rem,1.4vw,0.9rem)] font-semibold uppercase tracking-[0.25em] text-slate-500">
                  Waiting for host
                </p>
                <h2 className="mt-4 text-[clamp(1.75rem,5vw,3rem)] font-bold leading-tight text-navy-900">
                  Session not started yet
                </h2>
                <p className="mt-4 text-[clamp(1rem,2.2vw,1.25rem)] leading-relaxed text-slate-600">
                  The host has not launched this session. This screen will update automatically when
                  the session goes live.
                </p>
                {scheduledLabel ? (
                  <p className="mt-6 text-[clamp(0.95rem,1.8vw,1.1rem)] font-semibold text-navy-700">
                    Scheduled for {scheduledLabel}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {!isViewWaiting && currentSlide?.type === 'participants' ? (
          <ParticipantsSlide
            session={session}
            participantCount={participantCount}
            liveParticipantCount={liveParticipantCount}
            // qaCount={qaCount} // Q&A feature disabled
            isSessionLive={isSessionLive}
            {...headerParticipantProps}
            {...headerRankingsProps}
            {...headerQuizTimerProps}
            // onQaClick={openQaModal} // Q&A feature disabled
            readOnly={readOnly}
          />
        ) : null}

        {!isViewWaiting && currentSlide?.type === 'question' ? (
          <QuestionSlide
            key={currentSlide.question.id}
            accessToken={accessToken}
            session={session}
            sessionTitle={sessionTitle}
            question={currentSlide.question}
            questionNumber={currentSlide.questionNumber}
            allResponses={responses}
            participantCount={participantCount}
            liveParticipantCount={liveParticipantCount}
            // qaCount={qaCount} // Q&A feature disabled
            isSessionLive={isSessionLive}
            {...headerParticipantProps}
            {...headerRankingsProps}
            {...headerQuizTimerProps}
            // onQaClick={openQaModal} // Q&A feature disabled
            readOnly={readOnly}
            singleActiveQuestionMode={singleActiveQuestionMode}
          />
        ) : null}

        {!isViewWaiting && currentSlide?.type === 'distributedQuiz' && !inspectQuestion ? (
          <DistributedQuizSlide
            session={session}
            sessionTitle={sessionTitle}
            mappedQuestions={mappedQuestions}
            responses={responses}
            assignments={assignmentRows}
            assignmentsLoading={assignmentsQuery.isLoading}
            distributedMode={currentSlide.distributedMode}
            participantCount={participantCount}
            liveParticipantCount={liveParticipantCount}
            isSessionLive={isSessionLive}
            readOnly={readOnly}
            activeAssignmentSlot={Number(session?.advanced_active_slot) || 0}
            onActivateAssignmentSlot={
              readOnly || !canEditLive
                ? undefined
                : (slot) => activateAssignmentSlotMutation.mutate(slot)
            }
            onDeactivateAssignmentSlot={
              readOnly || !canEditLive
                ? undefined
                : () => deactivateAssignmentSlotMutation.mutate()
            }
            slotActivationPending={slotControlPending}
            onInspectQuestion={(q) => setInspectQuestionId(q?.id ?? null)}
            {...headerParticipantProps}
            {...headerRankingsProps}
            {...headerQuizTimerProps}
          />
        ) : null}

        {!isViewWaiting && currentSlide?.type === 'distributedQuiz' && inspectQuestion ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <button
              type="button"
              onClick={() => setInspectQuestionId(null)}
              className="mb-2 inline-flex w-fit items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-navy-800 shadow-sm hover:bg-slate-50"
            >
              ← Back to pool overview
            </button>
            <QuestionSlide
              key={inspectQuestion.id}
              accessToken={accessToken}
              session={session}
              sessionTitle={sessionTitle}
              question={inspectQuestion}
              questionNumber={
                mappedQuestions.findIndex((q) => Number(q.id) === Number(inspectQuestion.id)) + 1
              }
              allResponses={responses}
              participantCount={participantCount}
              liveParticipantCount={liveParticipantCount}
              isSessionLive={isSessionLive}
              {...headerParticipantProps}
              {...headerRankingsProps}
              {...headerQuizTimerProps}
              readOnly={readOnly}
              singleActiveQuestionMode={singleActiveQuestionMode}
            />
          </div>
        ) : null}

        {!isViewWaiting && currentSlide?.type === 'podium' ? (
          <Top3PodiumSlide
            sessionTitle={sessionTitle}
            sessionLogoUrl={sessionLogoUrl}
            showAppLogo={showAppLogo}
            leaderboard={leaderboard}
            participantCount={participantCount}
            liveParticipantCount={liveParticipantCount}
            // qaCount={qaCount} // Q&A feature disabled
            isSessionLive={isSessionLive}
            {...headerParticipantProps}
            {...headerRankingsProps}
            {...headerQuizTimerProps}
            // onQaClick={openQaModal} // Q&A feature disabled
            readOnly={readOnly}
          />
        ) : null}

        {!isViewWaiting && currentSlide?.type === 'leaderboard' ? (
          <LeaderboardSlide
            sessionTitle={sessionTitle}
            sessionLogoUrl={sessionLogoUrl}
            showAppLogo={showAppLogo}
            leaderboard={leaderboard}
            title={
              session?.current_rankings_enabled
                ? 'Current rankings'
                : session?.leaderboard_enabled
                  ? 'Overall rankings'
                  : 'Session rankings'
            }
            topN={normalizeLeaderboardTopN(session?.leaderboard_top_n)}
            participantCount={participantCount}
            liveParticipantCount={liveParticipantCount}
            // qaCount={qaCount} // Q&A feature disabled
            isSessionLive={isSessionLive}
            {...headerParticipantProps}
            {...headerRankingsProps}
            {...headerQuizTimerProps}
            // onQaClick={openQaModal} // Q&A feature disabled
            readOnly={readOnly}
          />
        ) : null}

        {!isViewWaiting && currentSlide?.type === 'surveyEnding' ? (
          <PresentSurveyEndingSlide
            sessionTitle={sessionTitle}
            sessionLogoUrl={sessionLogoUrl}
            showAppLogo={showAppLogo}
            summary={surveySummaryQuery.data}
            isLoading={surveySummaryQuery.isLoading}
            participantCount={participantCount}
            liveParticipantCount={liveParticipantCount}
            // qaCount={qaCount} // Q&A feature disabled
            isSessionLive={isSessionLive}
            {...headerParticipantProps}
            {...headerRankingsProps}
            {...headerQuizTimerProps}
            // onQaClick={openQaModal} // Q&A feature disabled
            readOnly={readOnly}
          />
        ) : null}
      </div>

      <PresentParticipantsModal
        open={participantsModalOpen}
        onClose={() => setParticipantsModalOpen(false)}
        participants={participants}
        liveParticipantIds={liveParticipantIds}
        isSessionLive={isSessionLive}
        readOnly={readOnly}
      />

      {!readOnly ? (
        <SessionLeaderboardModal
          open={hostLeaderboardOpen}
          onClose={() => setHostLeaderboardOpen(false)}
          entries={hostLeaderboardQuery.data || []}
          limit={hostLeaderboardLimit}
          onLimitChange={persistLeaderboardTopN}
          fullscreen
        />
      ) : null}

      {/* Q&A feature disabled — re-enable when bringing Q&A back
      <PresentQaModal
        open={qaModalOpen}
        onClose={() => setQaModalOpen(false)}
        questions={qaQuestions}
        isSessionLive={isSessionLive}
        readOnly={readOnly}
      />
      */}
      {!readOnly ? (
        <HostSessionInactivityModal
          enabled={Boolean(session && (session.status === 'live' || session.status === 'paused'))}
          session={session}
          accessToken={hostAccessToken}
          sessionQueryKey={['live-session', sessionId, 'host']}
        />
      ) : null}

      {!readOnly ? (
        <HostAlertModal
          open={Boolean(hostAlert)}
          variant={hostAlert?.variant ?? 'success'}
          title={hostAlert?.title ?? ''}
          message={hostAlert?.message ?? ''}
          confirmLabel={hostAlert?.confirmLabel ?? 'OK'}
          onClose={() => setHostAlert(null)}
        />
      ) : null}
    </PresentShell>
  )
}

export default PresentModePage
