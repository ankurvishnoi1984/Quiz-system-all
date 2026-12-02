const { Op } = require("sequelize");
const { Session, User } = require("../models");
const { buildAutoEndAt } = require("../utils/sessionDateTime");
const { endSessionBySystem } = require("./session.service");
const { logEvent, logError } = require("./error-log.service");
const { sessionEventsTotal } = require("../config/metrics");
const { isSessionRandomQuestionOrderEnabled } = require("../utils/sessionFlags");
const {
  notifySessionUpdate,
  notifySessionSettings,
  notifyQuestionChange,
  notifyQuestionLeaderboardVisibility,
  closeAllSessionConnections
} = require("./websocket.service");

const AUTO_END_POLL_MS = Number(process.env.SESSION_AUTO_END_POLL_MS) || 30000;

let pollTimer = null;

async function processDueAutoEndSessions() {
  const sessions = await Session.findAll({
    where: {
      auto_end_enabled: true,
      status: { [Op.in]: ["live", "paused"] },
      auto_end_date: { [Op.ne]: null },
      auto_end_time: { [Op.ne]: null }
    },
    include: [
      {
        model: User,
        attributes: ["user_id", "timezone"],
        required: false
      }
    ]
  });

  const now = Date.now();
  let endedCount = 0;

  for (const session of sessions) {
    const endAt = buildAutoEndAt(session);
    if (!endAt || Number.isNaN(endAt.getTime()) || endAt.getTime() > now) {
      continue;
    }

    const ended = await endSessionBySystem(session, endAt);
    if (!ended?.session_code) continue;

    endedCount += 1;
    try {
      sessionEventsTotal.inc({ event: "session_auto_ended" });
      logEvent({
        event: "session_auto_ended",
        source: "scheduler",
        message: `session_auto_ended ${ended.session_code}`,
        session_id: ended.session_id,
        extra: { session_code: ended.session_code, status: ended.status }
      });
    } catch (_) {
      /* ignore */
    }

    try {
      for (const question of ended.clearedQuestions || []) {
        notifyQuestionChange(ended.session_code, {
          question_id: question.question_id,
          is_live: false,
          live_activated_at: null,
          time_limit_seconds: question.time_limit_seconds ?? null,
          submissions_closed: false,
          open_for_reattempt: false,
          answer_revealed: false,
          show_leaderboard: false
        });
      }
      notifySessionUpdate(ended.session_code, ended.status);
      notifySessionSettings(ended.session_code, {
        leaderboard_enabled: ended.leaderboard_enabled,
        current_rankings_enabled: ended.current_rankings_enabled,
        survey_results_enabled: ended.survey_results_enabled,
        show_participant_count: ended.show_participant_count,
        show_session_title: ended.show_session_title !== false,
        show_app_logo: ended.show_app_logo !== false,
        show_question_leaderboard: ended.show_question_leaderboard,
        participant_navigation_enabled: ended.participant_navigation_enabled !== false,
        quiz_total_time_minutes: ended.quiz_total_time_minutes ?? null,
        random_question_order_enabled: isSessionRandomQuestionOrderEnabled(ended),
        allow_late_join: Boolean(ended.allow_late_join)
      });
      for (const questionId of ended.hiddenQuestionResultIds || []) {
        notifyQuestionLeaderboardVisibility(ended.session_code, questionId, false);
      }
      closeAllSessionConnections(ended.session_code, { reason: "session_ended" });
    } catch (error) {
      console.warn("[auto-end] Failed to notify session end:", error.message);
      logError({
        level: "warn",
        source: "scheduler",
        message: `auto-end notify failed: ${error.message}`,
        stack: error.stack,
        code: "auto_end_notify"
      });
    }
  }

  return endedCount;
}

function startSessionAutoEndScheduler() {
  if (pollTimer) return;

  pollTimer = setInterval(() => {
    processDueAutoEndSessions().catch((error) => {
      console.warn("[auto-end] Scheduler tick failed:", error.message);
      logError({
        level: "error",
        source: "scheduler",
        message: `auto-end tick failed: ${error.message}`,
        stack: error.stack,
        code: "auto_end_tick"
      });
    });
  }, AUTO_END_POLL_MS);

  if (typeof pollTimer.unref === "function") {
    pollTimer.unref();
  }

  processDueAutoEndSessions().catch((error) => {
    console.warn("[auto-end] Initial scheduler run failed:", error.message);
    logError({
      level: "error",
      source: "scheduler",
      message: `auto-end initial run failed: ${error.message}`,
      stack: error.stack,
      code: "auto_end_initial"
    });
  });

  console.log(`[auto-end] Scheduler started (every ${AUTO_END_POLL_MS}ms)`);
}

module.exports = {
  processDueAutoEndSessions,
  startSessionAutoEndScheduler
};
