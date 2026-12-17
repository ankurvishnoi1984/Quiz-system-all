const { successResponse, errorResponse } = require("../utils/response");
const {
  listDepartmentSessions,
  createSession,
  duplicateSession,
  getSessionById,
  updateSession,
  archiveSession,
  resetSessionResponses,
  transitionSessionStatus,
  getSessionByCode,
  getSessionJoinBlockInfo,
  joinSession,
  listSessionParticipants,
  getSessionQr,
  pingHostSessionActivity
} = require("../services/session.service");
const {
  validateCreateSessionPayload,
  validateUpdateSessionPayload,
  validateJoinSessionPayload,
  validateMintJoinIdentityTokenPayload
} = require("../validators/session.validator");
const {
  notifySessionUpdate,
  notifySessionSettings,
  notifyLeaderboard,
  notifyQuestionChange,
  notifyAllQuestionsSubmissionsClosed,
  notifyQuestionLeaderboardVisibility,
  closeAllSessionConnections,
  terminateSessionRealtime,
  countLiveUniqueParticipantsForSessionCode,
  getLiveUniqueParticipantIdsForSessionCode
} = require("../services/websocket.service");
const {
  buildSessionLeaderboard,
  resolveSessionLeaderboardScope
} = require("../services/response.service");
const { resolveLeaderboardTopN } = require("../utils/leaderboardTopN");
const { isSessionJoinOtpRequired } = require("../services/otp.service");
const { isMobileOtpEnabled } = require("../config/auth-features");
const { logCaughtError, logEvent } = require("../services/error-log.service");
const { participantEventsTotal } = require("../config/metrics");
const {
  activateAllQuestionsForSession,
  activateAdvancedAssignmentSlot,
  deactivateAdvancedAssignmentSlot,
  closeAllQuestionSubmissionsForSession
} = require("../services/question.service");
const { getSessionSummaryReport, getSessionQuestionsReport, getSessionParticipantsReport, getSessionQaReport } = require("../services/session-report.service");
const { Session, Participant } = require("../models");
const { getFrontendPublicUrl } = require("../config/publicAppUrl");
const { isSessionRandomQuestionOrderEnabled } = require("../utils/sessionFlags");
const {
  createPresentViewLink,
  buildEmbedLinkPayload,
  setPresentSlideIndex,
  getPresentSlideIndexForHost
} = require("../services/present-view.service");

function sessionWithLiveParticipantCount(session) {
  if (!session) return session;
  const plain = typeof session.toJSON === "function" ? session.toJSON() : { ...session };
  const liveIds = getLiveUniqueParticipantIdsForSessionCode(plain.session_code);
  plain.live_participant_ids = liveIds;
  plain.live_participants_count =
    liveIds.length || countLiveUniqueParticipantsForSessionCode(plain.session_code);
  return plain;
}

async function listByDepartment(req, res) {
  try {
    const sessions = await listDepartmentSessions({
      deptId: Number(req.params.deptId),
      status: req.query.status,
      user: req.user
    });
    return successResponse(res, { sessions }, "Sessions fetched", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function createForDepartment(req, res) {
  try {
    const payload = {
      ...req.body,
      timezone: req.body?.timezone || req.user?.timezone
    };
    const errors = validateCreateSessionPayload(payload);
    if (errors.length > 0) {
      return errorResponse(res, "Validation failed", 400, errors);
    }

    const session = await createSession({
      deptId: Number(req.params.deptId),
      input: payload,
      user: req.user
    });
    return successResponse(res, { session }, "Session created successfully", 201);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function detail(req, res) {
  try {
    const session = await getSessionById({
      sessionId: Number(req.params.sessionId),
      user: req.user
    });
    const plain = sessionWithLiveParticipantCount(session);
    const sessionId = Number(plain.session_id);
    if (Number.isFinite(sessionId)) {
      plain.participants_count = await Participant.count({
        where: { session_id: sessionId }
      });
    }
    return successResponse(
      res,
      { session: plain },
      "Session fetched",
      200
    );
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function listParticipants(req, res) {
  try {
    const participants = await listSessionParticipants({
      sessionId: Number(req.params.sessionId),
      user: req.user
    });
    return successResponse(res, { participants }, "Participants fetched", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function listQuestionAssignments(req, res) {
  try {
    const sessionId = Number(req.params.sessionId);
    const session = await getSessionById({ sessionId, user: req.user });
    const { listSessionQuestionAssignments } = require("../services/advanced-assignment.service");
    const assignments = await listSessionQuestionAssignments(sessionId);
    return successResponse(
      res,
      {
        builder_mode: session.builder_mode || "normal",
        questions_per_participant: session.questions_per_participant ?? null,
        assignments
      },
      "Question assignments fetched",
      200
    );
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function update(req, res) {
  try {
    const existing = await Session.findByPk(Number(req.params.sessionId), {
      attributes: ["session_id", "timezone"]
    });
    const payload = {
      ...req.body,
      timezone: req.body?.timezone || existing?.timezone || req.user?.timezone
    };
    const errors = validateUpdateSessionPayload(payload);
    if (errors.length > 0) {
      return errorResponse(res, "Validation failed", 400, errors);
    }

    const session = await updateSession({
      sessionId: Number(req.params.sessionId),
      input: payload,
      user: req.user
    });
    if (session.session_code) {
      const joinBlock = await getSessionJoinBlockInfo(session);
      notifySessionSettings(session.session_code, {
        leaderboard_enabled: session.leaderboard_enabled,
        current_rankings_enabled: session.current_rankings_enabled,
        leaderboard_top_n: resolveLeaderboardTopN(session),
        survey_results_enabled: session.survey_results_enabled,
        show_participant_count: session.show_participant_count,
        show_session_title: session.show_session_title !== false,
        show_app_logo: session.show_app_logo !== false,
        show_question_leaderboard: session.show_question_leaderboard,
        participant_navigation_enabled: session.participant_navigation_enabled !== false,
        quiz_total_time_minutes: session.quiz_total_time_minutes ?? null,
        quiz_total_question_timers_enabled: Boolean(
          session.quiz_total_question_timers_enabled
        ),
        quiz_total_time_synced: Boolean(session.quiz_total_time_synced),
        random_question_order_enabled: isSessionRandomQuestionOrderEnabled(session),
        allow_late_join: Boolean(session.allow_late_join),
        join_locked: Boolean(session.join_locked),
        tab_switch_detection_enabled: Boolean(session.tab_switch_detection_enabled),
        tab_switch_block_after: session.tab_switch_block_after ?? null,
        single_device_join_enabled: Boolean(session.single_device_join_enabled),
        auto_email_report_on_end: session.auto_email_report_on_end !== false,
        certificate_enabled: Boolean(session.certificate_enabled),
        certificate_download_enabled: Boolean(session.certificate_download_enabled),
        join_blocked: Boolean(joinBlock.blocked),
        join_blocked_message: joinBlock.message || null,
        join_blocked_reason: joinBlock.reason || null,
        present_mode_settings: session.present_mode_settings ?? null,
        participant_theme: session.participant_theme || "default",
        participant_theme_custom: session.participant_theme_custom ?? null,
        present_theme_mode: session.present_theme_mode || "mirror_participant",
        present_theme: session.present_theme || "default",
        present_theme_custom: session.present_theme_custom ?? null,
        logo_url: session.logo_url || null,
        session_logo_placement: session.session_logo_placement || "both",
        show_app_logo: session.show_app_logo !== false
      });
      const rankingsVisible =
        Boolean(session.leaderboard_enabled) || Boolean(session.current_rankings_enabled);
      const shouldRefreshLeaderboard =
        rankingsVisible &&
        (req.body.leaderboard_enabled === true ||
          req.body.current_rankings_enabled === true ||
          req.body.leaderboard_top_n !== undefined);
      if (shouldRefreshLeaderboard) {
        const leaderboard = await buildSessionLeaderboard(
          session.session_id,
          resolveLeaderboardTopN(session),
          {
            scope: resolveSessionLeaderboardScope(session)
          }
        );
        notifyLeaderboard(session.session_code, { leaderboard });
      }
    }
    return successResponse(res, { session }, "Session updated", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function remove(req, res) {
  try {
    const session = await archiveSession({
      sessionId: Number(req.params.sessionId),
      user: req.user
    });
    if (session?.session_code) {
      try {
        terminateSessionRealtime(session, { status: "archived" });
      } catch (notifyErr) {
        console.warn("[session] archive realtime terminate failed:", notifyErr.message);
        logCaughtError(notifyErr, {
          source: "websocket",
          level: "warn",
          code: "session_archive_realtime_terminate",
          message: `archive realtime terminate failed: ${notifyErr.message}`
        });
      }
    }
    return successResponse(res, { session }, "Session archived", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

function buildClearedQuestionChangePayload(question) {
  return {
    question_id: question.question_id,
    is_live: false,
    live_activated_at: null,
    time_limit_seconds: question.time_limit_seconds ?? null,
    submissions_closed: false,
    open_for_reattempt: false,
    answer_revealed: false,
    show_leaderboard: false
  };
}

function notifyClearedQuestionHostState(sessionCode, clearedQuestions = []) {
  for (const question of clearedQuestions) {
    notifyQuestionChange(sessionCode, buildClearedQuestionChangePayload(question));
  }
}

async function resetResponses(req, res) {
  try {
    const result = await resetSessionResponses({
      sessionId: Number(req.params.sessionId),
      user: req.user
    });

    const session = await Session.findByPk(result.session_id);
    if (session?.session_code) {
      notifyClearedQuestionHostState(session.session_code, result.cleared_questions);
      notifySessionUpdate(session.session_code, session.status, {
        started_at: null,
        quiz_reset: true
      });
      if (result.was_active) {
        closeAllSessionConnections(session.session_code, { reason: "session_reset" });
      }
      if (session.leaderboard_enabled || session.current_rankings_enabled) {
        const { resolveSessionLeaderboardScope } = require("../services/response.service");
        buildSessionLeaderboard(session.session_id, resolveLeaderboardTopN(session), {
          scope: resolveSessionLeaderboardScope(session)
        })
          .then((leaderboard) => notifyLeaderboard(session.session_code, { leaderboard }))
          .catch((err) => {
            logCaughtError(err, {
              source: "websocket",
              level: "warn",
              code: "session_reset_leaderboard_notify",
              message: `resetResponses leaderboard notify failed: ${err.message}`
            });
          });
      }
    }

    return successResponse(
      res,
      result,
      "Session responses and participants were cleared",
      200
    );
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

function lifecycleAction(action) {
  const actionMessage = {
    start: "started",
    pause: "paused",
    resume: "resumed",
    end: "ended"
  };

  return async (req, res) => {
    try {
      const session = await transitionSessionStatus({
        sessionId: Number(req.params.sessionId),
        user: req.user,
        action
      });
      if (session?.session_code) {
        (async () => {
          const extra = {};
          notifySessionUpdate(session.session_code, session.status, extra);
          if (action === "end") {
            notifyClearedQuestionHostState(session.session_code, session.clearedQuestions);
            notifySessionSettings(session.session_code, {
              leaderboard_enabled: session.leaderboard_enabled,
              current_rankings_enabled: session.current_rankings_enabled,
              leaderboard_top_n: resolveLeaderboardTopN(session),
              survey_results_enabled: session.survey_results_enabled,
              show_participant_count: session.show_participant_count,
              show_session_title: session.show_session_title !== false,
              show_app_logo: session.show_app_logo !== false,
              show_question_leaderboard: session.show_question_leaderboard,
              participant_navigation_enabled: session.participant_navigation_enabled !== false,
              quiz_total_time_minutes: session.quiz_total_time_minutes ?? null,
              quiz_total_question_timers_enabled: Boolean(
                session.quiz_total_question_timers_enabled
              ),
              quiz_total_time_synced: Boolean(session.quiz_total_time_synced),
              random_question_order_enabled: isSessionRandomQuestionOrderEnabled(session),
              allow_late_join: Boolean(session.allow_late_join)
            });
            for (const questionId of session.hiddenQuestionResultIds || []) {
              notifyQuestionLeaderboardVisibility(session.session_code, questionId, false);
            }
            closeAllSessionConnections(session.session_code, { reason: "session_ended" });
          }
        })().catch((err) => {
          logCaughtError(err, {
            source: "websocket",
            level: "warn",
            code: "session_lifecycle_realtime_notify",
            message: `session lifecycle realtime notify failed (${action}): ${err.message}`,
            extra: { action, session_id: session.session_id }
          });
        });
      }
      return successResponse(
        res,
        { session },
        `Session ${actionMessage[action]} successfully`,
        200
      );
    } catch (err) {
      return errorResponse(res, err.message, err.statusCode || 500);
    }
  };
}

async function pingActivity(req, res) {
  try {
    const session = await pingHostSessionActivity({
      sessionId: Number(req.params.sessionId),
      user: req.user
    });
    return successResponse(
      res,
      { last_activity_at: session.last_activity_at },
      "Session activity recorded",
      200
    );
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function lookupByCode(req, res) {
  try {
    const session = await getSessionByCode(req.params.code);
    const joinBlock = await getSessionJoinBlockInfo(session);
    const showParticipantCount = Boolean(session.show_participant_count);
    let liveParticipantsCount = null;
    if (showParticipantCount) {
      liveParticipantsCount = countLiveUniqueParticipantsForSessionCode(session.session_code);
    }
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.set("Pragma", "no-cache");
    res.set("Expires", "0");
    return successResponse(
      res,
      {
        session: {
          session_id: session.session_id,
          dept_id: session.dept_id,
          title: session.title,
          status: session.status,
          session_code: session.session_code,
          scheduled_date: session.scheduled_date || null,
          scheduled_time: session.scheduled_time || null,
          department: session.department,
          join_type: session.join_type,
          join_otp_required: isSessionJoinOtpRequired(session),
          mobile_otp_enabled: isMobileOtpEnabled(),
          customer_match_enabled: Boolean(session.customer_match_enabled),
          logo_url: session.logo_url || null,
          session_logo_placement: session.session_logo_placement || "both",
          waiting_screen_image_url: session.waiting_screen_image_url || null,
          waiting_screen_media_type: session.waiting_screen_image_url
            ? session.waiting_screen_media_type || "image"
            : null,
          thanks_screen_image_url: session.thanks_screen_image_url || null,
          leaderboard_enabled: Boolean(session.leaderboard_enabled),
          current_rankings_enabled: Boolean(session.current_rankings_enabled),
          leaderboard_top_n: resolveLeaderboardTopN(session),
          survey_results_enabled: Boolean(session.survey_results_enabled),
          show_participant_count: showParticipantCount,
          show_session_title: session.show_session_title !== false,
          show_app_logo: session.show_app_logo !== false,
          // Participant join page shows currently connected people only (not join history).
          live_participants_count: showParticipantCount ? liveParticipantsCount : null,
          participants_count: showParticipantCount ? liveParticipantsCount : null,
          show_question_leaderboard: Boolean(session.show_question_leaderboard),
          participant_navigation_enabled: session.participant_navigation_enabled !== false,
          quiz_total_time_minutes: session.quiz_total_time_minutes ?? null,
          quiz_total_question_timers_enabled: Boolean(
            session.quiz_total_question_timers_enabled
          ),
          quiz_total_time_synced: Boolean(session.quiz_total_time_synced),
          random_question_order_enabled: isSessionRandomQuestionOrderEnabled(session),
          builder_mode: session.builder_mode || "normal",
          advanced_active_slot: session.advanced_active_slot ?? null,
          questions_per_participant: session.questions_per_participant ?? null,
          participant_theme: session.participant_theme || "default",
          participant_theme_custom: session.participant_theme_custom ?? null,
          present_mode_settings: session.present_mode_settings ?? null,
          present_theme_mode: session.present_theme_mode || "mirror_participant",
          present_theme: session.present_theme || "default",
          present_theme_custom: session.present_theme_custom ?? null,
          allow_late_join: Boolean(session.allow_late_join),
          join_locked: Boolean(session.join_locked),
          tab_switch_detection_enabled: Boolean(session.tab_switch_detection_enabled),
          tab_switch_block_after: session.tab_switch_block_after ?? null,
          single_device_join_enabled: Boolean(session.single_device_join_enabled),
          auto_email_report_on_end: session.auto_email_report_on_end !== false,
          certificate_enabled: Boolean(session.certificate_enabled),
          certificate_download_enabled: Boolean(session.certificate_download_enabled),
          last_activity_at: session.last_activity_at || null,
          started_at: session.started_at || null,
          join_blocked: Boolean(joinBlock.blocked),
          join_blocked_message: joinBlock.message || null,
          join_blocked_reason: joinBlock.reason || null
        }
      },
      "Session found",
      200
    );
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function joinByCode(req, res) {
  try {
    const errors = validateJoinSessionPayload(req.body);
    if (errors.length > 0) {
      return errorResponse(res, "Validation failed", 400, errors);
    }

    const { extractRequestIp } = require("../utils/ip");
    const result = await joinSession({
      code: req.params.code,
      payload: req.body || {},
      ipAddress: extractRequestIp(req)
    });
    return successResponse(
      res,
      {
        participant: result.participant,
        participant_token: result.token,
        participant_refresh_token: result.refresh_token,
        is_returning: Boolean(result.is_returning),
        session_state: result.session_state ?? null
      },
      "Joined session successfully",
      200
    );
  } catch (err) {
    try {
      participantEventsTotal.inc({ event: "participant_join_rejected" });
      logEvent({
        event: "participant_join_rejected",
        source: "api",
        level: "warn",
        message: err.message || "participant_join_rejected",
        code: "participant_join_rejected",
        extra: {
          session_code: req.params.code || null,
          reason: err.message || null,
          status_code: err.statusCode || 500
        }
      });
    } catch (_) {
      /* ignore */
    }
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function sendJoinOtp(req, res) {
  try {
    const { sendSessionJoinOtp } = require("../services/otp.service");
    const body = req.body || {};
    const result = await sendSessionJoinOtp({
      code: req.params.code,
      nickname: body.nickname,
      email: body.email,
      mobile: body.mobile,
      channel: body.channel
    });
    return successResponse(res, result, "Verification code sent", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function verifyJoinOtp(req, res) {
  try {
    const { verifySessionJoinOtp } = require("../services/otp.service");
    const body = req.body || {};
    const result = await verifySessionJoinOtp({
      code: req.params.code,
      nickname: body.nickname,
      email: body.email,
      mobile: body.mobile,
      channel: body.channel,
      otp_code: body.code ?? body.otp_code
    });
    return successResponse(res, result, "Verification successful", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function duplicate(req, res) {
  try {
    const sessionId = Number(req.params.sessionId);
    if (Number.isNaN(sessionId)) {
      return errorResponse(res, "sessionId must be a number", 400);
    }
    const session = await duplicateSession({
      sourceSessionId: sessionId,
      user: req.user,
      input: req.body || {}
    });
    return successResponse(res, { session }, "Session duplicated successfully", 201);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function presentViewLink(req, res) {
  try {
    const baseUrl = getFrontendPublicUrl(req);
    const data = await createPresentViewLink({
      sessionId: Number(req.params.sessionId),
      user: req.user,
      baseUrl
    });
    return successResponse(res, data, "Present view link created", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function embedLink(req, res) {
  try {
    const action = String(req.body?.action || "get").toLowerCase();
    if (!["get", "rotate", "revoke"].includes(action)) {
      return errorResponse(res, "Unsupported embed link action", 400);
    }

    const data = await buildEmbedLinkPayload({
      sessionId: Number(req.params.sessionId),
      user: req.user,
      baseUrl: getFrontendPublicUrl(req),
      action
    });
    return successResponse(res, data, "Embed link updated", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function mintJoinIdentityToken(req, res) {
  try {
    const errors = validateMintJoinIdentityTokenPayload(req.body || {});
    if (errors.length > 0) {
      return errorResponse(res, "Validation failed", 400, errors);
    }

    const body = req.body || {};
    const {
      mintJoinIdentityTokenForSession
    } = require("../services/join-identity-token.service");
    const { getSessionOrThrow } = require("../services/session.service");

    const data = await mintJoinIdentityTokenForSession({
      sessionId: Number(req.params.sessionId),
      user: req.user,
      baseUrl: getFrontendPublicUrl(req),
      nickname: body.nickname ?? body.name,
      email: body.email,
      mobile: body.mobile,
      ttlSeconds: body.ttl_seconds,
      getSession: getSessionOrThrow
    });
    return successResponse(res, data, "Join identity token created", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function resolveJoinIdentityToken(req, res) {
  try {
    const token =
      req.body?.join_identity_token ||
      req.body?.join_token ||
      req.query?.join_token ||
      "";
    if (!token || typeof token !== "string") {
      return errorResponse(res, "join_identity_token is required", 400);
    }

    const {
      resolveJoinIdentityTokenForCode
    } = require("../services/join-identity-token.service");
    const identity = resolveJoinIdentityTokenForCode({
      code: req.params.code,
      token
    });

    return successResponse(
      res,
      {
        name: identity.name,
        email: identity.email,
        mobile: identity.mobile,
        session_code: identity.session_code,
        expires_at: identity.exp
          ? new Date(identity.exp * 1000).toISOString()
          : null
      },
      "Join identity resolved",
      200
    );
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function getPresentSlide(req, res) {
  try {
    const data = await getPresentSlideIndexForHost({
      sessionId: Number(req.params.sessionId),
      user: req.user
    });
    return successResponse(res, data, "Present slide fetched", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function presentSlide(req, res) {
  try {
    const slideIndex = Number(req.body?.slide_index)
    const slideTotal = Number(req.body?.slide_total)
    const slideType =
      req.body?.slide_type != null ? String(req.body.slide_type) : undefined
    const data = await setPresentSlideIndex({
      sessionId: Number(req.params.sessionId),
      user: req.user,
      slideIndex,
      slideTotal: Number.isFinite(slideTotal) && slideTotal > 0 ? slideTotal : undefined,
      slideType
    });
    return successResponse(res, data, "Present slide updated", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function qr(req, res) {
  try {
    const baseUrl = getFrontendPublicUrl(req);
    const data = await getSessionQr({
      sessionId: Number(req.params.sessionId),
      user: req.user,
      baseUrl
    });
    return successResponse(res, data, "Session QR data fetched", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

function buildClosedQuestionChangePayload(question) {
  return {
    question_id: question.question_id,
    is_live: true,
    live_activated_at: question.live_activated_at ?? null,
    time_limit_seconds: question.time_limit_seconds ?? null,
    submissions_closed: true,
    open_for_reattempt: Boolean(question.open_for_reattempt)
  };
}

function buildActivatedQuestionChangePayload(question) {
  return {
    question_id: question.question_id,
    is_live: true,
    live_activated_at: question.live_activated_at ?? null,
    time_limit_seconds: question.time_limit_seconds ?? null,
    submissions_closed: false,
    open_for_reattempt: false
  };
}

async function activateAllQuestions(req, res) {
  try {
    const sessionId = Number(req.params.sessionId);
    const result = await activateAllQuestionsForSession({
      sessionId,
      user: req.user
    });
    const questions = result?.questions || result || [];
    const startedAt = result?.started_at ?? null;
    const session = await Session.findByPk(sessionId, {
      attributes: [
        "session_code",
        "status",
        "started_at",
        "leaderboard_enabled",
        "current_rankings_enabled",
        "survey_results_enabled",
        "leaderboard_top_n",
        "show_participant_count"
      ]
    });
    if (session?.session_code) {
      for (const question of questions) {
        notifyQuestionChange(
          session.session_code,
          buildActivatedQuestionChangePayload(question)
        );
      }
      if (startedAt) {
        notifySessionUpdate(session.session_code, session.status, {
          started_at: startedAt
        });
      }
      if (result?.rankingsCleared) {
        notifySessionSettings(session.session_code, {
          leaderboard_enabled: Boolean(result.leaderboard_enabled),
          current_rankings_enabled: Boolean(result.current_rankings_enabled),
          survey_results_enabled: Boolean(result.survey_results_enabled),
          leaderboard_top_n: session.leaderboard_top_n,
          show_participant_count: session.show_participant_count
        });
      }
    }
    return successResponse(
      res,
      {
        questions,
        activated_count: questions.length,
        started_at: startedAt || session?.started_at || null,
        rankings_cleared: Boolean(result?.rankingsCleared),
        leaderboard_enabled: Boolean(result?.leaderboard_enabled)
      },
      "All questions activated",
      200
    );
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function activateAdvancedAssignmentSlotHandler(req, res) {
  try {
    const sessionId = Number(req.params.sessionId);
    const rawSlot = req.body?.slot;
    const shouldDeactivate =
      req.body?.deactivate === true || rawSlot === null || Number(rawSlot) === 0;

    if (shouldDeactivate) {
      const result = await deactivateAdvancedAssignmentSlot({
        sessionId,
        user: req.user
      });

      const session = await Session.findByPk(sessionId, {
        attributes: ["session_code", "status", "advanced_active_slot"]
      });

      if (session?.session_code) {
        for (const questionId of result.deactivatedQuestionIds || []) {
          notifyQuestionChange(session.session_code, {
            question_id: questionId,
            is_live: false,
            live_activated_at: null,
            submissions_closed: false,
            open_for_reattempt: false
          });
        }
        notifySessionUpdate(session.session_code, session.status, {
          advanced_active_slot: null
        });
      }

      return successResponse(
        res,
        {
          advanced_active_slot: null,
          deactivated_count: (result.deactivatedQuestionIds || []).length
        },
        "Question deactivated for participants",
        200
      );
    }

    const slot = Number(rawSlot);
    if (!Number.isInteger(slot) || slot < 1) {
      return errorResponse(res, "Validation failed", 400, ["slot must be a positive integer"]);
    }

    const result = await activateAdvancedAssignmentSlot({
      sessionId,
      user: req.user,
      slot
    });

    const session = await Session.findByPk(sessionId, {
      attributes: [
        "session_code",
        "status",
        "advanced_active_slot",
        "leaderboard_enabled",
        "current_rankings_enabled",
        "leaderboard_top_n",
        "survey_results_enabled",
        "show_participant_count",
        "show_session_title",
        "show_app_logo",
        "show_question_leaderboard",
        "participant_navigation_enabled",
        "random_question_order_enabled",
        "allow_late_join",
        "join_locked",
        "quiz_total_time_minutes",
        "quiz_total_question_timers_enabled",
        "quiz_total_time_synced",
        "present_mode_settings",
        "participant_theme",
        "participant_theme_custom",
        "present_theme_mode",
        "present_theme",
        "present_theme_custom",
        "logo_url",
        "session_logo_placement"
      ]
    });

    if (session?.session_code) {
      for (const questionId of result.deactivatedQuestionIds || []) {
        notifyQuestionChange(session.session_code, {
          question_id: questionId,
          is_live: false,
          live_activated_at: null,
          submissions_closed: false,
          open_for_reattempt: false
        });
      }
      for (const question of result.activatedQuestions || []) {
        notifyQuestionChange(
          session.session_code,
          buildActivatedQuestionChangePayload(question)
        );
      }
      notifySessionUpdate(session.session_code, session.status, {
        advanced_active_slot: result.advanced_active_slot
      });
      if (result.rankingsCleared) {
        notifySessionSettings(session.session_code, {
          ...session.toJSON?.() ? session.toJSON() : session,
          leaderboard_top_n: resolveLeaderboardTopN(session)
        });
      }
    }

    return successResponse(
      res,
      {
        slot: result.slot,
        advanced_active_slot: result.advanced_active_slot,
        activated_count: (result.activatedQuestionIds || []).length,
        deactivated_count: (result.deactivatedQuestionIds || []).length,
        leaderboard_enabled: Boolean(result.leaderboard_enabled),
        current_rankings_enabled: Boolean(result.current_rankings_enabled)
      },
      `Question ${result.slot} activated for participants`,
      200
    );
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function deactivateAdvancedAssignmentSlotHandler(req, res) {
  try {
    const sessionId = Number(req.params.sessionId);
    const result = await deactivateAdvancedAssignmentSlot({
      sessionId,
      user: req.user
    });

    const session = await Session.findByPk(sessionId, {
      attributes: ["session_code", "status", "advanced_active_slot"]
    });

    if (session?.session_code) {
      for (const questionId of result.deactivatedQuestionIds || []) {
        notifyQuestionChange(session.session_code, {
          question_id: questionId,
          is_live: false,
          live_activated_at: null,
          submissions_closed: false,
          open_for_reattempt: false
        });
      }
      notifySessionUpdate(session.session_code, session.status, {
        advanced_active_slot: null
      });
    }

    return successResponse(
      res,
      {
        advanced_active_slot: null,
        deactivated_count: (result.deactivatedQuestionIds || []).length
      },
      "Question deactivated for participants",
      200
    );
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function closeAllQuestions(req, res) {
  try {
    const sessionId = Number(req.params.sessionId);
    const questions = await closeAllQuestionSubmissionsForSession({
      sessionId,
      user: req.user
    });
    const session = await Session.findByPk(sessionId, {
      attributes: ["session_code"]
    });
    if (session?.session_code) {
      for (const question of questions) {
        notifyQuestionChange(
          session.session_code,
          buildClosedQuestionChangePayload(question)
        );
      }
      notifyAllQuestionsSubmissionsClosed(session.session_code, {
        closed_count: questions.length
      });
    }
    return successResponse(
      res,
      { questions, closed_count: questions.length },
      "All questions closed",
      200
    );
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function sessionQaReport(req, res) {
  try {
    const sessionId = Number(req.params.sessionId);
    if (Number.isNaN(sessionId)) return errorResponse(res, "sessionId must be a number", 400);
    const report = await getSessionQaReport({ sessionId, user: req.user });
    return successResponse(res, { report }, "Session Q&A report fetched", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function sessionParticipantsReport(req, res) {
  try {
    const sessionId = Number(req.params.sessionId);
    if (Number.isNaN(sessionId)) return errorResponse(res, "sessionId must be a number", 400);
    const report = await getSessionParticipantsReport({ sessionId, user: req.user });
    return successResponse(res, { report }, "Session participants report fetched", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function sessionQuestionsReport(req, res) {
  try {
    const sessionId = Number(req.params.sessionId);
    if (Number.isNaN(sessionId)) return errorResponse(res, "sessionId must be a number", 400);
    const report = await getSessionQuestionsReport({ sessionId, user: req.user });
    return successResponse(res, { report }, "Session questions report fetched", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

async function sessionSummaryReport(req, res) {
  try {
    const sessionId = Number(req.params.sessionId);
    if (Number.isNaN(sessionId)) return errorResponse(res, "sessionId must be a number", 400);
    const report = await getSessionSummaryReport({ sessionId, user: req.user });
    return successResponse(res, { report }, "Session summary report fetched", 200);
  } catch (err) {
    return errorResponse(res, err.message, err.statusCode || 500);
  }
}

module.exports = {
  sessionSummaryReport,
  sessionQuestionsReport,
  sessionParticipantsReport,
  sessionQaReport,
  listByDepartment,
  createForDepartment,
  detail,
  listParticipants,
  listQuestionAssignments,
  update,
  remove,
  resetResponses,
  duplicate,
  start: lifecycleAction("start"),
  pause: lifecycleAction("pause"),
  resume: lifecycleAction("resume"),
  end: lifecycleAction("end"),
  pingActivity,
  lookupByCode,
  joinByCode,
  sendJoinOtp,
  verifyJoinOtp,
  qr,
  presentViewLink,
  embedLink,
  mintJoinIdentityToken,
  resolveJoinIdentityToken,
  getPresentSlide,
  presentSlide,
  closeAllQuestions,
  activateAllQuestions,
  activateAdvancedAssignmentSlot: activateAdvancedAssignmentSlotHandler,
  deactivateAdvancedAssignmentSlot: deactivateAdvancedAssignmentSlotHandler
};
