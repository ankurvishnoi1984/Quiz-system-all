const { randomUUID } = require("crypto");
const { Op } = require("sequelize");
const { WebSocketServer } = require("ws");
const { sequelize } = require("../config/database");
const { verifyAccessToken } = require("../utils/jwt");
const { isIntegrationsEnabled } = require("../config/integrations");
const { resolveEmbedToken } = require("./session-embed-token.service");
const { extractRequestIp, normalizeIp, expandIpAliases } = require("../utils/ip");
const { isIpBlocked } = require("./blocked-ip.service");
const { logError, logCaughtError, logEvent } = require("./error-log.service");
const { wsConnections, wsEventsTotal } = require("../config/metrics");

const WS_FILE_EVENTS = new Set([
  "handshake_complete",
  "connection_closed",
  "handshake_rejected",
  "auth_token_rejected"
]);

const ADMIN_CLOSE_CODE = 4008;
const ADMIN_CLOSE_REASON = "Closed by administrator";
/** Same code as admin close so clients skip auto-reconnect. */
const SESSION_TERMINATED_CODE = 4008;
const IP_BLOCKED_CODE = 4009;
const IP_BLOCKED_REASON = "IP address blocked";
/** Keep idle sockets alive through reverse proxies (~60s idle timeout). */
const WS_HEARTBEAT_MS = Math.max(
  5000,
  Number(process.env.WS_HEARTBEAT_MS || 25000) || 25000
);

const TERMINAL_SESSION_STATUSES = new Set(["completed", "archived"]);
const SESSION_STATUS_CACHE_TTL_MS = 5000;
/** @type {Map<string, { status: string|null, expiresAt: number }>} */
const sessionStatusCache = new Map();

const activeConnections = new Map();

const WS_LOG = process.env.WS_DEBUG === "true" || process.env.NODE_ENV !== "production";

function normalizeSessionCodeKey(sessionCode) {
  return String(sessionCode || "")
    .trim()
    .toUpperCase();
}

function invalidateSessionStatusCache(sessionCode) {
  const code = normalizeSessionCodeKey(sessionCode);
  if (code) sessionStatusCache.delete(code);
}

function setSessionStatusCache(sessionCode, status) {
  const code = normalizeSessionCodeKey(sessionCode);
  if (!code) return;
  sessionStatusCache.set(code, {
    status: status == null ? null : String(status),
    expiresAt: Date.now() + SESSION_STATUS_CACHE_TTL_MS
  });
}

/**
 * Resolve session status for WS handshake (short TTL cache).
 * @returns {Promise<{ code: string, status: string|null, missing: boolean }>}
 */
async function resolveSessionStatusForWs(sessionCode) {
  const code = normalizeSessionCodeKey(sessionCode);
  if (!code) return { code: "", status: null, missing: true };

  const cached = sessionStatusCache.get(code);
  if (cached && cached.expiresAt > Date.now()) {
    return { code, status: cached.status, missing: cached.status == null };
  }

  const { Session } = require("../models");
  let row;
  try {
    row = await Session.findOne({
      where: { session_code: code },
      attributes: ["session_code", "status"]
    });
  } catch (error) {
    // Fail open: do not poison the cache as "missing" on a DB blip.
    wsLog("error", "handshake_session_lookup_failed", {
      session: code,
      message: error.message
    });
    return { code, status: "live", missing: false, lookupError: true };
  }
  const status = row?.status ?? null;
  // Only cache null when findOne actually returned no row.
  setSessionStatusCache(code, status);
  return { code, status, missing: !row };
}

function sessionTerminationMessage(reason) {
  if (reason === "session_archived") return "This session has been archived.";
  if (reason === "session_not_found") return "This session was not found.";
  return "This session has ended.";
}

function wsLog(level, message, meta = {}) {
  if (!WS_LOG && level === "debug") return;
  const line = meta && Object.keys(meta).length ? `${message} ${JSON.stringify(meta)}` : message;
  if (level === "error") {
    console.error("[WS]", line);
    logError({
      level: "error",
      source: "websocket",
      message,
      extra: meta && Object.keys(meta).length ? meta : null
    });
  } else if (level === "warn") {
    console.warn("[WS]", line);
  } else {
    console.log("[WS]", line);
  }

  if (!WS_FILE_EVENTS.has(message)) return;
  try {
    const role = String(meta.role || "unknown");
    wsEventsTotal.inc({ event: message });
    if (message === "handshake_complete") {
      wsConnections.inc({ role });
    } else if (message === "connection_closed" && meta.metrics_counted) {
      // Only decrement when handshake_complete previously counted this socket.
      wsConnections.dec({ role });
    }
    logEvent({
      event: message,
      source: "websocket",
      level: level === "warn" || level === "error" ? "warn" : "info",
      message,
      code: message,
      session_id: meta.session_id || null,
      extra: {
        session: meta.session || null,
        role: meta.role || null,
        reason: meta.reason || null,
        code: meta.code != null ? meta.code : null,
        authStatus: meta.authStatus || null
      }
    });
  } catch (_) {
    /* never break WS */
  }
}

function maskToken(token) {
  if (!token) return null;
  const s = String(token);
  return `${s.slice(0, 12)}…(${s.length} chars)`;
}

function setupWebSocketServer(server) {
  const wss = new WebSocketServer({ server, path: "/ws" });

  const heartbeatTimer = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        try {
          ws.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch {
        // ignore
      }
    }
  }, WS_HEARTBEAT_MS);
  if (typeof heartbeatTimer.unref === "function") heartbeatTimer.unref();

  wss.on("close", () => {
    clearInterval(heartbeatTimer);
  });

  wss.on("connection", (ws, req) => {
    ws.isAlive = true;
    ws.on("pong", () => {
      ws.isAlive = true;
    });

    const remote = extractRequestIp(req) || normalizeIp(req.socket?.remoteAddress) || "unknown";
    let sessionCode = null;
    let role = null;

    try {
      const host = req.headers.host || "localhost";
      const url = new URL(req.url, `http://${host}`);
      const token = url.searchParams.get("token");
      sessionCode = url.searchParams.get("session");
      role = url.searchParams.get("role") || "participant";

      wsLog("info", "handshake_start", {
        remote,
        session: sessionCode,
        role,
        token: maskToken(token),
        upgrade: req.headers.upgrade,
        connection: req.headers.connection
      });

      if (remote !== "unknown" && isIpBlocked(remote)) {
        wsLog("warn", "handshake_rejected", { remote, reason: "ip_blocked", code: IP_BLOCKED_CODE });
        try {
          send(ws, {
            type: "error",
            code: "ip_blocked",
            message: "This IP address has been blocked by an administrator."
          });
        } catch {
          // ignore
        }
        ws.close(IP_BLOCKED_CODE, IP_BLOCKED_REASON);
        return;
      }

      if (!sessionCode) {
        wsLog("warn", "handshake_rejected", { remote, reason: "missing_session_code", code: 4000 });
        ws.close(4000, "Session code required");
        return;
      }

      sessionCode = normalizeSessionCodeKey(sessionCode);

      // Gate: reject missing / completed / archived before joining a room.
      resolveSessionStatusForWs(sessionCode)
        .then((gate) => {
          if (
            gate.missing ||
            TERMINAL_SESSION_STATUSES.has(String(gate.status || "").toLowerCase())
          ) {
            const reason = gate.missing
              ? "session_not_found"
              : gate.status === "archived"
                ? "session_archived"
                : "session_ended";
            const message = sessionTerminationMessage(reason);
            wsLog("warn", "handshake_rejected", {
              remote,
              session: sessionCode,
              role,
              reason,
              status: gate.status,
              code: SESSION_TERMINATED_CODE
            });
            try {
              send(ws, {
                type: "connection_closed_by_admin",
                reason,
                session: sessionCode,
                role,
                message
              });
            } catch {
              // ignore
            }
            try {
              ws.close(SESSION_TERMINATED_CODE, message);
            } catch {
              // ignore
            }
            return;
          }
          continueHandshakeAfterSessionGate({
            ws,
            req,
            remote,
            sessionCode,
            role,
            token
          });
        })
        .catch((error) => {
          wsLog("error", "handshake_session_gate_failed", {
            remote,
            session: sessionCode,
            role,
            message: error.message
          });
          try {
            ws.close(1011, "Handshake failed");
          } catch {
            // ignore
          }
        });
    } catch (error) {
      wsLog("error", "handshake_exception", {
        remote,
        session: sessionCode,
        role,
        message: error.message,
        stack: error.stack
      });
      try {
        ws.close(1011, "Handshake failed");
      } catch {
        // ignore
      }
    }
  });

  wsLog("info", "server_listening", { path: "/ws" });
  return wss;
}

function continueHandshakeAfterSessionGate({ ws, req, remote, sessionCode, role, token }) {
  try {
      let decoded = null;
      let authStatus = "anonymous";

      if (token) {
        try {
          decoded = verifyAccessToken(token);
          if (decoded.role === "participant") {
            authStatus = "participant_ok";
            wsLog("info", "auth_ok", {
              session: sessionCode,
              role,
              participant_id: decoded.participant_id,
              session_id: decoded.session_id,
              exp: decoded.exp
            });
          } else if (
            decoded.user_id &&
            decoded.role !== "participant" &&
            decoded.role !== "presenter_viewer"
          ) {
            authStatus = "staff_ok";
            wsLog("info", "auth_ok", {
              session: sessionCode,
              role: decoded.role,
              user_id: decoded.user_id,
              exp: decoded.exp
            });
          } else if (decoded.role === "presenter_viewer") {
            authStatus = "presenter_viewer_ok";
            wsLog("info", "auth_ok", {
              session: sessionCode,
              role: decoded.role,
              session_id: decoded.session_id,
              exp: decoded.exp
            });
          } else {
            authStatus = "token_unknown_role";
            wsLog("warn", "auth_token_unknown_role", {
              session: sessionCode,
              role: decoded.role
            });
          }
        } catch (err) {
          authStatus =
            err.name === "TokenExpiredError"
              ? "token_expired"
              : err.name === "JsonWebTokenError"
                ? "token_invalid"
                : "token_error";
          wsLog("warn", "auth_token_rejected", {
            session: sessionCode,
            role,
            token: maskToken(token),
            error_name: err.name,
            error_message: err.message
          });
          // Existing flow: continue without decoded user (do not hard-close)
        }
      } else {
        wsLog("info", "auth_no_token", { session: sessionCode, role });
      }

      const connectionKey = `${sessionCode}:${role}`;
      if (!activeConnections.has(connectionKey)) {
        activeConnections.set(connectionKey, new Set());
      }
      activeConnections.get(connectionKey).add(ws);

      ws.connectionId = randomUUID();
      ws.connectedAt = Date.now();
      ws.remoteAddress = remote === "unknown" ? null : remote;
      ws.sessionCode = sessionCode;
      ws.role = role;
      ws.user = decoded;
      ws.authStatus = authStatus;

      // Embed tokens are opaque and only apply when integrations are enabled.
      if (isIntegrationsEnabled() && !decoded && token && role === "viewer") {
        resolveEmbedToken(token)
          .then((viewer) => {
            if (!viewer || ws.readyState !== ws.OPEN) return;
            ws.user = viewer;
            ws.authStatus = "embed_token_ok";
            wsLog("info", "auth_ok", {
              session: sessionCode,
              role: viewer.role,
              session_id: viewer.session_id,
              via: "embed_token"
            });
          })
          .catch(() => {});
      }

      const finishHandshake = () => {
        if (ws.readyState !== ws.OPEN) return;
        send(ws, {
          type: "connected",
          session: sessionCode,
          role: ws.role,
          auth_status: ws.authStatus
        });

        ws.metricsCounted = true;
        wsLog("info", "handshake_complete", {
          session: sessionCode,
          role,
          authStatus: ws.authStatus,
          activeInBucket: activeConnections.get(connectionKey)?.size,
          session_id: ws.user?.session_id || null
        });

        if (role === "participant" && ws.user?.participant_id) {
          scheduleParticipantPresenceNotify(sessionCode);
        }
      };

      const rejectParticipantOverPlan = (message) => {
        wsLog("warn", "handshake_rejected", {
          remote,
          session: sessionCode,
          role,
          reason: "plan_limit",
          code: 4003
        });
        const connSet = activeConnections.get(connectionKey);
        if (connSet) {
          connSet.delete(ws);
          if (connSet.size === 0) activeConnections.delete(connectionKey);
        }
        try {
          send(ws, {
            type: "error",
            code: "plan_limit",
            message: message || "Participant limit exceeded"
          });
        } catch {
          // ignore
        }
        try {
          ws.close(4003, "Participant limit exceeded");
        } catch {
          // ignore
        }
      };

      if (role === "participant" && decoded?.role === "participant" && decoded?.participant_id) {
        const { Session } = require("../models");
        const { assertParticipantWsWithinPlanLimit } = require("./plan.service");

        Session.findByPk(decoded.session_id, {
          attributes: [
            "session_id",
            "session_code",
            "host_id",
            "single_device_join_enabled"
          ]
        })
          .then(async (session) => {
            if (!session || ws.readyState !== ws.OPEN) return;
            const gate = await assertParticipantWsWithinPlanLimit(session);
            if (!gate.allowed) {
              rejectParticipantOverPlan(gate.message);
              return;
            }
            finishHandshake();
            if (
              Boolean(session.single_device_join_enabled) &&
              decoded.participant_id
            ) {
              kickOtherParticipantSockets(
                sessionCode,
                decoded.participant_id,
                ws
              );
              scheduleParticipantPresenceNotify(sessionCode);
            }
          })
          .catch((err) => {
            wsLog("error", "plan_limit_check_failed", {
              session: sessionCode,
              message: err.message
            });
            finishHandshake();
          });
      } else {
        finishHandshake();
      }

      ws.on("close", (code, reason) => {
        wsLog("info", "connection_closed", {
          session: sessionCode,
          role,
          authStatus,
          code,
          reason: reason?.toString() || "(none)",
          metrics_counted: Boolean(ws.metricsCounted),
          session_id: ws.user?.session_id || null
        });
        const wasAuthenticatedParticipant =
          role === "participant" && Boolean(ws.user?.participant_id);
        const connSet = activeConnections.get(connectionKey);
        if (connSet) {
          connSet.delete(ws);
          if (connSet.size === 0) {
            activeConnections.delete(connectionKey);
          }
        }
        if (wasAuthenticatedParticipant) {
          scheduleParticipantPresenceNotify(sessionCode);
        }
      });

      ws.on("error", (error) => {
        wsLog("error", "socket_error", {
          session: sessionCode,
          role,
          message: error.message
        });
      });
  } catch (error) {
    wsLog("error", "handshake_exception", {
      remote,
      session: sessionCode,
      role,
      message: error.message,
      stack: error.stack
    });
    try {
      ws.close(1011, "Handshake failed");
    } catch {
      // ignore
    }
  }
}

function send(ws, data) {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(data));
  }
}

function broadcast(sessionCode, role, data) {
  const connectionKey = `${sessionCode}:${role}`;
  const connSet = activeConnections.get(connectionKey);
  if (!connSet) return;

  const payload = JSON.stringify(data);
  connSet.forEach((ws) => {
    if (ws.readyState === 1) {
      ws.send(payload);
    }
  });
}

function broadcastToSession(sessionCode, data, excludeWs = null) {
  const code = normalizeSessionCodeKey(sessionCode);
  if (!code) return;
  const payload = JSON.stringify(data);
  activeConnections.forEach((connSet, key) => {
    if (key.startsWith(`${code}:`)) {
      connSet.forEach((ws) => {
        if (ws !== excludeWs && ws.readyState === 1) {
          ws.send(payload);
        }
      });
    }
  });
}

/** Coalesce answer fan-out: at most ~1 live-results broadcast per question / debounce window. */
const RESPONSE_BROADCAST_DEBOUNCE_MS = Number(
  process.env.RESPONSE_BROADCAST_DEBOUNCE_MS || 1500
);
const responseBroadcastState = new Map();

function broadcastResponse({ sessionCode, sessionId, response }) {
  if (!sessionCode || sessionId == null || !response?.question_id) {
    return Promise.resolve();
  }

  const questionId = Number(response.question_id);
  const key = `${normalizeSessionCodeKey(sessionCode)}:${Number(sessionId)}:${questionId}`;
  let state = responseBroadcastState.get(key);
  if (!state) {
    state = { timer: null, pending: false, lastSentAt: 0, inFlight: false, latestResponse: null };
    responseBroadcastState.set(key, state);
  }
  state.pending = true;
  state.latestResponse = {
    question_id: response.question_id,
    participant_id: response.participant_id,
    option_id: response.option_id,
    text_response: response.text_response
  };

  const flush = async () => {
    if (!state.pending || state.inFlight) return;
    state.pending = false;
    state.inFlight = true;
    const latest = state.latestResponse;
    try {
      const results = await getLiveResults(sessionId, questionId);
      state.lastSentAt = Date.now();
      broadcastToSession(sessionCode, {
        type: "response_received",
        response: latest,
        results
      });
    } catch (err) {
      wsLog("warn", "response_broadcast_failed", {
        session: sessionCode,
        session_id: sessionId,
        question_id: questionId,
        error: err.message
      });
      logCaughtError(err, {
        source: "websocket",
        level: "warn",
        code: "response_broadcast_failed",
        message: `response_broadcast_failed: ${err.message}`,
        extra: { session: sessionCode, session_id: sessionId, question_id: questionId }
      });
    } finally {
      state.inFlight = false;
      if (state.pending) schedule();
    }
  };

  const schedule = () => {
    if (state.timer || state.inFlight) return;
    const wait = Math.max(0, RESPONSE_BROADCAST_DEBOUNCE_MS - (Date.now() - state.lastSentAt));
    state.timer = setTimeout(() => {
      state.timer = null;
      flush().catch((err) => {
        logCaughtError(err, {
          source: "websocket",
          level: "warn",
          code: "response_broadcast_flush",
          message: `response_broadcast flush failed: ${err.message}`,
          extra: { session: sessionCode, session_id: sessionId, question_id: questionId }
        });
      });
    }, wait);
  };

  schedule();
  return Promise.resolve();
}

async function getLiveResults(sessionId, questionId) {
  const { Question, Response: ResponseModel } = require("../models");

  const question = await Question.findByPk(questionId, {
    attributes: ["question_id", "question_type"]
  });
  if (!question) return null;

  const where = {
    session_id: Number(sessionId),
    question_id: Number(questionId)
  };

  const [total, optionRows, textRows, ratingRow] = await Promise.all([
    ResponseModel.count({ where }),
    ResponseModel.findAll({
      attributes: [
        "option_id",
        [sequelize.fn("COUNT", sequelize.col("response_id")), "count"]
      ],
      where: {
        ...where,
        option_id: { [Op.ne]: null }
      },
      group: ["option_id"],
      raw: true
    }),
    ResponseModel.findAll({
      attributes: ["text_response"],
      where: {
        ...where,
        text_response: { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: "" }] }
      },
      order: [["response_id", "DESC"]],
      limit: 50,
      raw: true
    }),
    question.question_type === "rating"
      ? ResponseModel.findOne({
          attributes: [[sequelize.fn("AVG", sequelize.col("rating_value")), "average"]],
          where,
          raw: true
        })
      : Promise.resolve(null)
  ]);

  const byOption = {};
  for (const row of optionRows || []) {
    if (row.option_id == null) continue;
    byOption[String(row.option_id)] = Number(row.count) || 0;
  }

  const textResponses = (textRows || [])
    .map((row) => row.text_response)
    .filter(Boolean)
    .reverse();

  let average = null;
  if (question.question_type === "rating" && ratingRow?.average != null) {
    average = Number(Number(ratingRow.average).toFixed(2));
  }

  return {
    question_id: question.question_id,
    question_type: question.question_type,
    total_responses: total,
    by_option: byOption,
    text_responses: textResponses,
    average_rating: average
  };
}

async function getSessionProgress(sessionId) {
  const { Participant, Question, Response: ResponseModel } = require("../models");
  const [participantsCount, questionCount] = await Promise.all([
    Participant.count({ where: { session_id: sessionId } }),
    Question.count({ where: { session_id: sessionId } })
  ]);

  if (participantsCount === 0 || questionCount === 0) {
    return {
      participants_count: participantsCount,
      completed_participants: 0,
      completion_progress: 0
    };
  }

  // Lobby / join-wave: no answers yet — skip loading every response row
  const responseCount = await ResponseModel.count({ where: { session_id: sessionId } });
  if (responseCount === 0) {
    return {
      participants_count: participantsCount,
      completed_participants: 0,
      completion_progress: 0
    };
  }

  const responses = await ResponseModel.findAll({
    where: { session_id: sessionId },
    attributes: ["participant_id", "question_id"]
  });

  const uniqueQuestionSets = new Map();
  responses.forEach((row) => {
    const key = Number(row.participant_id);
    if (!uniqueQuestionSets.has(key)) uniqueQuestionSets.set(key, new Set());
    uniqueQuestionSets.get(key).add(Number(row.question_id));
  });

  let completedParticipants = 0;
  uniqueQuestionSets.forEach((qSet) => {
    if (qSet.size >= questionCount) completedParticipants += 1;
  });

  return {
    participants_count: participantsCount,
    completed_participants: completedParticipants,
    completion_progress: Math.round((completedParticipants / participantsCount) * 100)
  };
}

function notifySessionUpdate(sessionCode, status, extra = {}) {
  broadcastToSession(sessionCode, {
    type: "session_updated",
    status,
    ...extra
  });
}

function notifyQuestionChange(sessionCode, payload) {
  if (!sessionCode || !payload) return;
  broadcastToSession(sessionCode, {
    type: "question_changed",
    question_id: payload.question_id,
    is_live: Boolean(payload.is_live),
    live_activated_at: payload.live_activated_at ?? null,
    time_limit_seconds: payload.time_limit_seconds ?? null,
    submissions_closed: Boolean(payload.submissions_closed),
    open_for_reattempt: Boolean(payload.open_for_reattempt)
  });
}

function notifyAllQuestionsSubmissionsClosed(sessionCode, payload = {}) {
  if (!sessionCode) return;
  broadcastToSession(sessionCode, {
    type: "all_questions_submissions_closed",
    closed_count: Number(payload.closed_count) || 0
  });
}

function notifyQuestionSubmissionsClosed(sessionCode, question) {
  if (!sessionCode || !question) return;
  broadcastToSession(sessionCode, {
    type: "question_submissions_closed",
    question_id: Number(question.question_id),
    submissions_closed: true,
    question_text: question.question_text || ""
  });
}

function notifyQuestionReattemptOpened(sessionCode, questionId, questionText, extra = {}) {
  broadcastToSession(sessionCode, {
    type: "question_reattempt_opened",
    question_id: Number(questionId),
    question_text: questionText || "",
    live_activated_at: extra.live_activated_at ?? null,
    time_limit_seconds: extra.time_limit_seconds ?? null
  });
}

function notifyAnswerRevealed(
  sessionCode,
  questionId,
  answerRevealed,
  correctOptionIds = [],
  correctMatchingPairs = null
) {
  broadcastToSession(sessionCode, {
    type: "answer_revealed",
    question_id: Number(questionId),
    answer_revealed: Boolean(answerRevealed),
    correct_option_ids: (correctOptionIds || []).map(Number),
    correct_matching_pairs: correctMatchingPairs || null
  });
}

function notifyQuestionLeaderboardVisibility(sessionCode, questionId, visible) {
  broadcastToSession(sessionCode, {
    type: "question_leaderboard_visibility",
    question_id: Number(questionId),
    show_leaderboard: Boolean(visible)
  });
}

function notifyLeaderboard(sessionCode, payload) {
  const data =
    typeof payload === "object" && payload !== null && !Array.isArray(payload)
      ? payload
      : { leaderboard: payload };
  broadcastToSession(sessionCode, {
    type: "leaderboard_update",
    leaderboard: data.leaderboard || [],
    question_id: data.question_id ?? null,
    question_leaderboard: data.question_leaderboard || null
  });
}

function notifyRankingResponseSubmitted(sessionCode, payload) {
  if (!sessionCode || !payload) return;
  broadcastToSession(sessionCode, {
    type: "ranking-response-submitted",
    questionId: Number(payload.questionId),
    totalResponses: Number(payload.totalResponses || 0),
    rankings: payload.rankings || [],
    analytics: payload.analytics || null
  });
}

function notifyMatchResponseSubmitted(sessionCode, payload) {
  if (!sessionCode || !payload) return;
  broadcastToSession(sessionCode, {
    type: "match-response-submitted",
    questionId: Number(payload.questionId),
    totalResponses: Number(payload.totalResponses || 0),
    analytics: payload.analytics || null
  });
}

function notifySessionSettings(sessionCode, settings) {
  const { resolveLeaderboardTopN } = require("../utils/leaderboardTopN");
  broadcastToSession(sessionCode, {
    type: "session_settings_updated",
    leaderboard_enabled: Boolean(
      settings.leaderboard_enabled === true ||
        settings.leaderboard_enabled === 1 ||
        settings.leaderboard_enabled === "1"
    ),
    current_rankings_enabled: Boolean(
      settings.current_rankings_enabled === true ||
        settings.current_rankings_enabled === 1 ||
        settings.current_rankings_enabled === "1"
    ),
    leaderboard_top_n: resolveLeaderboardTopN(settings),
    survey_results_enabled: Boolean(
      settings.survey_results_enabled === true ||
        settings.survey_results_enabled === 1 ||
        settings.survey_results_enabled === "1" ||
        (typeof Buffer !== "undefined" &&
          Buffer.isBuffer(settings.survey_results_enabled) &&
          settings.survey_results_enabled[0])
    ),
    show_participant_count: Boolean(
      settings.show_participant_count === true ||
        settings.show_participant_count === 1 ||
        settings.show_participant_count === "1" ||
        (typeof Buffer !== "undefined" &&
          Buffer.isBuffer(settings.show_participant_count) &&
          settings.show_participant_count[0])
    ),
    show_session_title: settings.show_session_title !== false,
    show_app_logo: settings.show_app_logo !== false,
    show_question_leaderboard: Boolean(settings.show_question_leaderboard),
    participant_navigation_enabled: settings.participant_navigation_enabled !== false,
    random_question_order_enabled: Boolean(settings.random_question_order_enabled),
    allow_late_join: Boolean(settings.allow_late_join),
    join_locked: Boolean(settings.join_locked),
    tab_switch_detection_enabled: Boolean(settings.tab_switch_detection_enabled),
    tab_switch_block_after:
      settings.tab_switch_block_after != null && settings.tab_switch_block_after !== ""
        ? Number(settings.tab_switch_block_after) || null
        : null,
    single_device_join_enabled: settings.single_device_join_enabled !== false,
    auto_email_report_on_end: settings.auto_email_report_on_end !== false,
    certificate_enabled: Boolean(settings.certificate_enabled),
    certificate_download_enabled: Boolean(settings.certificate_download_enabled),
    join_blocked:
      settings.join_blocked !== undefined ? Boolean(settings.join_blocked) : undefined,
    join_blocked_message:
      settings.join_blocked_message !== undefined ? settings.join_blocked_message : undefined,
    join_blocked_reason:
      settings.join_blocked_reason !== undefined ? settings.join_blocked_reason : undefined,
    quiz_total_time_minutes: settings.quiz_total_time_minutes ?? null,
    quiz_total_question_timers_enabled: Boolean(
      settings.quiz_total_question_timers_enabled
    ),
    quiz_total_time_synced: Boolean(settings.quiz_total_time_synced),
    present_mode_settings: settings.present_mode_settings ?? null,
    participant_theme: settings.participant_theme || "default",
    participant_theme_custom: settings.participant_theme_custom ?? null,
    present_theme_mode: settings.present_theme_mode || "mirror_participant",
    present_theme: settings.present_theme || "default",
    present_theme_custom: settings.present_theme_custom ?? null,
    logo_url: settings.logo_url !== undefined ? settings.logo_url : undefined,
    session_logo_placement:
      settings.session_logo_placement !== undefined
        ? settings.session_logo_placement
        : undefined
  });
}

function notifyParticipantJoined(sessionCode, participant) {
  if (!sessionCode || !participant) return;
  broadcastToSession(sessionCode, {
    type: "participant_joined",
    participant: {
      participant_id: participant.participant_id,
      nickname: participant.nickname || null
    }
  });
}

function notifyParticipantAnticheat(sessionCode, payload) {
  if (!sessionCode || !payload) return;
  broadcastToSession(sessionCode, {
    type: "participant_anticheat",
    participant_id: payload.participant_id ?? null,
    nickname: payload.nickname ?? null,
    tab_switch_count: Number(payload.tab_switch_count) || 0,
    last_tab_switch_at: payload.last_tab_switch_at || null,
    blocked: Boolean(payload.blocked),
    blocked_at: payload.blocked_at || null,
    block_after:
      payload.block_after != null && payload.block_after !== ""
        ? Number(payload.block_after) || null
        : null
  });
}

/** When single-device mode is on, close older sockets for the same participant. */
function kickOtherParticipantSockets(sessionCode, participantId, keepWs = null) {
  const pid = Number(participantId);
  if (!sessionCode || !Number.isFinite(pid) || pid <= 0) return 0;
  let closed = 0;
  for (const [key, set] of activeConnections.entries()) {
    if (!String(key).startsWith(`${sessionCode}:`)) continue;
    for (const sock of [...set]) {
      if (keepWs && sock === keepWs) continue;
      if (Number(sock.user?.participant_id) !== pid) continue;
      try {
        send(sock, {
          type: "error",
          code: "replaced_by_new_device",
          message:
            "You joined this session from another device or tab. This connection was closed."
        });
      } catch {
        // ignore
      }
      try {
        sock.close(4004, "Replaced by another connection");
      } catch {
        // ignore
      }
      closed += 1;
    }
  }
  return closed;
}

/** Coalesce join/submit progress fan-out: at most ~1 broadcast per session / debounce window. */
const SESSION_PROGRESS_DEBOUNCE_MS = Number(process.env.SESSION_PROGRESS_DEBOUNCE_MS || 2000);
const sessionProgressNotifyState = new Map();

function notifySessionProgress(sessionCode, sessionId) {
  if (!sessionCode || sessionId == null) return Promise.resolve();

  const key = `${sessionCode}:${Number(sessionId)}`;
  let state = sessionProgressNotifyState.get(key);
  if (!state) {
    state = { timer: null, pending: false, lastSentAt: 0, inFlight: false };
    sessionProgressNotifyState.set(key, state);
  }
  state.pending = true;

  const flush = async () => {
    if (!state.pending || state.inFlight) return;
    state.pending = false;
    state.inFlight = true;
    try {
      const progress = await getSessionProgress(sessionId);
      state.lastSentAt = Date.now();
      broadcastToSession(sessionCode, {
        type: "session_progress",
        ...progress
      });
    } catch (err) {
      wsLog("warn", "session_progress_failed", {
        session: sessionCode,
        session_id: sessionId,
        error: err.message
      });
      logCaughtError(err, {
        source: "websocket",
        level: "warn",
        code: "session_progress_failed",
        message: `session_progress_failed: ${err.message}`,
        extra: { session: sessionCode, session_id: sessionId }
      });
    } finally {
      state.inFlight = false;
      if (state.pending) schedule();
    }
  };

  const schedule = () => {
    if (state.timer || state.inFlight) return;
    const wait = Math.max(0, SESSION_PROGRESS_DEBOUNCE_MS - (Date.now() - state.lastSentAt));
    state.timer = setTimeout(() => {
      state.timer = null;
      flush().catch((err) => {
        logCaughtError(err, {
          source: "websocket",
          level: "warn",
          code: "session_progress_flush",
          message: `session_progress flush failed: ${err.message}`,
          extra: { session: sessionCode, session_id: sessionId }
        });
      });
    }, wait);
  };

  schedule();
  return Promise.resolve();
}

function notifyPresentSlideChanged(sessionCode, payload) {
  if (!sessionCode) return;
  broadcastToSession(sessionCode, {
    type: "present_slide_changed",
    session_id: payload?.session_id ?? null,
    slide_index: payload?.slide_index ?? 0,
    slide_type: payload?.slide_type ?? null,
    slide_total: payload?.slide_total ?? null
  });
}

function closeConnectionsByIp(ipAddress) {
  const wantedAliases = new Set(expandIpAliases(ipAddress));
  if (!wantedAliases.size) {
    const error = new Error("ip_address is required");
    error.statusCode = 400;
    throw error;
  }

  const closed = [];
  for (const [bucketKey, connSet] of activeConnections.entries()) {
    const parsed = parseConnectionBucketKey(bucketKey);
    for (const ws of [...connSet]) {
      if (ws.readyState !== WS_OPEN) continue;
      const socketIp = normalizeIp(ws.remoteAddress);
      if (!socketIp || !wantedAliases.has(socketIp)) continue;

      try {
        send(ws, {
          type: "connection_closed_by_admin",
          session: parsed.sessionCode,
          role: parsed.role,
          message: "Your connection was closed because this IP was blocked."
        });
      } catch {
        // ignore
      }
      try {
        ws.close(IP_BLOCKED_CODE, IP_BLOCKED_REASON);
      } catch {
        // ignore
      }
      closed.push({
        connection_id: ws.connectionId || null,
        session_code: parsed.sessionCode,
        role: parsed.role,
        ip_address: socketIp
      });
    }
  }

  wsLog("info", "admin_blocked_ip_closed_connections", {
    ip: normalizeIp(ipAddress),
    aliases: [...wantedAliases],
    closed: closed.length
  });

  return closed;
}

function closeMatchingConnections({ sessionCode, role, connectionId } = {}) {
  const wantedCode = sessionCode ? String(sessionCode).trim() : "";
  const wantedRole = role ? String(role).trim() : "";
  const wantedId = connectionId ? String(connectionId).trim() : "";

  if (!wantedCode && !wantedId) {
    const error = new Error("session_code is required");
    error.statusCode = 400;
    throw error;
  }
  if (!wantedId && !wantedRole) {
    const error = new Error("role is required");
    error.statusCode = 400;
    throw error;
  }

  const closed = [];
  for (const [bucketKey, connSet] of activeConnections.entries()) {
    const parsed = parseConnectionBucketKey(bucketKey);
    if (wantedCode && parsed.sessionCode !== wantedCode) continue;
    if (wantedRole && parsed.role !== wantedRole) continue;

    for (const ws of [...connSet]) {
      if (ws.readyState !== WS_OPEN) continue;
      if (wantedId && String(ws.connectionId || "") !== wantedId) continue;

      try {
        send(ws, {
          type: "connection_closed_by_admin",
          session: parsed.sessionCode,
          role: parsed.role,
          message: "Your connection was closed by an administrator."
        });
      } catch {
        // ignore
      }
      try {
        ws.close(ADMIN_CLOSE_CODE, ADMIN_CLOSE_REASON);
      } catch {
        // ignore
      }
      closed.push({
        connection_id: ws.connectionId || null,
        session_code: parsed.sessionCode,
        role: parsed.role
      });
    }
  }

  wsLog("info", "admin_closed_connections", {
    session: wantedCode || null,
    role: wantedRole || null,
    connectionId: wantedId || null,
    closed: closed.length
  });

  return closed;
}

/**
 * Close every open socket for a session code (all roles).
 * Used when a session ends or is archived so the connection monitor clears.
 */
function closeAllSessionConnections(sessionCode, { reason = "session_ended", message } = {}) {
  const wantedCode = normalizeSessionCodeKey(sessionCode);
  if (!wantedCode) return [];

  const closeReason = reason || "session_ended";
  const closeMessage = message || sessionTerminationMessage(closeReason);
  const closed = [];

  for (const [bucketKey, connSet] of activeConnections.entries()) {
    const parsed = parseConnectionBucketKey(bucketKey);
    if (normalizeSessionCodeKey(parsed.sessionCode) !== wantedCode) continue;

    for (const ws of [...connSet]) {
      if (ws.readyState !== WS_OPEN) continue;
      try {
        send(ws, {
          type: "connection_closed_by_admin",
          reason: closeReason,
          session: wantedCode,
          role: parsed.role,
          message: closeMessage
        });
      } catch {
        // ignore
      }
      try {
        ws.close(SESSION_TERMINATED_CODE, closeMessage);
      } catch {
        // ignore
      }
      closed.push({
        connection_id: ws.connectionId || null,
        session_code: wantedCode,
        role: parsed.role
      });
    }
  }

  if (closeReason === "session_archived") {
    setSessionStatusCache(wantedCode, "archived");
  } else if (closeReason === "session_not_found") {
    setSessionStatusCache(wantedCode, null);
  } else {
    setSessionStatusCache(wantedCode, "completed");
  }

  wsLog("info", "session_connections_terminated", {
    session: wantedCode,
    reason: closeReason,
    closed: closed.length
  });

  return closed;
}

/**
 * Notify clients of terminal status, then permanently close all sockets for the session.
 */
function terminateSessionRealtime(session, { status } = {}) {
  const code = normalizeSessionCodeKey(session?.session_code);
  if (!code) return { closed: [] };

  const finalStatus = status || session.status || "completed";
  notifySessionUpdate(code, finalStatus);
  const reason =
    finalStatus === "archived"
      ? "session_archived"
      : finalStatus === "completed"
        ? "session_ended"
        : "session_ended";
  const closed = closeAllSessionConnections(code, { reason });
  return { closed, status: finalStatus };
}

function getConnectionCount(sessionCode) {
  let count = 0;
  activeConnections.forEach((connSet, key) => {
    if (key.startsWith(`${sessionCode}:`)) {
      count += connSet.size;
    }
  });
  return count;
}

const WS_OPEN = 1;

function parseConnectionBucketKey(bucketKey) {
  const colonIndex = bucketKey.indexOf(":");
  if (colonIndex === -1) {
    return { sessionCode: bucketKey, role: "unknown" };
  }
  return {
    sessionCode: bucketKey.slice(0, colonIndex),
    role: bucketKey.slice(colonIndex + 1) || "unknown"
  };
}

function countOpenConnectionsInSet(connSet, { authenticatedParticipantsOnly = false } = {}) {
  let count = 0;
  for (const ws of connSet) {
    if (ws.readyState !== WS_OPEN) continue;
    if (authenticatedParticipantsOnly && !ws.user?.participant_id) continue;
    count += 1;
  }
  return count;
}

/** Unique authenticated participants currently connected for a session (multi-tab = 1). */
function getLiveUniqueParticipantIdsForSessionCode(sessionCode) {
  if (!sessionCode) return [];
  const ids = new Set();
  const connectionKey = `${sessionCode}:participant`;
  const connSet = activeConnections.get(connectionKey);
  if (!connSet) return [];

  for (const ws of connSet) {
    if (ws.readyState !== WS_OPEN) continue;
    const participantId = Number(ws.user?.participant_id);
    if (!Number.isFinite(participantId) || participantId <= 0) continue;
    ids.add(participantId);
  }
  return [...ids].sort((a, b) => a - b);
}

function countLiveUniqueParticipantsForSessionCode(sessionCode) {
  return getLiveUniqueParticipantIdsForSessionCode(sessionCode).length;
}

function countLiveParticipantConnectionsForSessionCodes(sessionCodes) {
  const codeSet = new Set((sessionCodes || []).filter(Boolean));
  if (!codeSet.size) return 0;

  let count = 0;
  for (const [bucketKey, connSet] of activeConnections.entries()) {
    const { sessionCode, role } = parseConnectionBucketKey(bucketKey);
    if (role !== "participant" || !codeSet.has(sessionCode)) continue;
    count += countOpenConnectionsInSet(connSet, { authenticatedParticipantsOnly: true });
  }
  return count;
}

function countLiveParticipantConnectionsBySessionCodeMap(sessionCodeToHostId) {
  const usage = new Map();
  if (!sessionCodeToHostId?.size) return usage;

  for (const [bucketKey, connSet] of activeConnections.entries()) {
    const { sessionCode, role } = parseConnectionBucketKey(bucketKey);
    if (role !== "participant") continue;

    const hostId = sessionCodeToHostId.get(sessionCode);
    if (hostId == null) continue;

    const openCount = countOpenConnectionsInSet(connSet, { authenticatedParticipantsOnly: true });
    if (!openCount) continue;

    usage.set(hostId, (usage.get(hostId) || 0) + openCount);
  }

  return usage;
}

const PARTICIPANT_PRESENCE_DEBOUNCE_MS = Number(
  process.env.PARTICIPANT_PRESENCE_DEBOUNCE_MS || 350
);
const participantPresenceNotifyTimers = new Map();

function notifyParticipantPresence(sessionCode, extra = {}) {
  if (!sessionCode) return;
  const liveIds = Array.isArray(extra.live_participant_ids)
    ? extra.live_participant_ids.map(Number).filter((id) => Number.isFinite(id) && id > 0)
    : getLiveUniqueParticipantIdsForSessionCode(sessionCode);
  const liveCount =
    extra.live_participants_count != null
      ? Number(extra.live_participants_count)
      : liveIds.length;
  const safeCount = Number.isFinite(liveCount) ? liveCount : liveIds.length;
  const basePayload = {
    type: "participant_presence",
    live_participants_count: safeCount
  };
  if (extra.participants_count != null) {
    basePayload.participants_count = Number(extra.participants_count);
  }
  // Participants only need the count; host/viewer panels need the id list.
  const participantPayload = JSON.stringify(basePayload);
  const hostPayload = JSON.stringify({
    ...basePayload,
    live_participant_ids: liveIds
  });

  const code = normalizeSessionCodeKey(sessionCode);
  if (!code) return;
  activeConnections.forEach((connSet, key) => {
    if (!key.startsWith(`${code}:`)) return;
    const role = key.slice(code.length + 1);
    const payload = role === "participant" ? participantPayload : hostPayload;
    connSet.forEach((ws) => {
      if (ws.readyState === 1) {
        ws.send(payload);
      }
    });
  });
}

function scheduleParticipantPresenceNotify(sessionCode) {
  if (!sessionCode) return;
  const existing = participantPresenceNotifyTimers.get(sessionCode);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    participantPresenceNotifyTimers.delete(sessionCode);
    notifyParticipantPresence(sessionCode);
  }, PARTICIPANT_PRESENCE_DEBOUNCE_MS);
  participantPresenceNotifyTimers.set(sessionCode, timer);
}

module.exports = {
  setupWebSocketServer,
  send,
  broadcast,
  broadcastToSession,
  broadcastResponse,
  notifySessionUpdate,
  notifyQuestionChange,
  notifyQuestionSubmissionsClosed,
  notifyAllQuestionsSubmissionsClosed,
  notifyQuestionReattemptOpened,
  notifyAnswerRevealed,
  notifyQuestionLeaderboardVisibility,
  notifyLeaderboard,
  notifyRankingResponseSubmitted,
  notifyMatchResponseSubmitted,
  notifySessionSettings,
  notifyParticipantJoined,
  notifyParticipantAnticheat,
  kickOtherParticipantSockets,
  notifyParticipantPresence,
  scheduleParticipantPresenceNotify,
  notifySessionProgress,
  notifyPresentSlideChanged,
  getLiveResults,
  getSessionProgress,
  getConnectionCount,
  closeMatchingConnections,
  closeAllSessionConnections,
  closeConnectionsByIp,
  terminateSessionRealtime,
  invalidateSessionStatusCache,
  resolveSessionStatusForWs,
  ADMIN_CLOSE_CODE,
  SESSION_TERMINATED_CODE,
  IP_BLOCKED_CODE,
  countLiveUniqueParticipantsForSessionCode,
  getLiveUniqueParticipantIdsForSessionCode,
  countLiveParticipantConnectionsForSessionCodes,
  countLiveParticipantConnectionsBySessionCodeMap,
  activeConnections
};
