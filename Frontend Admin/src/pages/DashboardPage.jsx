import { Plus, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import SessionCard from '../components/dashboard/SessionCard'
import { DashboardChartsPanel } from '../components/dashboard/DashboardChartsPanel'
import SessionFormModal from '../components/dashboard/SessionFormModal'
import ShareSessionPanel from '../components/dashboard/ShareSessionPanel'
import StatCard from '../components/dashboard/StatCard'
import Tabs from '../components/dashboard/Tabs'
import { HostAlertModal } from '../components/live/HostAlertModal'
import Modal from '../components/ui/Modal'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { useAuthStore } from '../store/authStore'
import { skipsPlanLock } from '../utils/adminRoles'
import { useHostOnboarding } from '../context/HostOnboardingContext'
import { useShell } from '../context/ShellContext'
import { createRealtimeClient, RealtimeEvent } from '../services/realtimeClient'
import {
  archiveSessionApi,
  createSessionApi,
  duplicateSessionApi,
  listDepartmentSessionsApi,
  resetSessionResponsesApi,
  transitionSessionApi,
  updateSessionApi,
} from '../services/dashboardApi'
import { getPlanUsageApi } from '../services/managementApi'
import { PlanUsageCard } from '../components/dashboard/PlanUsageCard'
import {
  PlanExpiredBanner,
  PlanExpiredModal,
  PlanExpiringSoonBanner,
  PlanExpiringSoonModal,
  hasNoActivePlan,
  isPlanExpiringSoon,
  formatNoActivePlanMessage,
} from '../components/dashboard/PlanExpiredNotice'
import { toDateInputValue, toTimeInputValue } from '../utils/sessionSchedule'
import { buildDashboardStats, formatTrendLabel } from '../utils/dashboardMetrics'
import { isWebsiteSignupHost } from '../utils/websiteSignupHost'
import { hasRight } from '../utils/userRights'
import { canSelectDepartmentOnCreate as canSelectDepartmentForUser } from '../utils/adminRoles'

const tabItems = [
  { id: 'all', label: 'All' },
  { id: 'draft', label: 'Upcoming' },
  { id: 'live', label: 'Ongoing' },
  { id: 'completed', label: 'Previous' },
]

const STATUS_DISPLAY = {
  draft: { statusKey: 'draft', statusLabel: 'Upcoming' },
  live: { statusKey: 'live', statusLabel: 'Ongoing' },
  paused: { statusKey: 'live', statusLabel: 'Ongoing' },
  completed: { statusKey: 'completed', statusLabel: 'Previous' },
}

function DashboardPage() {
  const accessToken = useAuthStore((state) => state.accessToken)
  const user = useAuthStore((state) => state.user)
  const { active: tourActive, step: tourStep, continueAfterSessionCreated } = useHostOnboarding()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState('all')
  const [search, setSearch] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [editSession, setEditSession] = useState(null)
  const [shareSession, setShareSession] = useState(null)
  const [shareInitialTab, setShareInitialTab] = useState('link')
  const [sessionAlert, setSessionAlert] = useState(null)
  const [deleteConfirmSession, setDeleteConfirmSession] = useState(null)
  const [resetConfirmSession, setResetConfirmSession] = useState(null)
  const [dashboardError, setDashboardError] = useState('')
  const [liveSessionMetrics, setLiveSessionMetrics] = useState({})

  const { departmentId, departments, clientId, client, isSuperAdmin } = useShell()
  const canSelectDepartmentOnCreate = canSelectDepartmentForUser(user)
  const hideDepartmentForHost = isWebsiteSignupHost({ user, departments, departmentId })
  const canManageSessions = hasRight(user, 'sessions')
  const canBuilder = hasRight(user, 'builder')
  const canPresent = hasRight(user, 'present')
  const canAnalytics = hasRight(user, 'reports')
  const debouncedSearch = useDebouncedValue(search, 250).trim().toLowerCase()

  const sessionsQuery = useQuery({
    queryKey: ['dashboard-sessions', departmentId],
    queryFn: () => listDepartmentSessionsApi(accessToken, departmentId),
    enabled: Boolean(accessToken && departmentId),
  })

  const planUsageQuery = useQuery({
    queryKey: ['plan-usage'],
    queryFn: () => getPlanUsageApi(accessToken),
    enabled: Boolean(accessToken && !skipsPlanLock(user)),
  })
  const planUsage = planUsageQuery.data
  const planLocked = !skipsPlanLock(user) && hasNoActivePlan(planUsage)
  const planExpiringSoon =
    !skipsPlanLock(user) && !planLocked && isPlanExpiringSoon(planUsage)
  const [planExpiryModalOpen, setPlanExpiryModalOpen] = useState(false)
  const [planExpiringSoonModalOpen, setPlanExpiringSoonModalOpen] = useState(false)

  useEffect(() => {
    if (!planLocked || !user?.user_id) return
    const key = `plan-expiry-notice:${user.user_id}:${planUsage?.plan_expires_at || 'inactive'}`
    if (sessionStorage.getItem(key) === '1') return
    sessionStorage.setItem(key, '1')
    setPlanExpiryModalOpen(true)
  }, [planLocked, planUsage?.plan_expires_at, user?.user_id])

  useEffect(() => {
    if (!planExpiringSoon || !user?.user_id) return
    const key = `plan-expiring-soon:${user.user_id}:${planUsage?.plan_expires_at || ''}`
    if (sessionStorage.getItem(key) === '1') return
    sessionStorage.setItem(key, '1')
    setPlanExpiringSoonModalOpen(true)
  }, [planExpiringSoon, planUsage?.plan_expires_at, user?.user_id])

  const showPlanLockedAlert = () => {
    const copy = formatNoActivePlanMessage(planUsage)
    setSessionAlert({
      variant: 'warning',
      title: copy?.title || 'No active plan',
      message:
        copy?.message ||
        'You do not have an active plan. Contact your administrator to renew before using this feature.',
      confirmLabel: 'Got it',
    })
  }

  const createMutation = useMutation({
    mutationFn: (payload) => createSessionApi(accessToken, payload.deptId, payload.input),
    onSuccess: (session, variables) => {
      queryClient.invalidateQueries({ queryKey: ['dashboard-sessions'] })
      queryClient.invalidateQueries({ queryKey: ['plan-usage'] })
      setDashboardError('')
      setCreateOpen(false)
      if (tourActive && ['create', 'create-form'].includes(tourStep?.id)) {
        continueAfterSessionCreated(session?.session_id || session?.id)
        return
      }
      if (session?.session_admin) {
        setShareSession(session)
        setShareInitialTab('admin')
        setSessionAlert({
          variant: 'success',
          title: 'Session created',
          message: `"${variables.input.title}" was created. Session Admin login is ready to share.`,
          confirmLabel: 'OK',
        })
        return
      }
      setSessionAlert({
        variant: 'success',
        title: 'Session created',
        message: `"${variables.input.title}" was created successfully.`,
        confirmLabel: 'OK',
      })
    },
    onError: (error, variables) => {
      const title = variables?.input?.title
      setSessionAlert({
        variant: 'error',
        title: 'Could not create session',
        message: title
          ? `Failed to create "${title}". ${error.message || 'Please try again.'}`
          : error.message || 'Unable to create session. Please try again.',
        confirmLabel: 'Close',
      })
    },
  })

  const archiveMutation = useMutation({
    mutationFn: ({ sessionId }) => archiveSessionApi(accessToken, sessionId),
    onSuccess: (_session, variables) => {
      queryClient.invalidateQueries({ queryKey: ['dashboard-sessions'] })
      queryClient.invalidateQueries({ queryKey: ['plan-usage'] })
      setDashboardError('')
      setDeleteConfirmSession(null)
      setSessionAlert({
        variant: 'success',
        title: 'Session deleted',
        message: variables?.title
          ? `"${variables.title}" was removed successfully.`
          : 'The session was removed successfully.',
        confirmLabel: 'OK',
      })
    },
    onError: (error, variables) => {
      setSessionAlert({
        variant: 'error',
        title: 'Could not delete session',
        message: variables?.title
          ? `Failed to delete "${variables.title}". ${error.message || 'Please try again.'}`
          : error.message || 'Unable to delete session. Please try again.',
        confirmLabel: 'Close',
      })
    },
  })

  const resetResponsesMutation = useMutation({
    mutationFn: ({ sessionId }) => resetSessionResponsesApi(accessToken, sessionId),
    onSuccess: (result, variables) => {
      queryClient.invalidateQueries({ queryKey: ['dashboard-sessions'] })
      queryClient.invalidateQueries({ queryKey: ['plan-usage'] })
      setLiveSessionMetrics((prev) => {
        const next = { ...prev }
        delete next[variables.sessionId]
        return next
      })
      setDashboardError('')
      setResetConfirmSession(null)
      const clearedParticipants = Number(result?.participants_cleared || 0)
      const clearedResponses = Number(result?.responses_cleared || 0)
      const restoredToDraft = Boolean(result?.restored_to_draft)
      setSessionAlert({
        variant: 'success',
        title: 'Responses reset',
        message: [
          variables?.title
            ? `"${variables.title}" was reset.`
            : 'Session responses were reset.',
          `Cleared ${clearedParticipants} participant${
            clearedParticipants === 1 ? '' : 's'
          } and ${clearedResponses} response${clearedResponses === 1 ? '' : 's'}.`,
          restoredToDraft
            ? 'The session was moved back to Draft and question live state was cleared.'
            : null,
        ]
          .filter(Boolean)
          .join(' '),
        confirmLabel: 'OK',
      })
    },
    onError: (error, variables) => {
      setSessionAlert({
        variant: 'error',
        title: 'Could not reset responses',
        message: variables?.title
          ? `Failed to reset "${variables.title}". ${error.message || 'Please try again.'}`
          : error.message || 'Unable to reset session responses. Please try again.',
        confirmLabel: 'Close',
      })
    },
  })

  const transitionMutation = useMutation({
    mutationFn: ({ sessionId, action }) => transitionSessionApi(accessToken, sessionId, action),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard-sessions'] })
      queryClient.invalidateQueries({ queryKey: ['plan-usage'] })
      setDashboardError('')
    },
    onError: (error) => {
      setDashboardError(error.message || 'Unable to update session status')
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ sessionId, input }) => updateSessionApi(accessToken, sessionId, input),
    onSuccess: (_session, variables) => {
      queryClient.invalidateQueries({ queryKey: ['dashboard-sessions'] })
      queryClient.invalidateQueries({ queryKey: ['plan-usage'] })
      setDashboardError('')
      setEditSession(null)
      setSessionAlert({
        variant: 'success',
        title: 'Session updated',
        message: `"${variables.input.title}" was saved successfully.`,
        confirmLabel: 'OK',
      })
    },
    onError: (error, variables) => {
      const title = variables?.input?.title
      const detailList = Array.isArray(error?.details)
        ? error.details.filter(Boolean)
        : []
      const detailText = detailList.length ? ` ${detailList.join('; ')}` : ''
      const reason = `${error.message || 'Please try again.'}${detailText}`
      setSessionAlert({
        variant: 'error',
        title: 'Could not update session',
        message: title ? `Failed to save "${title}". ${reason}` : reason,
        confirmLabel: 'Close',
      })
    },
  })

  const duplicateMutation = useMutation({
    mutationFn: ({ session }) =>
      duplicateSessionApi(accessToken, session.id, {
        host_id: user?.user_id,
        title: `${session.title} (Copy)`,
      }),
    onSuccess: (createdSession) => {
      queryClient.invalidateQueries({ queryKey: ['dashboard-sessions'] })
      queryClient.invalidateQueries({ queryKey: ['plan-usage'] })
      setDashboardError('')
      navigate(`/builder?session=${encodeURIComponent(createdSession?.session_id)}`)
    },
    onError: (error) => {
      setDashboardError(error.message || 'Unable to duplicate session')
    },
  })

  useEffect(() => {
    if (tourActive && tourStep?.action === 'open-create-session') {
      setCreateOpen(true)
    }
  }, [tourActive, tourStep?.action])

  useEffect(() => {
    const liveSessions = (sessionsQuery.data || []).filter((session) => session.status === 'live' && session.session_code)
    if (!liveSessions.length || !accessToken) return

    const clients = liveSessions.map((session) => {
      const client = createRealtimeClient('', {
        session: session.session_code,
        token: accessToken,
        role: 'host',
      })

      const unsubResponse = client.on(RealtimeEvent.RESPONSE_RECEIVED, (payload) => {
        setLiveSessionMetrics((prev) => {
          const existing = prev[session.session_id] || {}
          return {
            ...prev,
            [session.session_id]: {
              ...existing,
              // Fallback approximation until session_progress arrives.
              participants_count: Math.max(
                Number(existing.participants_count || 0),
                Number(payload?.results?.total_responses || 0),
              ),
            },
          }
        })
      })

      const unsubProgress = client.on('session_progress', (payload) => {
        setLiveSessionMetrics((prev) => ({
          ...prev,
          [session.session_id]: {
            participants_count: payload.participants_count ?? prev[session.session_id]?.participants_count ?? 0,
            completed_participants: payload.completed_participants ?? prev[session.session_id]?.completed_participants ?? 0,
            completion_progress: payload.completion_progress ?? prev[session.session_id]?.completion_progress ?? 0,
          },
        }))
      })

      const unsubSession = client.on('session_updated', (payload) => {
        if (payload?.status) {
          queryClient.setQueryData(['live-session', String(session.session_id)], (old) =>
            old ? { ...old, status: payload.status } : old,
          )
        }
        queryClient.invalidateQueries({ queryKey: ['dashboard-sessions'] })
      queryClient.invalidateQueries({ queryKey: ['plan-usage'] })
      })

      client.connect()
      return {
        client,
        cleanup: () => {
          unsubResponse()
          unsubProgress()
          unsubSession()
          client.disconnect()
        },
      }
    })

    return () => {
      clients.forEach(({ cleanup }) => cleanup())
    }
  }, [sessionsQuery.data, accessToken])

  const sessions = useMemo(() => {
    const departmentsById = new Map(departments.map((d) => [String(d.dept_id), d.name]))

    return (sessionsQuery.data || [])
      .filter((session) => session.status !== 'archived')
      .map((session) => {
        const display = STATUS_DISPLAY[session.status] || STATUS_DISPLAY.draft
        return {
          ...session,
          id: session.session_id,
          date: (session.created_at || '').slice(0, 10),
          statusKey: display.statusKey,
          statusLabel: display.statusLabel,
          participants:
            liveSessionMetrics[session.session_id]?.participants_count ??
            session.participants_count ??
            0,
          questionCount: Number(session.question_count ?? 0),
          progress:
            session.status === 'completed'
              ? 100
              : liveSessionMetrics[session.session_id]?.completion_progress ??
                session.completion_progress ??
                0,
          tags: ['Quiz'],
          department:
            departmentsById.get(String(session.dept_id)) || `Department ${session.dept_id}`,
        }
      })
  }, [sessionsQuery.data, departments, liveSessionMetrics])

  const filtered = useMemo(() => {
    return sessions
      .filter((s) => (tab === 'all' ? true : s.statusKey === tab))
      .filter((s) => (debouncedSearch ? s.title.toLowerCase().includes(debouncedSearch) : true))
      .filter((s) => {
        if (!fromDate && !toDate) return true
        const d = new Date(s.date).getTime()
        const from = fromDate ? new Date(fromDate).getTime() : -Infinity
        const to = toDate ? new Date(toDate).getTime() : Infinity
        return d >= from && d <= to
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  }, [sessions, tab, debouncedSearch, fromDate, toDate])

  const stats = useMemo(() => buildDashboardStats(sessions), [sessions])

  const handleAction = (action, session) => {
    if (action === 'delete') {
      if (!canManageSessions) return
      if (session.statusKey === 'live') return
      setDeleteConfirmSession(session)
      return
    }
    if (
      planLocked &&
      ['reset-responses', 'duplicate', 'edit-session', 'builder', 'launch', 'share'].includes(action)
    ) {
      showPlanLockedAlert()
      return
    }
    if (action === 'reset-responses') {
      if (!canManageSessions) return
      setResetConfirmSession(session)
      return
    }
    if (action === 'duplicate') {
      if (!canManageSessions) return
      duplicateMutation.mutate({ session })
      return
    }
    if (action === 'edit-session') {
      if (!canManageSessions) return
      const raw = (sessionsQuery.data || []).find(
        (s) => String(s.session_id) === String(session.id),
      )
      setEditSession(raw || session)
      setDashboardError('')
      return
    }
    if (action === 'builder') {
      if (!canBuilder) return
      navigate(`/builder?session=${encodeURIComponent(session.id)}`)
      return
    }
    if (action === 'analytics') {
      if (!canAnalytics) return
      navigate(`/analytics?session=${encodeURIComponent(session.id)}`)
      return
    }
    if (action === 'launch') {
      if (!canPresent) return
      if (session.statusKey === 'completed') return
      const goLive = () => navigate(`/live?session=${encodeURIComponent(session.id)}`)
      if (session.statusKey === 'draft') {
        if (!canManageSessions) return
        if (Number(session.questionCount ?? session.question_count ?? 0) <= 0) {
          setSessionAlert({
            variant: 'warning',
            title: 'Add questions first',
            message:
              'This session has no questions yet. Open the builder and add at least one question before launching.',
            confirmLabel: 'Got it',
          })
          return
        }
        transitionMutation.mutate(
          { sessionId: session.id, action: 'start' },
          {
            onSuccess: (updated) => {
              if (updated) {
                queryClient.setQueryData(['live-session', String(session.id)], (old) =>
                  old ? { ...old, ...updated, status: updated.status } : updated,
                )
              }
              goLive()
            },
            onError: (error) => {
              setSessionAlert({
                variant: 'error',
                title: 'Could not launch session',
                message: error?.message || 'Unable to launch this session. Please try again.',
                confirmLabel: 'Close',
              })
            },
          },
        )
        return
      }
      goLive()
      return
    }
    if (action === 'share') {
      if (!canPresent) return
      setShareInitialTab('link')
      setShareSession(session)
      return
    }
    alert(`${action.toUpperCase()}: ${session.title}`)
  }

  const handleCreate = (values) => {
    if (planLocked) {
      showPlanLockedAlert()
      return
    }
    if (!values.title) return

    const targetDeptId = isSuperAdmin
      ? departmentId
      : values.departmentId || departmentId || user?.dept_id

    if (!targetDeptId) {
      setSessionAlert({
        variant: 'error',
        title: 'Department required',
        message: isSuperAdmin
          ? 'Select a client and department in Host Workspace before creating a session.'
          : 'Select a department before creating a session.',
        confirmLabel: 'Close',
      })
      return
    }

    createMutation.mutate({
      deptId: targetDeptId,
      input: {
        host_id: user?.user_id,
        title: values.title,
        description: values.description || null,
        scheduled_date: values.scheduledDate || null,
        scheduled_time: values.scheduledTime || null,
        is_anonymous_default: values.joinRequirement === 'anonymous',
        show_results_to_participants: true,
        leaderboard_enabled: values.overallLeaderboard,
        participant_navigation_enabled: values.enableNavigation,
        random_question_order_enabled: values.enableNavigation && values.randomQuestionOrder,
        quiz_total_time_minutes:
          values.enableNavigation && values.quizTotalTimeEnabled
            ? Number(values.quizTotalTimeMinutes)
            : null,
        quiz_total_question_timers_enabled:
          values.enableNavigation &&
          values.quizTotalTimeEnabled &&
          Boolean(values.quizTotalQuestionTimersEnabled),
        quiz_total_time_synced:
          values.enableNavigation &&
          values.quizTotalTimeEnabled &&
          Boolean(values.quizTotalTimeSynced),
        join_type: values.joinRequirement || 'name',
        join_otp_required:
          values.joinRequirement === 'name_email' ||
          values.joinRequirement === 'name_mobile' ||
          values.joinRequirement === 'name_email_mobile'
            ? Boolean(values.joinOtpRequired)
            : false,
        join_allowlist_enabled:
          values.joinRequirement === 'name_email' ||
          values.joinRequirement === 'name_mobile' ||
          values.joinRequirement === 'name_email_mobile'
            ? Boolean(values.joinAllowlistEnabled)
            : false,
        join_allowlist:
          values.joinAllowlistEnabled &&
          (values.joinRequirement === 'name_email' ||
            values.joinRequirement === 'name_mobile' ||
            values.joinRequirement === 'name_email_mobile')
            ? values.joinAllowlist || null
            : null,
        customer_match_enabled: Boolean(values.customerMatchEnabled),
        customer_match_wc_code: values.customerMatchEnabled
          ? String(values.customerMatchWcCode || '').trim() || null
          : null,
        customer_match_zones: values.customerMatchEnabled
          ? Array.isArray(values.customerMatchZones) && values.customerMatchZones.length
            ? values.customerMatchZones
            : null
          : null,
        show_participant_count: Boolean(values.showParticipantCount),
        show_session_title: values.showSessionTitle !== false,
        show_app_logo: values.showAppLogo !== false,
        tab_switch_detection_enabled: Boolean(values.tabSwitchDetectionEnabled),
        tab_switch_block_after: values.tabSwitchDetectionEnabled
          ? Number(values.tabSwitchBlockAfter) || 3
          : null,
        certificate_enabled: Boolean(values.certificateEnabled),
        certificate_template_url: values.certificateEnabled
          ? values.certificateTemplateUrl || null
          : null,
        certificate_custom_font_url: values.certificateEnabled
          ? values.certificateCustomFontUrl || null
          : null,
        certificate_name_layout: values.certificateEnabled
          ? values.certificateNameLayout || null
          : null,
        certificate_download_enabled: false,
        single_device_join_enabled: true,
        auto_email_report_on_end: true,
        auto_end_enabled: Boolean(values.autoEndEnabled),
        auto_end_date: values.autoEndEnabled ? values.autoEndDate || null : null,
        auto_end_time: values.autoEndEnabled ? values.autoEndTime || null : null,
        logo_url: values.logoUrl || null,
        session_logo_placement: values.sessionLogoPlacement || 'both',
        waiting_screen_image_url: values.waitingScreenImageUrl || null,
        waiting_screen_media_type: values.waitingScreenImageUrl
          ? values.waitingScreenMediaType || 'image'
          : null,
        thanks_screen_image_url: values.thanksScreenImageUrl || null,
        participant_theme: values.participantTheme || 'default',
        participant_theme_custom: values.participantThemeCustom || null,
        present_theme_mode: values.presentThemeMode || 'mirror_participant',
        present_theme: values.presentTheme || 'default',
        present_theme_custom: values.presentThemeCustom || null,
        builder_mode: values.builderMode === 'advanced' ? 'advanced' : 'normal',
        questions_per_participant:
          values.builderMode === 'advanced' ? Number(values.questionsPerParticipant) || null : null,
        advanced_selection_mode:
          values.builderMode === 'advanced' && values.advancedSelectionMode === 'random_from_selected'
            ? 'random_from_selected'
            : 'random_all',
        // Only set on create when the form seeds defaults (advanced). Omit otherwise.
        ...(values.responseTimeScoreBands !== undefined
          ? { response_time_score_bands: values.responseTimeScoreBands ?? null }
          : {}),
        present_mode_settings: values.presentModeSettings || null,
      },
    })
  }

  const editSessionInitial = useMemo(() => {
    if (!editSession) return null
    const joinType = editSession.join_type || 'name'
    return {
      title: editSession.title ?? '',
      description: editSession.description ?? '',
      scheduledDate: toDateInputValue(editSession.scheduled_date),
      scheduledTime: toTimeInputValue(editSession.scheduled_time),
      departmentId: String(editSession.dept_id ?? ''),
      joinRequirement: joinType,
      joinOtpRequired:
        joinType === 'name_email' ||
        joinType === 'name_mobile' ||
        joinType === 'name_email_mobile'
          ? editSession.join_otp_required !== false
          : false,
      joinAllowlistEnabled: Boolean(editSession.join_allowlist_enabled),
      joinAllowlist: editSession.join_allowlist || null,
      customerMatchEnabled: Boolean(editSession.customer_match_enabled),
      customerMatchWcCode: editSession.customer_match_wc_code
        ? String(editSession.customer_match_wc_code)
        : '',
      customerMatchZones: Array.isArray(editSession.customer_match_zones)
        ? editSession.customer_match_zones
        : editSession.customer_match_zone
          ? [editSession.customer_match_zone]
          : [],
      enableNavigation: Boolean(editSession.participant_navigation_enabled),
      randomQuestionOrder: Boolean(editSession.random_question_order_enabled),
      quizTotalTimeEnabled:
        editSession.quiz_total_time_minutes != null &&
        Number(editSession.quiz_total_time_minutes) > 0,
      quizTotalTimeMinutes: Number(editSession.quiz_total_time_minutes) || 30,
      quizTotalQuestionTimersEnabled: Boolean(
        editSession.quiz_total_question_timers_enabled,
      ),
      quizTotalTimeSynced: Boolean(editSession.quiz_total_time_synced),
      overallLeaderboard: Boolean(editSession.leaderboard_enabled),
      tabSwitchDetectionEnabled: Boolean(editSession.tab_switch_detection_enabled),
      tabSwitchBlockAfter: Number(editSession.tab_switch_block_after) || 3,
      certificateEnabled: Boolean(editSession.certificate_enabled),
      certificateTemplateUrl: editSession.certificate_template_url || '',
      certificateCustomFontUrl: editSession.certificate_custom_font_url || '',
      certificateNameLayout: editSession.certificate_name_layout || null,
      showParticipantCount: Boolean(editSession.show_participant_count),
      showSessionTitle: editSession.show_session_title !== false,
      showAppLogo: editSession.show_app_logo !== false,
      autoEndEnabled: Boolean(editSession.auto_end_enabled),
      autoEndDate: toDateInputValue(editSession.auto_end_date),
      autoEndTime: toTimeInputValue(editSession.auto_end_time),
      timezone: editSession.timezone || undefined,
      logoUrl: editSession.logo_url || '',
      sessionLogoPlacement: editSession.session_logo_placement || 'both',
      waitingScreenImageUrl: editSession.waiting_screen_image_url || '',
      waitingScreenMediaType: editSession.waiting_screen_image_url
        ? editSession.waiting_screen_media_type || 'image'
        : null,
      thanksScreenImageUrl: editSession.thanks_screen_image_url || '',
      participantTheme: editSession.participant_theme || 'default',
      participantThemeCustom: editSession.participant_theme_custom || null,
      presentThemeMode: editSession.present_theme_mode || 'mirror_participant',
      presentTheme: editSession.present_theme || 'default',
      presentThemeCustom: editSession.present_theme_custom || null,
      builderMode: editSession.builder_mode === 'advanced' ? 'advanced' : 'normal',
      questionsPerParticipant: Number(editSession.questions_per_participant) || 10,
      advancedSelectionMode:
        editSession.advanced_selection_mode === 'random_from_selected'
          ? 'random_from_selected'
          : 'random_all',
      presentModeSettings: editSession.present_mode_settings || undefined,
    }
  }, [editSession])

  const editSessionLiveSettingsOnly = useMemo(() => {
    if (!editSession) return false
    const status = editSession.status
    return status !== 'draft'
  }, [editSession])

  const editDepartmentLabel = useMemo(() => {
    if (!editSession) return ''
    return (
      departments.find((d) => String(d.dept_id) === String(editSession.dept_id))?.name ||
      editSession.department ||
      `Department ${editSession.dept_id}`
    )
  }, [editSession, departments])

  const createDepartmentLabel = useMemo(() => {
    const activeDepartmentId = String(departmentId || user?.dept_id || '')
    if (!activeDepartmentId) return '—'
    return (
      departments.find((d) => String(d.dept_id) === activeDepartmentId)?.name ||
      `Department ${activeDepartmentId}`
    )
  }, [departmentId, departments, user?.dept_id])

  const createClientLabel = useMemo(() => {
    if (!isSuperAdmin) return ''
    if (client) return client
    return clientId ? `Client ${clientId}` : '—'
  }, [isSuperAdmin, client, clientId])

  const handleUpdate = (values) => {
    if (!editSession || !values.title) return

    const sessionId = editSession.session_id ?? editSession.id
    const payload = {
      title: values.title,
      leaderboard_enabled: values.overallLeaderboard,
      logo_url: values.logoUrl || null,
      session_logo_placement: values.sessionLogoPlacement || 'both',
      waiting_screen_image_url: values.waitingScreenImageUrl || null,
      waiting_screen_media_type: values.waitingScreenImageUrl
        ? values.waitingScreenMediaType || 'image'
        : null,
      thanks_screen_image_url: values.thanksScreenImageUrl || null,
      participant_theme: values.participantTheme || 'default',
      participant_theme_custom: values.participantThemeCustom || null,
      present_theme_mode: values.presentThemeMode || 'mirror_participant',
      present_theme: values.presentTheme || 'default',
      present_theme_custom: values.presentThemeCustom || null,
      present_mode_settings: values.presentModeSettings || null,
      // Live-editable participant display flags (backend liveSettingsOnly).
      show_session_title: values.showSessionTitle !== false,
      show_app_logo: values.showAppLogo !== false,
      tab_switch_detection_enabled: Boolean(values.tabSwitchDetectionEnabled),
      tab_switch_block_after: values.tabSwitchDetectionEnabled
        ? Number(values.tabSwitchBlockAfter) || 3
        : null,
      single_device_join_enabled: true,
      auto_email_report_on_end: true,
    }

    if (!editSessionLiveSettingsOnly) {
      Object.assign(payload, {
        description: values.description || null,
        certificate_enabled: Boolean(values.certificateEnabled),
        certificate_template_url: values.certificateEnabled
          ? values.certificateTemplateUrl || null
          : null,
        certificate_custom_font_url: values.certificateEnabled
          ? values.certificateCustomFontUrl || null
          : null,
        certificate_name_layout: values.certificateEnabled
          ? values.certificateNameLayout || null
          : null,
        scheduled_date: values.scheduledDate || null,
        scheduled_time: values.scheduledTime || null,
        show_results_to_participants: true,
        participant_navigation_enabled: values.enableNavigation,
        random_question_order_enabled: values.enableNavigation && values.randomQuestionOrder,
        quiz_total_time_minutes:
          values.enableNavigation && values.quizTotalTimeEnabled
            ? Number(values.quizTotalTimeMinutes)
            : null,
        quiz_total_question_timers_enabled:
          values.enableNavigation &&
          values.quizTotalTimeEnabled &&
          Boolean(values.quizTotalQuestionTimersEnabled),
        quiz_total_time_synced:
          values.enableNavigation &&
          values.quizTotalTimeEnabled &&
          Boolean(values.quizTotalTimeSynced),
        join_type: values.joinRequirement || 'name',
        join_otp_required:
          values.joinRequirement === 'name_email' ||
          values.joinRequirement === 'name_mobile' ||
          values.joinRequirement === 'name_email_mobile'
            ? Boolean(values.joinOtpRequired)
            : false,
        join_allowlist_enabled:
          values.joinRequirement === 'name_email' ||
          values.joinRequirement === 'name_mobile' ||
          values.joinRequirement === 'name_email_mobile'
            ? Boolean(values.joinAllowlistEnabled)
            : false,
        join_allowlist:
          values.joinAllowlistEnabled &&
          (values.joinRequirement === 'name_email' ||
            values.joinRequirement === 'name_mobile' ||
            values.joinRequirement === 'name_email_mobile')
            ? values.joinAllowlist || null
            : null,
        customer_match_enabled: Boolean(values.customerMatchEnabled),
        customer_match_wc_code: values.customerMatchEnabled
          ? String(values.customerMatchWcCode || '').trim() || null
          : null,
        customer_match_zones: values.customerMatchEnabled
          ? Array.isArray(values.customerMatchZones) && values.customerMatchZones.length
            ? values.customerMatchZones
            : null
          : null,
        show_participant_count: Boolean(values.showParticipantCount),
        auto_end_enabled: Boolean(values.autoEndEnabled),
        auto_end_date: values.autoEndEnabled ? values.autoEndDate || null : null,
        auto_end_time: values.autoEndEnabled ? values.autoEndTime || null : null,
        builder_mode: values.builderMode === 'advanced' ? 'advanced' : 'normal',
        questions_per_participant:
          values.builderMode === 'advanced' ? Number(values.questionsPerParticipant) || null : null,
        advanced_selection_mode:
          values.builderMode === 'advanced' && values.advancedSelectionMode === 'random_from_selected'
            ? 'random_from_selected'
            : 'random_all',
        // Omit bands on edit — builder owns them; sending null/defaults would wipe them.
      })
    }

    updateMutation.mutate({ sessionId, input: payload })
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div data-tour="dashboard-overview">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-navy-700">Admin Dashboard</p>
          <h2 className="mt-1 text-2xl font-bold text-navy-900">Sessions overview</h2>
        </div>

        {canManageSessions ? (
          <button
            type="button"
            data-tour="create-session"
            disabled={planLocked}
            title={planLocked ? 'No active plan — renew to create sessions' : undefined}
            onClick={() => {
              if (planLocked) {
                showPlanLockedAlert()
                return
              }
              setCreateOpen(true)
            }}
            className="inline-flex items-center gap-2 rounded-2xl bg-linear-to-r from-navy-900 via-navy-700 to-navy-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-900/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Plus className="size-4" />
            New Session
          </button>
        ) : null}
      </div>

      {!skipsPlanLock(user) && planLocked ? (
        <PlanExpiredBanner usage={planUsage} />
      ) : null}

      {!skipsPlanLock(user) && planExpiringSoon ? (
        <PlanExpiringSoonBanner usage={planUsage} showViewPlan />
      ) : null}

      {/* Plan usage card on dashboard — re-enable when we want the "Your plan" summary here again.
      {!skipsPlanLock(user) && planUsage ? (
        <PlanUsageCard usage={planUsage} compact />
      ) : null}
      */}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total sessions (this month)"
          value={String(stats.totalSessions)}
          trendLabel={formatTrendLabel(stats.sessionsTrendPercent)}
          sparkline={stats.sessionSparkline}
          accent="navy"
        />
        <StatCard
          label="Total participants"
          value={stats.totalParticipants.toLocaleString()}
          trendLabel={formatTrendLabel(stats.participantsTrendPercent)}
          sparkline={stats.participantSparkline}
          accent="blue"
        />
        <StatCard
          label="Avg completion rate"
          value={`${stats.avgCompletionRate}%`}
          trendLabel="Across live and completed sessions"
          sparkline={stats.completionSparkline}
          accent="indigo"
        />
        <StatCard
          label="Active sessions right now"
          value={String(stats.activeSessions)}
          trendLabel="Real-time live count"
          sparkline={stats.liveSparkline}
          accent="cyan"
          pulse={stats.activeSessions > 0}
        />
      </div>

      <DashboardChartsPanel sessions={sessions} isLoading={sessionsQuery.isLoading} />

      {dashboardError ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {dashboardError}
        </div>
      ) : null}

      <div className="rounded-2xl border border-blue-200/70 bg-white/70 p-4 shadow-sm shadow-blue-900/5 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs items={tabItems} active={tab} onChange={setTab} />

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search sessions..."
                className="h-10 w-64 rounded-xl border border-blue-200/70 bg-white/90 pl-9 pr-3 text-sm text-slate-700 shadow-sm shadow-blue-900/5 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-500/15"
              />
            </div>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-10 rounded-xl border border-blue-200/70 bg-white/90 px-3 text-sm text-slate-700 shadow-sm shadow-blue-900/5 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-500/15"
              aria-label="From date"
            />
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-10 rounded-xl border border-blue-200/70 bg-white/90 px-3 text-sm text-slate-700 shadow-sm shadow-blue-900/5 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-500/15"
              aria-label="To date"
            />         
          </div>
        </div>
      </div>

      {sessionsQuery.isLoading ? (
        <div className="rounded-2xl border border-blue-200/70 bg-white/70 p-8 text-center text-slate-600">
          Loading sessions...
        </div>
      ) : null}

      {sessionsQuery.error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center text-red-700">
          {sessionsQuery.error.message || 'Failed to load sessions'}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {filtered.map((session) => (
          <SessionCard
            key={session.id}
            session={session}
            onAction={handleAction}
            planLocked={planLocked}
            canSessions={canManageSessions}
            canBuilder={canBuilder}
            canPresent={canPresent}
            canAnalytics={canAnalytics}
          />
        ))}
        {!filtered.length && !sessionsQuery.isLoading && !sessionsQuery.error ? (
          <div className="rounded-2xl border border-dashed border-blue-300 bg-white/70 p-10 text-center text-slate-600 shadow-sm lg:col-span-2">
            {sessions.length === 0 ? 'No sessions found.' : 'No sessions found for these filters.'}
          </div>
        ) : null}
      </div>

      <SessionFormModal
        open={createOpen}
        modalTitle="New Session"
        mode="create"
        departments={departments}
        allowDepartmentSelection={canSelectDepartmentOnCreate}
        defaultDepartmentId={departmentId}
        departmentLabel={createDepartmentLabel}
        workspaceClientLabel={isSuperAdmin ? createClientLabel : ''}
        useWorkspaceDepartment={isSuperAdmin}
        hideDepartment={hideDepartmentForHost}
        onClose={() => {
          if (tourActive && tourStep?.action === 'open-create-session') return
          setCreateOpen(false)
        }}
        onSubmit={handleCreate}
        isSubmitting={createMutation.isPending}
      />

      {editSession ? (
        <SessionFormModal
          key={`edit-${editSession.session_id ?? editSession.id}`}
          open
          modalTitle="Edit Session"
          mode="edit"
          departments={departments}
          defaultDepartmentId={departmentId}
          initialValues={editSessionInitial ?? {}}
          liveSettingsOnly={editSessionLiveSettingsOnly}
          departmentLabel={editDepartmentLabel}
          hideDepartment={hideDepartmentForHost}
          onClose={() => setEditSession(null)}
          onSubmit={handleUpdate}
          isSubmitting={updateMutation.isPending}
        />
      ) : null}

      <Modal
        open={Boolean(shareSession)}
        title="Share Session"
        onClose={() => {
          setShareSession(null)
          setShareInitialTab('link')
        }}
      >
        {shareSession && (
          <ShareSessionPanel
            key={`${shareSession.session_id || shareSession.id}-${shareInitialTab}`}
            session={shareSession}
            accessToken={accessToken}
            sessionDbId={shareSession.session_id || shareSession.id}
            initialTab={shareInitialTab}
          />
        )}
      </Modal>

      <Modal
        open={Boolean(deleteConfirmSession)}
        title="Delete session?"
        onClose={() => {
          if (!archiveMutation.isPending) setDeleteConfirmSession(null)
        }}
      >
        <p className="text-sm leading-relaxed text-slate-600">
          Are you sure you want to delete{' '}
          <span className="font-semibold text-navy-900">
            {deleteConfirmSession?.title || 'this session'}
          </span>
          ? This cannot be undone.
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={archiveMutation.isPending}
            onClick={() => setDeleteConfirmSession(null)}
            className="h-11 rounded-2xl border border-blue-200/70 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-blue-50 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={archiveMutation.isPending}
            onClick={() => {
              if (!deleteConfirmSession) return
              archiveMutation.mutate({
                sessionId: deleteConfirmSession.id,
                title: deleteConfirmSession.title,
              })
            }}
            className="h-11 rounded-2xl border border-red-200 bg-red-600 px-4 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
          >
            {archiveMutation.isPending ? 'Deleting…' : 'Delete session'}
          </button>
        </div>
      </Modal>

      <Modal
        open={Boolean(resetConfirmSession)}
        title="Reset responses?"
        onClose={() => {
          if (!resetResponsesMutation.isPending) setResetConfirmSession(null)
        }}
      >
        <p className="text-sm leading-relaxed text-slate-600">
          Clear all participant responses for{' '}
          <span className="font-semibold text-navy-900">
            {resetConfirmSession?.title || 'this session'}
          </span>
          ? Participants will also be removed so they can join again. Question content is kept, but
          Activate / Deactivate and reveal state are cleared. The session moves back to Draft.
        </p>
        {resetConfirmSession?.statusKey === 'live' ||
        resetConfirmSession?.status === 'live' ||
        resetConfirmSession?.status === 'paused' ? (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            This session is currently{' '}
            {String(resetConfirmSession.status || 'live').toLowerCase()}. Connected participants
            will be disconnected and the session will return to Draft.
          </p>
        ) : (
          <p className="mt-3 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-navy-800">
            The session will be moved to Draft so you can edit and launch it again.
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={resetResponsesMutation.isPending}
            onClick={() => setResetConfirmSession(null)}
            className="h-11 rounded-2xl border border-blue-200/70 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-blue-50 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={resetResponsesMutation.isPending}
            onClick={() => {
              if (!resetConfirmSession) return
              resetResponsesMutation.mutate({
                sessionId: resetConfirmSession.id,
                title: resetConfirmSession.title,
              })
            }}
            className="h-11 rounded-2xl border border-amber-200 bg-amber-600 px-4 text-sm font-semibold text-white transition hover:bg-amber-700 disabled:opacity-60"
          >
            {resetResponsesMutation.isPending ? 'Resetting…' : 'Reset responses'}
          </button>
        </div>
      </Modal>

      <HostAlertModal
        open={Boolean(sessionAlert)}
        variant={sessionAlert?.variant ?? 'success'}
        title={sessionAlert?.title ?? ''}
        message={sessionAlert?.message ?? ''}
        confirmLabel={sessionAlert?.confirmLabel ?? 'OK'}
        onClose={() => setSessionAlert(null)}
      />

      <PlanExpiredModal
        open={planExpiryModalOpen}
        usage={planUsage}
        onClose={() => setPlanExpiryModalOpen(false)}
      />

      <PlanExpiringSoonModal
        open={planExpiringSoonModalOpen}
        usage={planUsage}
        onClose={() => setPlanExpiringSoonModalOpen(false)}
      />
    </section>
  )
}

export default DashboardPage

