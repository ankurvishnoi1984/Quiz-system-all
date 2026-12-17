const { sequelize } = require("../config/database");
const env = require("../config/env");
const {
  normalizePresentModeSettings
} = require("../utils/presentModeSettings");
const {
  normalizeParticipantTheme,
  normalizeCustomThemeColors,
  normalizePresentThemeMode,
  CUSTOM_PARTICIPANT_THEME
} = require("../utils/participantTheme");
const { normalizeSessionLogoPlacement } = require("../utils/sessionLogo");
const { normalizeTimezone, DEFAULT_TIMEZONE } = require("../utils/userLocale");

function normalizeThemeCustomForTheme(themeId, customInput, existingCustom) {
  if (themeId === CUSTOM_PARTICIPANT_THEME) {
    if (customInput !== undefined) {
      if (customInput == null) return normalizeCustomThemeColors(null);
      return normalizeCustomThemeColors(customInput);
    }
    return existingCustom != null
      ? normalizeCustomThemeColors(existingCustom)
      : normalizeCustomThemeColors(null);
  }
  if (customInput !== undefined) {
    if (customInput == null) return null;
    return normalizeCustomThemeColors(customInput);
  }
  return existingCustom != null ? normalizeCustomThemeColors(existingCustom) : existingCustom;
}
const { normalizeTimerSoundFields } = require("../utils/timerSound");
const {
  DEFAULT_LEADERBOARD_TOP_N,
  normalizeLeaderboardTopN
} = require("../utils/leaderboardTopN");
const {
  resolveJoinAllowlistFields,
  assertJoinAllowlist
} = require("../utils/joinAllowlist");
const { resolveCustomerMatchFields } = require("../utils/customerMatch");
const {
  Session,
  Department,
  User,
  Participant,
  Client,
  Question,
  QuestionOption,
  Response
} = require("../models");
const {
  isMultiNavTimedJoinClosed,
  isSessionQuizTotalTimeEnabled,
  MULTI_NAV_TIMED_JOIN_CLOSED_MESSAGE
} = require("../utils/sessionFlags");
const { logEvent } = require("./error-log.service");
const { sessionEventsTotal } = require("../config/metrics");
const {
  assertParticipantCapacity,
  assertSessionAcceptingJoin,
  finalizeParticipantJoin,
  findParticipantByDeviceFingerprint,
  findParticipantByJoinIdentity,
  normalizeParticipantEmail,
  normalizeParticipantMobile,
  wantsFreshParticipantIdentity,
  normalizeParticipantNickname
} = require("./participant.service");
const {
  isContactJoinType,
  isSessionJoinOtpRequired,
  assertSessionJoinIdentityFields,
  assertSessionJoinOtpToken
} = require("./otp.service");
const {
  resolveJoinOtpRequired,
  normalizeTabSwitchBlockAfter
} = require("../validators/session.validator");
const { resolveCertificateFields } = require("../utils/certificateLayout");
const { isValidMobile } = require("../utils/phone");
const {
  canAccessDepartment,
  assertSessionWriteAccess
} = require("../config/data-scope");
const { getDataScope } = require("../config/user-rights");
const {
  getPlanJoinBlock,
  notifyHostPlanLimitIfNeeded,
  reservePlanJoinSlot,
  assertHostCanRunSessions,
  assertSessionQuestionCapacity
} = require("./plan.service");
const {
  provisionSessionAdminForSession,
  attachSessionAdminCredentials,
  deactivateSessionAdminForSession,
  ensureSessionAdminOnSession
} = require("./session-admin.service");

async function getDepartmentOrThrow(deptId) {
  const department = await Department.findByPk(deptId);
  if (!department) {
    const error = new Error("Department not found");
    error.statusCode = 404;
    throw error;
  }
  return department;
}

async function getSessionOrThrow(sessionId) {
  const session = await Session.findByPk(sessionId, {
    include: [
      {
        model: Department,
        include: [{ model: Client, attributes: ["client_id", "name", "slug"] }]
      },
      { model: User, attributes: ["user_id", "full_name", "email", "role"] },
      {
        model: User,
        as: "sessionAdmin",
        attributes: ["user_id", "email", "full_name", "role", "is_active"],
        required: false
      }
    ]
  });

  if (!session) {
    const error = new Error("Session not found");
    error.statusCode = 404;
    throw error;
  }

  return session;
}

async function generateSessionCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let attempt = 0; attempt < 7; attempt += 1) {
    let code = "";
    for (let i = 0; i < 6; i += 1) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    const exists = await Session.findOne({ where: { session_code: code } });
    if (!exists) return code;
  }
  const error = new Error("Unable to generate unique session code");
  error.statusCode = 500;
  throw error;
}

async function listDepartmentSessions({ deptId, status, user }) {
  const department = await getDepartmentOrThrow(deptId);
  if (!canAccessDepartment(user, department)) {
    const error = new Error("Forbidden: department access denied");
    error.statusCode = 403;
    throw error;
  }

  const where = { dept_id: deptId };
  if (status) where.status = status;
  if (user?.role === "session_admin") {
    where.session_admin_user_id = user.user_id;
  } else if (getDataScope(user) === "own_sessions") {
    where.host_id = user.user_id;
  }

  const sessions = await Session.findAll({
    where,
    include: [
      { model: User, attributes: ["user_id", "full_name", "email"] },
      {
        model: User,
        as: "sessionAdmin",
        attributes: ["user_id", "email", "full_name", "role", "is_active"],
        required: false
      }
    ],
    order: [["session_id", "DESC"]]
  });

  const withParticipantCounts = await Promise.all(
    sessions.map(async (session) => {
      const [participantsCount, questionCount, responses] = await Promise.all([
        Participant.count({
          where: { session_id: session.session_id }
        }),
        Question.count({
          where: { session_id: session.session_id }
        }),
        Response.findAll({
          where: { session_id: session.session_id },
          attributes: ["participant_id", "question_id"]
        })
      ]);

      const uniqueQuestionSets = new Map();
      responses.forEach((row) => {
        const key = Number(row.participant_id);
        if (!uniqueQuestionSets.has(key)) uniqueQuestionSets.set(key, new Set());
        uniqueQuestionSets.get(key).add(Number(row.question_id));
      });

      let completedParticipants = 0;
      if (questionCount > 0) {
        uniqueQuestionSets.forEach((qSet) => {
          if (qSet.size >= questionCount) completedParticipants += 1;
        });
      }

      const completionProgress =
        participantsCount > 0 ? Math.round((completedParticipants / participantsCount) * 100) : 0;

      const plain = {
        ...session.toJSON(),
        participants_count: participantsCount,
        completed_participants: completedParticipants,
        completion_progress: completionProgress,
        question_count: questionCount
      };
      return attachSessionAdminCredentials(plain);
    })
  );

  return Promise.all(withParticipantCounts);
}

async function createSession({ deptId, input, user }) {
  const department = await getDepartmentOrThrow(deptId);
  if (!canAccessDepartment(user, department)) {
    const error = new Error("Forbidden: department access denied");
    error.statusCode = 403;
    throw error;
  }

  const host = await User.findByPk(Number(input.host_id));
  if (!host || !host.is_active) {
    const error = new Error("Host user not found or inactive");
    error.statusCode = 404;
    throw error;
  }

  await assertHostCanRunSessions(host.user_id);

  if (
    user.role !== "super_admin" &&
    Number(host.dept_id) !== Number(deptId)
  ) {
    const error = new Error("Host must belong to the same department");
    error.statusCode = 400;
    throw error;
  }

   const sessionCode = await generateSessionCode();
   const sessionTimezone = normalizeTimezone(host.timezone || DEFAULT_TIMEZONE);
   const session = await Session.create({
     dept_id: Number(deptId),
     host_id: Number(input.host_id),
     title: input.title.trim(),
     description: input.description || null,
     scheduled_date: input.scheduled_date || null,
     scheduled_time: input.scheduled_time || null,
     auto_end_enabled: Boolean(input.auto_end_enabled),
     auto_end_date: input.auto_end_enabled ? input.auto_end_date || null : null,
     auto_end_time: input.auto_end_enabled ? input.auto_end_time || null : null,
     timezone: sessionTimezone,
     session_code: sessionCode,
     status: "draft",
     join_type: input.join_type ?? 'name',
     join_otp_required: resolveJoinOtpRequired(
       input.join_type ?? "name",
       input.join_otp_required
     ),
     ...resolveJoinAllowlistFields(input, {
       joinType: input.join_type ?? "name"
     }),
     ...resolveCustomerMatchFields(input),
     max_participants: input.max_participants || 2000,
     show_results_to_participants: input.show_results_to_participants ?? true,
     allow_late_join: false,
     join_locked: false,
     tab_switch_detection_enabled: Boolean(input.tab_switch_detection_enabled),
     tab_switch_block_after: normalizeTabSwitchBlockAfter(
       Boolean(input.tab_switch_detection_enabled),
       input.tab_switch_block_after
     ),
     single_device_join_enabled:
       input.single_device_join_enabled !== undefined
         ? Boolean(input.single_device_join_enabled)
         : env.sessionDefaultSingleDeviceJoin,
     auto_email_report_on_end:
       input.auto_email_report_on_end !== undefined
         ? Boolean(input.auto_email_report_on_end)
         : env.sessionDefaultAutoEmailReportOnEnd,
     report_email_sent_at: null,
     leaderboard_enabled: input.leaderboard_enabled ?? false,
     current_rankings_enabled: false,
     leaderboard_top_n:
       input.leaderboard_top_n !== undefined
         ? normalizeLeaderboardTopN(input.leaderboard_top_n)
         : DEFAULT_LEADERBOARD_TOP_N,
     survey_results_enabled: input.survey_results_enabled ?? false,
     show_participant_count: input.show_participant_count ?? false,
     show_session_title: input.show_session_title ?? true,
     show_app_logo: input.show_app_logo ?? true,
     show_question_leaderboard: input.show_question_leaderboard ?? false,
     participant_navigation_enabled:
       input.participant_navigation_enabled !== undefined
         ? Boolean(input.participant_navigation_enabled)
         : false,
     quiz_total_time_minutes:
       input.participant_navigation_enabled && input.quiz_total_time_minutes != null
         ? Number(input.quiz_total_time_minutes)
         : null,
     quiz_total_question_timers_enabled: Boolean(
       input.participant_navigation_enabled &&
         input.quiz_total_time_minutes != null &&
         Number(input.quiz_total_time_minutes) > 0 &&
         input.quiz_total_question_timers_enabled
     ),
     quiz_total_time_synced: Boolean(
       input.participant_navigation_enabled &&
         input.quiz_total_time_minutes != null &&
         Number(input.quiz_total_time_minutes) > 0 &&
         input.quiz_total_time_synced
     ),
     random_question_order_enabled:
       input.participant_navigation_enabled && Boolean(input.random_question_order_enabled),
     builder_mode: input.builder_mode === "advanced" ? "advanced" : "normal",
     questions_per_participant:
       input.builder_mode === "advanced" && input.questions_per_participant != null
         ? Number(input.questions_per_participant)
         : null,
     advanced_selection_mode:
       input.builder_mode === "advanced" &&
       input.advanced_selection_mode === "random_from_selected"
         ? "random_from_selected"
         : "random_all",
     response_time_score_bands:
       input.response_time_score_bands != null ? input.response_time_score_bands : null,
     qr_code_url: input.qr_code_url || null,
     logo_url:
       input.logo_url != null && String(input.logo_url).trim()
         ? String(input.logo_url).trim()
         : null,
     session_logo_placement: normalizeSessionLogoPlacement(
       input.session_logo_placement ?? input.sessionLogoPlacement
     ),
     waiting_screen_image_url:
       input.waiting_screen_image_url != null &&
       String(input.waiting_screen_image_url).trim()
         ? String(input.waiting_screen_image_url).trim()
         : null,
     waiting_screen_media_type: (() => {
       const url =
         input.waiting_screen_image_url != null &&
         String(input.waiting_screen_image_url).trim()
           ? String(input.waiting_screen_image_url).trim()
           : null;
       if (!url) return null;
       const type =
         input.waiting_screen_media_type != null &&
         String(input.waiting_screen_media_type).trim()
           ? String(input.waiting_screen_media_type).trim()
           : null;
       return type || "image";
     })(),
     thanks_screen_image_url:
       input.thanks_screen_image_url != null &&
       String(input.thanks_screen_image_url).trim()
         ? String(input.thanks_screen_image_url).trim()
         : null,
     ...resolveCertificateFields(input),
     participant_theme: normalizeParticipantTheme(input.participant_theme),
     participant_theme_custom:
       normalizeParticipantTheme(input.participant_theme) === CUSTOM_PARTICIPANT_THEME
         ? normalizeCustomThemeColors(
             input.participant_theme_custom ?? input.participantThemeCustom
           )
         : input.participant_theme_custom != null
           ? normalizeCustomThemeColors(input.participant_theme_custom)
           : null,
     present_mode_settings: normalizePresentModeSettings(input.present_mode_settings),
     present_theme_mode: normalizePresentThemeMode(
       input.present_theme_mode ?? input.presentThemeMode
     ),
     present_theme: normalizeParticipantTheme(
       input.present_theme ?? input.presentTheme
     ),
     present_theme_custom: (() => {
       const theme = normalizeParticipantTheme(
         input.present_theme ?? input.presentTheme
       );
       const custom =
         input.present_theme_custom ?? input.presentThemeCustom;
       if (theme === CUSTOM_PARTICIPANT_THEME) {
         return normalizeCustomThemeColors(custom);
       }
       return custom != null ? normalizeCustomThemeColors(custom) : null;
     })()
   });

   await provisionSessionAdminForSession({ session, host });
   const created = await attachSessionAdminCredentials(
     await getSessionOrThrow(session.session_id)
   );
   try {
     sessionEventsTotal.inc({ event: "session_created" });
     logEvent({
       event: "session_created",
       source: "api",
       message: `session_created ${created.session_code}`,
       session_id: created.session_id,
       extra: {
         session_code: created.session_code,
         status: created.status,
         dept_id: created.dept_id,
         host_id: created.host_id
       }
     });
   } catch (_) {
     /* ignore */
   }
   return created;
}

/**
 * Creates a new draft session and copies all questions + options from the source session.
 */
async function duplicateSession({ sourceSessionId, user, input = {} }) {
  const source = await getSessionOrThrow(sourceSessionId);
  assertSessionWriteAccess(user, source);

  let hostId = Number(source.host_id);
  if (input.host_id != null && input.host_id !== "") {
    hostId = Number(input.host_id);
    if (Number.isNaN(hostId)) {
      const error = new Error("host_id must be a number");
      error.statusCode = 400;
      throw error;
    }
    const host = await User.findByPk(hostId);
    if (!host || !host.is_active) {
      const error = new Error("Host user not found or inactive");
      error.statusCode = 404;
      throw error;
    }
    if (
      user.role !== "super_admin" &&
      Number(host.dept_id) !== Number(source.dept_id)
    ) {
      const error = new Error("Host must belong to the same department as the session");
      error.statusCode = 400;
      throw error;
    }
  }
  const [sourceHost, targetHost] = await Promise.all([
    User.findByPk(source.host_id, { attributes: ["user_id", "parent_id"] }),
    User.findByPk(hostId, { attributes: ["user_id", "parent_id", "timezone"] })
  ]);
  const preserveBankSource =
    Number(sourceHost?.parent_id || sourceHost?.user_id) ===
    Number(targetHost?.parent_id || targetHost?.user_id);

  await assertHostCanRunSessions(hostId);

  const sourceQuestionCount = await Question.count({
    where: { session_id: sourceSessionId }
  });
  await assertSessionQuestionCapacity({
    hostId,
    absoluteCount: sourceQuestionCount
  });

  const rawTitle =
    typeof input.title === "string" && input.title.trim().length > 0
      ? input.title.trim()
      : `${source.title} (Copy)`;
  const title = rawTitle.slice(0, 255);

  const transaction = await sequelize.transaction();
  try {
    const sessionCode = await generateSessionCode();
    const cloneTimezone = normalizeTimezone(targetHost?.timezone || DEFAULT_TIMEZONE);
    const newSession = await Session.create(
      {
        dept_id: source.dept_id,
        host_id: hostId,
        title,
        description: source.description,
        scheduled_date: source.scheduled_date || null,
        scheduled_time: source.scheduled_time || null,
        auto_end_enabled: Boolean(source.auto_end_enabled),
        auto_end_date: source.auto_end_enabled ? source.auto_end_date || null : null,
        auto_end_time: source.auto_end_enabled ? source.auto_end_time || null : null,
        timezone: cloneTimezone,
        session_code: sessionCode,
        status: "draft",
        join_type: source.join_type || "name",
        join_otp_required: resolveJoinOtpRequired(
          source.join_type || "name",
          source.join_otp_required
        ),
        ...resolveJoinAllowlistFields(
          {
            join_allowlist_enabled: source.join_allowlist_enabled,
            join_allowlist: source.join_allowlist
          },
          { joinType: source.join_type || "name" }
        ),
        ...resolveCustomerMatchFields({
          customer_match_enabled: source.customer_match_enabled,
          customer_match_wc_code: source.customer_match_wc_code,
          customer_match_zones: source.customer_match_zones
        }),
        max_participants: source.max_participants ?? 2000,
        show_results_to_participants: source.show_results_to_participants ?? true,
        allow_late_join: source.allow_late_join ?? false,
        join_locked: false,
        tab_switch_detection_enabled: Boolean(source.tab_switch_detection_enabled),
        tab_switch_block_after: normalizeTabSwitchBlockAfter(
          Boolean(source.tab_switch_detection_enabled),
          source.tab_switch_block_after
        ),
        single_device_join_enabled: env.sessionDefaultSingleDeviceJoin,
        auto_email_report_on_end: env.sessionDefaultAutoEmailReportOnEnd,
        report_email_sent_at: null,
        leaderboard_enabled: source.leaderboard_enabled ?? false,
        current_rankings_enabled: false,
        leaderboard_top_n: normalizeLeaderboardTopN(
          source.leaderboard_top_n ?? DEFAULT_LEADERBOARD_TOP_N
        ),
        survey_results_enabled: source.survey_results_enabled ?? false,
        show_participant_count: source.show_participant_count ?? false,
        show_session_title: source.show_session_title ?? true,
        show_app_logo: source.show_app_logo ?? true,
        show_question_leaderboard: source.show_question_leaderboard ?? false,
        participant_navigation_enabled: source.participant_navigation_enabled ?? true,
        quiz_total_time_minutes: source.quiz_total_time_minutes ?? null,
        quiz_total_question_timers_enabled: Boolean(
          source.quiz_total_time_minutes != null &&
            Number(source.quiz_total_time_minutes) > 0 &&
            source.quiz_total_question_timers_enabled
        ),
        quiz_total_time_synced: Boolean(
          source.quiz_total_time_minutes != null &&
            Number(source.quiz_total_time_minutes) > 0 &&
            source.quiz_total_time_synced
        ),
        random_question_order_enabled: Boolean(source.random_question_order_enabled),
        builder_mode: source.builder_mode === "advanced" ? "advanced" : "normal",
        questions_per_participant:
          source.builder_mode === "advanced" ? source.questions_per_participant ?? null : null,
        advanced_selection_mode:
          source.builder_mode === "advanced"
            ? source.advanced_selection_mode || "random_all"
            : "random_all",
        response_time_score_bands: source.response_time_score_bands ?? null,
        qr_code_url: null,
        logo_url: source.logo_url || null,
        session_logo_placement: normalizeSessionLogoPlacement(
          source.session_logo_placement
        ),
        waiting_screen_image_url: source.waiting_screen_image_url || null,
        waiting_screen_media_type: source.waiting_screen_image_url
          ? source.waiting_screen_media_type || "image"
          : null,
        thanks_screen_image_url: source.thanks_screen_image_url || null,
        ...resolveCertificateFields({
          certificate_enabled: source.certificate_enabled,
          certificate_template_url: source.certificate_template_url,
          certificate_custom_font_url: source.certificate_custom_font_url,
          certificate_name_layout: source.certificate_name_layout,
          certificate_download_enabled: false
        }),
        participant_theme: normalizeParticipantTheme(source.participant_theme),
        participant_theme_custom:
          normalizeParticipantTheme(source.participant_theme) === CUSTOM_PARTICIPANT_THEME
            ? normalizeCustomThemeColors(source.participant_theme_custom)
            : source.participant_theme_custom != null
              ? normalizeCustomThemeColors(source.participant_theme_custom)
              : null,
        present_mode_settings: normalizePresentModeSettings(source.present_mode_settings),
        present_theme_mode: normalizePresentThemeMode(source.present_theme_mode),
        present_theme: normalizeParticipantTheme(source.present_theme),
        present_theme_custom:
          normalizeParticipantTheme(source.present_theme) === CUSTOM_PARTICIPANT_THEME
            ? normalizeCustomThemeColors(source.present_theme_custom)
            : source.present_theme_custom != null
              ? normalizeCustomThemeColors(source.present_theme_custom)
              : null
      },
      { transaction }
    );

    const { QuestionSet } = require("../models");
    const sourceSets = await QuestionSet.findAll({
      where: { session_id: sourceSessionId },
      order: [
        ["display_order", "ASC"],
        ["set_id", "ASC"]
      ],
      transaction
    });
    const setIdMap = new Map();
    for (const sourceSet of sourceSets) {
      const copied = await QuestionSet.create(
        {
          session_id: newSession.session_id,
          name: sourceSet.name,
          display_order: sourceSet.display_order
        },
        { transaction }
      );
      setIdMap.set(Number(sourceSet.set_id), copied.set_id);
    }

    const questions = await Question.findAll({
      where: { session_id: sourceSessionId },
      include: [{ model: QuestionOption }],
      order: [
        ["display_order", "ASC"],
        [QuestionOption, "display_order", "ASC"]
      ],
      transaction
    });

    for (const q of questions) {
      const isPoll = q.question_type === "poll";
      const isSurvey = q.question_type === "survey";
      const isEmojiReaction = q.question_type === "emoji_reaction";
      const isNonScored = isPoll || isSurvey || isEmojiReaction;

      const newQuestion = await Question.create(
        {
          session_id: newSession.session_id,
          dept_id: newSession.dept_id,
          question_type: q.question_type,
          question_text: q.question_text,
          media_url: q.media_url,
          media_type: q.media_type,
          media_thumbnail_url: q.media_thumbnail_url,
          is_quiz_mode: isNonScored ? false : q.is_quiz_mode ?? false,
          points_value: isNonScored ? 0 : q.points_value ?? 10,
          time_limit_seconds: isSurvey ? null : q.time_limit_seconds,
          ...normalizeTimerSoundFields(
            isSurvey
              ? {
                  time_limit_seconds: null,
                  timer_sound_key: "classic",
                  timer_sound_url: null,
                  timer_ending_sound_key: "classic",
                  timer_ending_sound_url: null,
                  timer_sound_start_seconds: null
                }
              : {
                  time_limit_seconds: q.time_limit_seconds,
                  timer_sound_key: q.timer_sound_key,
                  timer_sound_url: q.timer_sound_url,
                  timer_ending_sound_key: q.timer_ending_sound_key,
                  timer_ending_sound_url: q.timer_ending_sound_url,
                  timer_sound_start_seconds: q.timer_sound_start_seconds
                }
          ),
          allow_multiple_select: q.allow_multiple_select ?? false,
          survey_subtype: isSurvey ? q.survey_subtype || null : null,
          rating_min: q.rating_min ?? 1,
          rating_max: q.rating_max ?? 10,
          rating_min_label: q.rating_min_label,
          rating_max_label: q.rating_max_label,
          is_live: false,
          show_leaderboard: false,
          display_order: q.display_order,
          template_id: q.template_id || null,
          source_bank_question_id: preserveBankSource
            ? q.source_bank_question_id || null
            : null,
          set_id: q.set_id ? setIdMap.get(Number(q.set_id)) || null : null,
          pool_eligible: q.pool_eligible !== false
        },
        { transaction }
      );

      let rawOpts = q.QuestionOptions || q.question_options;
      if (!rawOpts || rawOpts.length === 0) {
        rawOpts = await QuestionOption.findAll({
          where: { question_id: q.question_id },
          order: [["display_order", "ASC"]],
          transaction
        });
      }
      if (rawOpts.length > 0) {
        await QuestionOption.bulkCreate(
          rawOpts.map((o, idx) => ({
            question_id: newQuestion.question_id,
            option_text: o.option_text,
            media_url: o.media_url || null,
            is_correct: isNonScored ? false : o.is_correct ?? false,
            display_order: o.display_order != null ? o.display_order : idx + 1
          })),
          { transaction }
        );
      }
    }

    await transaction.commit();
    const created = await getSessionOrThrow(newSession.session_id);
    const targetHostUser = await User.findByPk(hostId, {
      attributes: ["user_id", "parent_id", "client_id", "dept_id"]
    });
    await provisionSessionAdminForSession({ session: created, host: targetHostUser });
    return attachSessionAdminCredentials(await getSessionOrThrow(created.session_id));
  } catch (err) {
    await transaction.rollback();
    throw err;
  }
}

async function getSessionById({ sessionId, user }) {
  const session = await getSessionOrThrow(sessionId);
  assertSessionWriteAccess(user, session);
  if (user?.role !== "session_admin" && !session.session_admin_user_id) {
    return ensureSessionAdminOnSession(session);
  }
  return attachSessionAdminCredentials(session);
}

async function updateSession({ sessionId, input, user }) {
  const session = await getSessionOrThrow(sessionId);
  assertSessionWriteAccess(user, session);
  await assertHostCanRunSessions(session.host_id);

  const liveSettingsOnly = [
    "leaderboard_enabled",
    "current_rankings_enabled",
    "leaderboard_top_n",
    "survey_results_enabled",
    "show_participant_count",
    "show_session_title",
    "show_app_logo",
    "title",
    "logo_url",
    "session_logo_placement",
    "waiting_screen_image_url",
    "waiting_screen_media_type",
    "thanks_screen_image_url",
    "present_mode_settings",
    "participant_theme",
    "participant_theme_custom",
    "present_theme_mode",
    "present_theme",
    "present_theme_custom",
    "join_locked",
    "tab_switch_detection_enabled",
    "tab_switch_block_after",
    "single_device_join_enabled",
    "auto_email_report_on_end",
    "certificate_download_enabled"
  ];
  // Controller may inject timezone for auto-end validation; it is not persisted on update.
  const liveIgnoredKeys = new Set(["timezone"]);
  const inputKeys = Object.keys(input || {}).filter((key) => !liveIgnoredKeys.has(key));

  if (session.status !== "draft") {
    const disallowed = inputKeys.filter((key) => !liveSettingsOnly.includes(key));
    if (disallowed.length > 0) {
      const error = new Error(
        "Only session title, logo, present mode settings, participant/present theme, rankings, survey results, and participant count settings can be updated while the session is live"
      );
      error.statusCode = 400;
      throw error;
    }
  }

  const nextParticipantNavigationEnabled =
    input.participant_navigation_enabled !== undefined
      ? Boolean(input.participant_navigation_enabled)
      : session.participant_navigation_enabled;

  let nextQuizTotalTimeMinutes = session.quiz_total_time_minutes;
  if (!nextParticipantNavigationEnabled) {
    nextQuizTotalTimeMinutes = null;
  } else if (input.quiz_total_time_minutes !== undefined) {
    nextQuizTotalTimeMinutes =
      input.quiz_total_time_minutes == null || input.quiz_total_time_minutes === ""
        ? null
        : Number(input.quiz_total_time_minutes);
  }

  let nextQuizTotalQuestionTimersEnabled = Boolean(session.quiz_total_question_timers_enabled);
  if (
    !nextParticipantNavigationEnabled ||
    nextQuizTotalTimeMinutes == null ||
    !(Number(nextQuizTotalTimeMinutes) > 0)
  ) {
    nextQuizTotalQuestionTimersEnabled = false;
  } else if (input.quiz_total_question_timers_enabled !== undefined) {
    nextQuizTotalQuestionTimersEnabled = Boolean(input.quiz_total_question_timers_enabled);
  }

  let nextQuizTotalTimeSynced = Boolean(session.quiz_total_time_synced);
  if (
    !nextParticipantNavigationEnabled ||
    nextQuizTotalTimeMinutes == null ||
    !(Number(nextQuizTotalTimeMinutes) > 0)
  ) {
    nextQuizTotalTimeSynced = false;
  } else if (input.quiz_total_time_synced !== undefined) {
    nextQuizTotalTimeSynced = Boolean(input.quiz_total_time_synced);
  }

  const nextRandomQuestionOrderEnabled = !nextParticipantNavigationEnabled
    ? false
    : input.random_question_order_enabled !== undefined
      ? Boolean(input.random_question_order_enabled)
      : session.random_question_order_enabled;

  const nextBuilderMode =
    input.builder_mode !== undefined
      ? input.builder_mode === "advanced"
        ? "advanced"
        : "normal"
      : session.builder_mode || "normal";

  let nextQuestionsPerParticipant = session.questions_per_participant;
  let nextAdvancedSelectionMode = session.advanced_selection_mode || "random_all";
  let nextResponseTimeScoreBands = session.response_time_score_bands;
  if (nextBuilderMode === "normal") {
    nextQuestionsPerParticipant = null;
    nextAdvancedSelectionMode = "random_all";
  } else {
    if (input.questions_per_participant !== undefined) {
      nextQuestionsPerParticipant =
        input.questions_per_participant == null || input.questions_per_participant === ""
          ? null
          : Number(input.questions_per_participant);
    }
    if (input.advanced_selection_mode !== undefined) {
      nextAdvancedSelectionMode =
        input.advanced_selection_mode === "random_from_selected"
          ? "random_from_selected"
          : "random_all";
    }
  }
  if (input.response_time_score_bands !== undefined) {
    nextResponseTimeScoreBands = input.response_time_score_bands;
  }

  Object.assign(session, {
    title: input.title !== undefined ? input.title : session.title,
    description: input.description !== undefined ? input.description : session.description,
    is_anonymous_default:
      input.is_anonymous_default !== undefined
        ? Boolean(input.is_anonymous_default)
        : session.is_anonymous_default,
    max_participants:
      input.max_participants !== undefined
        ? Number(input.max_participants)
        : session.max_participants,
    show_results_to_participants:
      input.show_results_to_participants !== undefined
        ? Boolean(input.show_results_to_participants)
        : session.show_results_to_participants,
    ...(() => {
      let nextLeaderboard =
        input.leaderboard_enabled !== undefined
          ? Boolean(input.leaderboard_enabled)
          : Boolean(session.leaderboard_enabled);
      let nextCurrent =
        input.current_rankings_enabled !== undefined
          ? Boolean(input.current_rankings_enabled)
          : Boolean(session.current_rankings_enabled);
      // Mutually exclusive participant ranking screens.
      if (input.current_rankings_enabled === true) {
        nextCurrent = true;
        nextLeaderboard = false;
      } else if (input.leaderboard_enabled === true) {
        nextLeaderboard = true;
        nextCurrent = false;
      }
      return {
        leaderboard_enabled: nextLeaderboard,
        current_rankings_enabled: nextCurrent
      };
    })(),
    leaderboard_top_n:
      input.leaderboard_top_n !== undefined
        ? normalizeLeaderboardTopN(input.leaderboard_top_n)
        : normalizeLeaderboardTopN(session.leaderboard_top_n),
    survey_results_enabled:
      input.survey_results_enabled !== undefined
        ? Boolean(input.survey_results_enabled)
        : session.survey_results_enabled,
    join_locked:
      input.join_locked !== undefined
        ? Boolean(input.join_locked)
        : Boolean(session.join_locked),
    tab_switch_detection_enabled:
      input.tab_switch_detection_enabled !== undefined
        ? Boolean(input.tab_switch_detection_enabled)
        : Boolean(session.tab_switch_detection_enabled),
    tab_switch_block_after: (() => {
      const detectionEnabled =
        input.tab_switch_detection_enabled !== undefined
          ? Boolean(input.tab_switch_detection_enabled)
          : Boolean(session.tab_switch_detection_enabled);
      // Prefer explicit payload; otherwise keep existing session value (Live toggle
      // only sends tab_switch_detection_enabled and must not wipe a custom limit).
      const rawBlockAfter =
        input.tab_switch_block_after !== undefined
          ? input.tab_switch_block_after
          : session.tab_switch_block_after;
      return normalizeTabSwitchBlockAfter(detectionEnabled, rawBlockAfter);
    })(),
    single_device_join_enabled:
      input.single_device_join_enabled !== undefined
        ? Boolean(input.single_device_join_enabled)
        : Boolean(session.single_device_join_enabled),
    auto_email_report_on_end:
      input.auto_email_report_on_end !== undefined
        ? Boolean(input.auto_email_report_on_end)
        : session.auto_email_report_on_end !== false,
    ...(() => {
      const certInputTouches =
        input.certificate_enabled !== undefined ||
        input.certificate_template_url !== undefined ||
        input.certificate_custom_font_url !== undefined ||
        input.certificate_name_layout !== undefined ||
        input.certificate_download_enabled !== undefined;
      if (!certInputTouches) {
        return {
          certificate_enabled: Boolean(session.certificate_enabled),
          certificate_template_url: session.certificate_template_url || null,
          certificate_custom_font_url: session.certificate_custom_font_url || null,
          certificate_name_layout: session.certificate_name_layout || null,
          certificate_download_enabled: Boolean(session.certificate_download_enabled)
        };
      }
      // Live-only download toggle: keep template/layout, flip flag only.
      if (
        session.status !== "draft" &&
        input.certificate_download_enabled !== undefined &&
        input.certificate_enabled === undefined &&
        input.certificate_template_url === undefined &&
        input.certificate_custom_font_url === undefined &&
        input.certificate_name_layout === undefined
      ) {
        return {
          certificate_enabled: Boolean(session.certificate_enabled),
          certificate_template_url: session.certificate_template_url || null,
          certificate_custom_font_url: session.certificate_custom_font_url || null,
          certificate_name_layout: session.certificate_name_layout || null,
          certificate_download_enabled: Boolean(input.certificate_download_enabled)
        };
      }
      return resolveCertificateFields(input, {
        forUpdate: true,
        existing: session
      });
    })(),
    show_participant_count:
      input.show_participant_count !== undefined
        ? Boolean(input.show_participant_count)
        : session.show_participant_count,
    show_session_title:
      input.show_session_title !== undefined
        ? Boolean(input.show_session_title)
        : session.show_session_title,
    show_app_logo:
      input.show_app_logo !== undefined
        ? Boolean(input.show_app_logo)
        : session.show_app_logo,
    show_question_leaderboard:
      input.show_question_leaderboard !== undefined
        ? Boolean(input.show_question_leaderboard)
        : session.show_question_leaderboard,
    participant_navigation_enabled:
      input.participant_navigation_enabled !== undefined
        ? Boolean(input.participant_navigation_enabled)
        : session.participant_navigation_enabled,
    quiz_total_time_minutes: nextQuizTotalTimeMinutes,
    quiz_total_question_timers_enabled: nextQuizTotalQuestionTimersEnabled,
    quiz_total_time_synced: nextQuizTotalTimeSynced,
    random_question_order_enabled: nextRandomQuestionOrderEnabled,
    builder_mode: nextBuilderMode,
    questions_per_participant: nextQuestionsPerParticipant,
    advanced_selection_mode: nextAdvancedSelectionMode,
    response_time_score_bands: nextResponseTimeScoreBands,
    join_type:
      input.join_type !== undefined ? input.join_type : session.join_type,
    join_otp_required: (() => {
      const nextJoinType =
        input.join_type !== undefined ? input.join_type : session.join_type;
      const nextOtpFlag =
        input.join_otp_required !== undefined
          ? input.join_otp_required
          : session.join_otp_required;
      return resolveJoinOtpRequired(nextJoinType, nextOtpFlag);
    })(),
    ...(() => {
      const nextJoinType =
        input.join_type !== undefined ? input.join_type : session.join_type;
      if (
        input.join_allowlist_enabled === undefined &&
        input.join_allowlist === undefined &&
        input.join_type === undefined
      ) {
        return {};
      }
      return resolveJoinAllowlistFields(input, {
        joinType: nextJoinType,
        previous: session
      });
    })(),
    ...(() => {
      if (
        input.customer_match_enabled === undefined &&
        input.customer_match_wc_code === undefined &&
        input.customer_match_zones === undefined &&
        input.customer_match_zone === undefined
      ) {
        return {};
      }
      return resolveCustomerMatchFields(input, { previous: session });
    })(),
    scheduled_date:
      input.scheduled_date !== undefined ? input.scheduled_date || null : session.scheduled_date,
    scheduled_time:
      input.scheduled_time !== undefined ? input.scheduled_time || null : session.scheduled_time,
    auto_end_enabled:
      input.auto_end_enabled !== undefined
        ? Boolean(input.auto_end_enabled)
        : session.auto_end_enabled,
    auto_end_date:
      input.auto_end_enabled !== undefined
        ? input.auto_end_enabled
          ? input.auto_end_date || null
          : null
        : session.auto_end_date,
    auto_end_time:
      input.auto_end_enabled !== undefined
        ? input.auto_end_enabled
          ? input.auto_end_time || null
          : null
        : session.auto_end_time,
    logo_url:
      input.logo_url !== undefined
        ? input.logo_url != null && String(input.logo_url).trim()
          ? String(input.logo_url).trim()
          : null
        : session.logo_url,
    session_logo_placement:
      input.session_logo_placement !== undefined
        ? normalizeSessionLogoPlacement(input.session_logo_placement)
        : normalizeSessionLogoPlacement(session.session_logo_placement),
    waiting_screen_image_url:
      input.waiting_screen_image_url !== undefined
        ? input.waiting_screen_image_url != null &&
          String(input.waiting_screen_image_url).trim()
          ? String(input.waiting_screen_image_url).trim()
          : null
        : session.waiting_screen_image_url,
    waiting_screen_media_type: (() => {
      const nextUrl =
        input.waiting_screen_image_url !== undefined
          ? input.waiting_screen_image_url != null &&
            String(input.waiting_screen_image_url).trim()
            ? String(input.waiting_screen_image_url).trim()
            : null
          : session.waiting_screen_image_url;
      if (!nextUrl) return null;
      if (input.waiting_screen_media_type !== undefined) {
        return input.waiting_screen_media_type != null &&
          String(input.waiting_screen_media_type).trim()
          ? String(input.waiting_screen_media_type).trim()
          : "image";
      }
      return session.waiting_screen_media_type || "image";
    })(),
    thanks_screen_image_url:
      input.thanks_screen_image_url !== undefined
        ? input.thanks_screen_image_url != null &&
          String(input.thanks_screen_image_url).trim()
          ? String(input.thanks_screen_image_url).trim()
          : null
        : session.thanks_screen_image_url,
    participant_theme:
      input.participant_theme !== undefined
        ? normalizeParticipantTheme(input.participant_theme)
        : normalizeParticipantTheme(session.participant_theme),
    participant_theme_custom: (() => {
      const nextTheme =
        input.participant_theme !== undefined
          ? normalizeParticipantTheme(input.participant_theme)
          : normalizeParticipantTheme(session.participant_theme);
      if (input.participant_theme_custom !== undefined) {
        if (input.participant_theme_custom == null) return null;
        return normalizeCustomThemeColors(input.participant_theme_custom);
      }
      if (nextTheme === CUSTOM_PARTICIPANT_THEME) {
        return session.participant_theme_custom != null
          ? normalizeCustomThemeColors(session.participant_theme_custom)
          : normalizeCustomThemeColors(null);
      }
      return session.participant_theme_custom != null
        ? normalizeCustomThemeColors(session.participant_theme_custom)
        : session.participant_theme_custom;
    })(),
    present_mode_settings:
      input.present_mode_settings !== undefined
        ? normalizePresentModeSettings(input.present_mode_settings)
        : session.present_mode_settings != null
          ? normalizePresentModeSettings(session.present_mode_settings)
          : session.present_mode_settings,
    present_theme_mode:
      input.present_theme_mode !== undefined
        ? normalizePresentThemeMode(input.present_theme_mode)
        : normalizePresentThemeMode(session.present_theme_mode),
    present_theme:
      input.present_theme !== undefined
        ? normalizeParticipantTheme(input.present_theme)
        : normalizeParticipantTheme(session.present_theme),
    present_theme_custom: (() => {
      const nextTheme =
        input.present_theme !== undefined
          ? normalizeParticipantTheme(input.present_theme)
          : normalizeParticipantTheme(session.present_theme);
      return normalizeThemeCustomForTheme(
        nextTheme,
        input.present_theme_custom,
        session.present_theme_custom
      );
    })()
  });

  await session.save();
  return session;
}

async function archiveSession({ sessionId, user }) {
  const session = await getSessionOrThrow(sessionId);
  assertSessionWriteAccess(user, session);
  session.status = "archived";
  await session.save();
  await deactivateSessionAdminForSession(session);
  try {
    sessionEventsTotal.inc({ event: "session_archived" });
    logEvent({
      event: "session_archived",
      source: "api",
      message: `session_archived ${session.session_code}`,
      session_id: session.session_id,
      extra: { session_code: session.session_code, status: session.status }
    });
  } catch (_) {
    /* ignore */
  }
  return attachSessionAdminCredentials(session);
}

/**
 * Clear host activation / reveal state on every question in a session.
 * Used when ending a session or resetting responses so Zoom + quiz hosts
 * do not keep stale Activate / Deactivate UI after the run is over.
 */
async function clearSessionQuestionHostState(sessionId, { transaction } = {}) {
  const questions = await Question.findAll({
    where: { session_id: sessionId },
    attributes: ["question_id", "is_live", "time_limit_seconds"],
    transaction
  });

  if (!questions.length) return [];

  await Question.update(
    {
      is_live: false,
      open_for_reattempt: false,
      answer_revealed: false,
      show_leaderboard: false,
      live_activated_at: null,
      submissions_closed: false
    },
    {
      where: { session_id: sessionId },
      transaction
    }
  );

  return questions.map((question) => ({
    question_id: Number(question.question_id),
    time_limit_seconds: question.time_limit_seconds ?? null,
    was_live: Boolean(question.is_live)
  }));
}

/**
 * Soft-delete all responses and participants for a session (no hard deletes).
 * Participants can rejoin as new records afterward.
 * Always moves the session back to draft and clears question live/reveal state
 * so it can be edited and relaunched cleanly.
 */
async function resetSessionResponses({ sessionId, user }) {
  const session = await getSessionOrThrow(sessionId);
  assertSessionWriteAccess(user, session);
  await assertHostCanRunSessions(session.host_id);

  if (session.status === "archived") {
    const error = new Error("Cannot reset responses for an archived session");
    error.statusCode = 400;
    throw error;
  }

  const previousStatus = session.status;
  const wasActive = previousStatus === "live" || previousStatus === "paused";

  const result = await sequelize.transaction(async (transaction) => {
    // Soft-delete only (paranoid models). Never pass force: true here.
    const [responsesCleared] = await Response.update(
      { deleted_at: new Date() },
      {
        where: {
          session_id: session.session_id,
          deleted_at: null
        },
        transaction,
        paranoid: false
      }
    );
    const [participantsCleared] = await Participant.update(
      { deleted_at: new Date() },
      {
        where: {
          session_id: session.session_id,
          deleted_at: null
        },
        transaction,
        paranoid: false
      }
    );

    const clearedQuestions = await clearSessionQuestionHostState(session.session_id, {
      transaction
    });

    session.status = "draft";
    session.started_at = null;
    if (Object.prototype.hasOwnProperty.call(session.dataValues, "ended_at")) {
      session.ended_at = null;
    }
    await session.save({ transaction });

    return {
      session_id: session.session_id,
      status: session.status,
      responses_cleared: responsesCleared,
      participants_cleared: participantsCleared,
      restored_to_draft: true,
      was_active: wasActive,
      previous_status: previousStatus,
      cleared_questions: clearedQuestions
    };
  });

  return result;
}

async function hideQuestionResultsForSession(sessionId) {
  const visibleQuestions = await Question.findAll({
    where: { session_id: sessionId, show_leaderboard: true },
    attributes: ["question_id"]
  });
  const hiddenQuestionIds = visibleQuestions.map((row) => Number(row.question_id));
  if (hiddenQuestionIds.length) {
    await Question.update(
      { show_leaderboard: false },
      { where: { session_id: sessionId, show_leaderboard: true } }
    );
  }
  return hiddenQuestionIds;
}

/** Close overall rankings, survey results, and per-question Show results when a session ends. */
async function clearParticipantFacingDisplaysOnEnd(session) {
  session.leaderboard_enabled = false;
  session.current_rankings_enabled = false;
  session.survey_results_enabled = false;
  const hiddenQuestionIds = await hideQuestionResultsForSession(session.session_id);
  session.hiddenQuestionResultIds = hiddenQuestionIds;
  return hiddenQuestionIds;
}

function queueSessionEndedReportEmail(sessionId) {
  try {
    const { sendSessionEndedReportEmail } = require("./email.service");
    const { logCaughtError } = require("./error-log.service");
    void sendSessionEndedReportEmail(sessionId).catch((err) => {
      console.warn("[session-report-email] Failed:", err.message);
      logCaughtError(err, {
        source: "session_report_email",
        message: err.message,
        code: "session_report_email"
      });
    });
  } catch (err) {
    console.warn("[session-report-email] Setup failed:", err.message);
  }
}

async function endSessionBySystem(session, endedAt = new Date()) {
  if (!session || !["live", "paused"].includes(session.status)) {
    return null;
  }

  session.status = "completed";
  session.ended_at = endedAt;
  session.clearedQuestions = await clearSessionQuestionHostState(session.session_id);
  await clearParticipantFacingDisplaysOnEnd(session);
  await session.save();
  queueSessionEndedReportEmail(session.session_id);
  return session;
}

async function transitionSessionStatus({ sessionId, user, action }) {
  const session = await getSessionOrThrow(sessionId);
  assertSessionWriteAccess(user, session);

  const transitions = {
    start: { from: ["draft", "paused"], to: "live" },
    pause: { from: ["live"], to: "paused" },
    resume: { from: ["paused"], to: "live" },
    end: { from: ["live", "paused"], to: "completed" }
  };
  const rule = transitions[action];

  if (!rule) {
    const error = new Error("Invalid session transition");
    error.statusCode = 400;
    throw error;
  }

  if (!rule.from.includes(session.status)) {
    const error = new Error(`Cannot ${action} a session in ${session.status} status`);
    error.statusCode = 400;
    throw error;
  }

  if (action === "start" || action === "resume") {
    await assertHostCanRunSessions(session.host_id);
  }

  if (action === "start") {
    const questionCount = await Question.count({
      where: { session_id: session.session_id }
    });
    if (!questionCount) {
      const error = new Error(
        "Add at least one question before launching this session"
      );
      error.statusCode = 400;
      throw error;
    }
    const { assertAdvancedSessionReadyToStart } = require("./advanced-assignment.service");
    await assertAdvancedSessionReadyToStart(session);
  }

  session.status = rule.to;
  const quizTotalOnStart =
    action === "start" && isSessionQuizTotalTimeEnabled(session);
  // Quiz total time: Launch opens joining only. started_at + questions go live on Activate All.
  if (action === "start" && !session.started_at && !quizTotalOnStart) {
    session.started_at = new Date();
  }
  if (action === "start" || action === "resume" || action === "pause") {
    session.last_activity_at = new Date();
  }
  if (action === "end") {
    session.ended_at = new Date();
    session.clearedQuestions = await clearSessionQuestionHostState(session.session_id);
    await clearParticipantFacingDisplaysOnEnd(session);
  }
  await session.save();

  if (action === "end") {
    queueSessionEndedReportEmail(session.session_id);
  }

  const eventByAction = {
    start: "session_started",
    resume: "session_started",
    pause: "session_paused",
    end: "session_ended"
  };
  const eventName = eventByAction[action];
  if (eventName) {
    try {
      sessionEventsTotal.inc({ event: eventName });
      logEvent({
        event: eventName,
        source: "api",
        message: `${eventName} ${session.session_code}`,
        session_id: session.session_id,
        extra: {
          action,
          session_code: session.session_code,
          status: session.status
        }
      });
    } catch (_) {
      /* ignore */
    }
  }

  return session;
}

async function getSessionByCode(code) {
  const session = await Session.findOne({
    where: { session_code: code.toUpperCase() },
    include: [{ model: Department, attributes: ["dept_id", "name"] }]
  });
  if (!session) {
    const error = new Error("Session not found");
    error.statusCode = 404;
    throw error;
  }
  return session;
}

function participantJoinLabel(participant) {
  const nickname = String(participant?.nickname || "").trim();
  if (nickname) return nickname;
  if (participant?.is_anonymous) return "Anonymous";
  return `Participant ${participant.participant_id}`;
}

function resolveParticipantAnonymous(session, payload) {
  if (payload.is_anonymous !== undefined) {
    return Boolean(payload.is_anonymous);
  }
  if (session.join_type === "anonymous") {
    return true;
  }
  return Boolean(session.is_anonymous_default);
}

async function nextAnonymousNickname(sessionId) {
  const anonymousCount = await Participant.count({
    where: { session_id: sessionId, is_anonymous: true }
  });
  return `Anonymous${anonymousCount + 1}`;
}

async function listSessionParticipants({ sessionId, user }) {
  const session = await getSessionOrThrow(sessionId);
  assertSessionWriteAccess(user, session);

  const rows = await Participant.findAll({
    where: { session_id: session.session_id },
    attributes: ["participant_id", "nickname", "is_anonymous", "joined_at"],
    order: [
      ["joined_at", "ASC"],
      ["participant_id", "ASC"]
    ]
  });

  return rows.map((row) => ({
    participant_id: row.participant_id,
    nickname: participantJoinLabel(row)
  }));
}

const JOIN_LOCKED_MESSAGE =
  "This room is locked by the host. New participants cannot join.";

async function getSessionJoinBlockInfo(session, { notifyHost = false } = {}) {
  const planBlock = await getPlanJoinBlock(session);
  if (planBlock.blocked) {
    if (notifyHost) {
      void notifyHostPlanLimitIfNeeded(planBlock.usage);
    }
    return {
      blocked: true,
      message: planBlock.message,
      reason: "plan_limit"
    };
  }

  if (Boolean(session.join_locked)) {
    return {
      blocked: true,
      message: JOIN_LOCKED_MESSAGE,
      reason: "join_locked"
    };
  }

  if (session.status !== "live" && session.status !== "paused") {
    return { blocked: false, message: null, reason: null };
  }

  const questions = await Question.findAll({
    where: { session_id: session.session_id },
    attributes: ["question_id", "display_order", "time_limit_seconds", "is_live", "live_activated_at"],
    order: [
      ["display_order", "ASC"],
      ["question_id", "ASC"]
    ]
  });

  if (!isMultiNavTimedJoinClosed(session, questions)) {
    return { blocked: false, message: null, reason: null };
  }

  return {
    blocked: true,
    message: MULTI_NAV_TIMED_JOIN_CLOSED_MESSAGE,
    reason: "timed_join"
  };
}

async function assertNewParticipantMayJoin(session) {
  const { blocked, message } = await getSessionJoinBlockInfo(session, { notifyHost: true });
  if (!blocked) return;

  const error = new Error(message || MULTI_NAV_TIMED_JOIN_CLOSED_MESSAGE);
  error.statusCode = 403;
  throw error;
}

async function joinSession({ code, payload, ipAddress = null }) {
  const session = await getSessionByCode(code);
  const joinPayload = { ...(payload || {}) };
  const normalizedJoinIp =
    ipAddress != null && String(ipAddress).trim()
      ? String(ipAddress).trim().slice(0, 45)
      : null;

  // Signed portal identity — verified server-side; overrides forgeable body fields.
  if (joinPayload.join_identity_token) {
    const {
      assertJoinIdentityToken
    } = require("./join-identity-token.service");
    const claims = assertJoinIdentityToken(joinPayload.join_identity_token, {
      sessionCode: session.session_code
    });
    joinPayload.nickname = claims.nickname;
    if (claims.email) joinPayload.email = claims.email;
    if (claims.mobile) joinPayload.mobile = claims.mobile;
  }

  let identity = {
    nickname: normalizeParticipantNickname(joinPayload.nickname),
    email: null,
    mobile: null
  };

  if (isContactJoinType(session.join_type)) {
    identity = assertSessionJoinIdentityFields(session.join_type, joinPayload);
    assertJoinAllowlist(session, {
      email: identity.email,
      mobile: identity.mobile
    });
    if (isSessionJoinOtpRequired(session)) {
      assertSessionJoinOtpToken(joinPayload.otp_token, {
        sessionCode: session.session_code,
        nickname: identity.nickname,
        email: identity.email,
        mobile: identity.mobile
      });
    }
  } else if (session.join_type === "name") {
    if (!identity.nickname) {
      const error = new Error("Name is required to join this session");
      error.statusCode = 400;
      throw error;
    }
  }

  if (session.customer_match_enabled) {
    const { assertCustomerMatchForJoin } = require("./customer-match.service");
    await assertCustomerMatchForJoin(session, {
      email: identity.email || joinPayload.email
    });
  }

  if (
    Boolean(session.single_device_join_enabled) &&
    wantsFreshParticipantIdentity(joinPayload)
  ) {
    const error = new Error(
      "This session allows only one device per participant. Rejoin with the same identity instead of creating a new one."
    );
    error.statusCode = 403;
    throw error;
  }

  const existingByIdentity = await findParticipantByJoinIdentity(session, {
    nickname: identity.nickname,
    email: identity.email || joinPayload.email,
    mobile: identity.mobile || joinPayload.mobile
  });
  if (existingByIdentity) {
    assertSessionAcceptingJoin(session, { isReturning: true });
    const identityUpdates = {};
    if (identity.mobile && !existingByIdentity.mobile) {
      identityUpdates.mobile = identity.mobile;
    }
    if (identity.email && !existingByIdentity.email) {
      identityUpdates.email = identity.email;
    }
    if (normalizedJoinIp && !existingByIdentity.ip_address) {
      identityUpdates.ip_address = normalizedJoinIp;
    }
    if (
      joinPayload.device_fingerprint &&
      joinPayload.device_fingerprint !== existingByIdentity.device_fingerprint
    ) {
      identityUpdates.device_fingerprint = String(joinPayload.device_fingerprint).slice(0, 100);
    }
    if (Object.keys(identityUpdates).length) {
      await existingByIdentity.update(identityUpdates);
    }
    const { assignRandomSetToParticipant } = require("./question-set.service");
    const { assignRandomQuestionOrderToParticipant } = require("../utils/participantQuestionOrder");
    const { assignAdvancedQuestionsToParticipant } = require("./advanced-assignment.service");
    await assignRandomSetToParticipant(session, existingByIdentity);
    await assignRandomQuestionOrderToParticipant(session, existingByIdentity);
    await assignAdvancedQuestionsToParticipant(session, existingByIdentity);
    return finalizeParticipantJoin(session, existingByIdentity, {
      isReturning: true,
      payload: joinPayload
    });
  }

  const skipDeviceRejoin =
    isContactJoinType(session.join_type) && isSessionJoinOtpRequired(session);

  if (
    !skipDeviceRejoin &&
    joinPayload.device_fingerprint &&
    !wantsFreshParticipantIdentity(joinPayload)
  ) {
    const existingByDevice = await findParticipantByDeviceFingerprint(
      session.session_id,
      joinPayload.device_fingerprint
    );
    const wantsFreshIdentity =
      Boolean(joinPayload.nickname || joinPayload.avatar_url) &&
      !isContactJoinType(session.join_type);
    if (existingByDevice && !wantsFreshIdentity) {
      assertSessionAcceptingJoin(session, { isReturning: true });
      if (normalizedJoinIp && !existingByDevice.ip_address) {
        await existingByDevice.update({ ip_address: normalizedJoinIp });
      }
      const { assignRandomSetToParticipant } = require("./question-set.service");
      const { assignRandomQuestionOrderToParticipant } = require("../utils/participantQuestionOrder");
      const { assignAdvancedQuestionsToParticipant } = require("./advanced-assignment.service");
      await assignRandomSetToParticipant(session, existingByDevice);
      await assignRandomQuestionOrderToParticipant(session, existingByDevice);
      await assignAdvancedQuestionsToParticipant(session, existingByDevice);
      return finalizeParticipantJoin(session, existingByDevice, {
        isReturning: true,
        payload: joinPayload
      });
    }
  }

  assertSessionAcceptingJoin(session, { isReturning: false });
  await assertNewParticipantMayJoin(session);

  const releaseJoinSlot = await reservePlanJoinSlot(session);

  try {
    await assertParticipantCapacity(session);

    const isAnonymous = resolveParticipantAnonymous(session, joinPayload);
    const nickname = isAnonymous
      ? await nextAnonymousNickname(session.session_id)
      : identity.nickname || joinPayload.nickname || null;
    const email = identity.email
      ? identity.email
      : joinPayload.email
        ? normalizeParticipantEmail(joinPayload.email)
        : null;
    const mobile = identity.mobile
      ? identity.mobile
      : joinPayload.mobile && isValidMobile(joinPayload.mobile)
        ? normalizeParticipantMobile(joinPayload.mobile)
        : null;

    const participant = await Participant.create({
      session_id: session.session_id,
      dept_id: session.dept_id,
      nickname,
      email,
      mobile,
      avatar_url: joinPayload.avatar_url || null,
      is_anonymous: isAnonymous,
      device_fingerprint: joinPayload.device_fingerprint || null,
      ip_address: normalizedJoinIp,
      session_state: null
    });

    const { assignRandomSetToParticipant } = require("./question-set.service");
    const { assignRandomQuestionOrderToParticipant } = require("../utils/participantQuestionOrder");
    const { assignAdvancedQuestionsToParticipant } = require("./advanced-assignment.service");
    await assignRandomSetToParticipant(session, participant);
    await assignRandomQuestionOrderToParticipant(session, participant);
    await assignAdvancedQuestionsToParticipant(session, participant);

    // Slot stays reserved until WebSocket connects (or TTL). Do not release here.
    return finalizeParticipantJoin(session, participant, {
      isReturning: false,
      payload: joinPayload
    });
  } catch (err) {
    releaseJoinSlot();
    throw err;
  }
}

async function getSessionQr({ sessionId, user, baseUrl }) {
  const session = await getSessionOrThrow(sessionId);
  assertSessionWriteAccess(user, session);
  const joinUrl = `${baseUrl}/join/${session.session_code}`;
  return {
    session_id: session.session_id,
    session_code: session.session_code,
    join_url: joinUrl,
    qr_code_url: session.qr_code_url || null
  };
}

/** Coalesce answer-wave activity writes: at most one UPDATE per session / window. */
const SESSION_ACTIVITY_DEBOUNCE_MS = Number(
  process.env.SESSION_ACTIVITY_DEBOUNCE_MS || 3000
);
const sessionActivityTouchState = new Map();

async function touchSessionActivity(sessionId) {
  const id = Number(sessionId);
  if (!Number.isFinite(id) || id <= 0) return null;

  const now = new Date();
  let state = sessionActivityTouchState.get(id);
  if (!state) {
    state = { timer: null, lastWrittenAt: 0, pendingAt: null };
    sessionActivityTouchState.set(id, state);
  }
  state.pendingAt = now;

  const flush = async () => {
    const at = state.pendingAt;
    if (!at) return;
    state.pendingAt = null;
    state.lastWrittenAt = Date.now();
    await Session.update(
      { last_activity_at: at },
      {
        where: {
          session_id: id,
          status: ["live", "paused"]
        }
      }
    );
  };

  const elapsed = Date.now() - state.lastWrittenAt;
  if (elapsed >= SESSION_ACTIVITY_DEBOUNCE_MS && !state.timer) {
    await flush();
    return now;
  }

  if (!state.timer) {
    const wait = Math.max(0, SESSION_ACTIVITY_DEBOUNCE_MS - elapsed);
    state.timer = setTimeout(() => {
      state.timer = null;
      flush().catch((err) => {
        console.warn("[session-activity] touch flush failed:", err.message);
      });
    }, wait);
  }

  return now;
}

async function pingHostSessionActivity({ sessionId, user }) {
  const session = await getSessionOrThrow(sessionId);
  assertSessionWriteAccess(user, session);

  if (session.status !== "live" && session.status !== "paused") {
    const error = new Error("Session is not active");
    error.statusCode = 400;
    throw error;
  }

  const lastActivityAt = await touchSessionActivity(session.session_id);
  session.last_activity_at = lastActivityAt;
  return session;
}

module.exports = {
  listDepartmentSessions,
  createSession,
  duplicateSession,
  getSessionById,
  updateSession,
  archiveSession,
  resetSessionResponses,
  clearSessionQuestionHostState,
  endSessionBySystem,
  transitionSessionStatus,
  getSessionByCode,
  getSessionJoinBlockInfo,
  joinSession,
  listSessionParticipants,
  getSessionQr,
  assertSessionWriteAccess,
  getSessionOrThrow,
  touchSessionActivity,
  pingHostSessionActivity
};
