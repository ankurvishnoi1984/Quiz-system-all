const {
  validateJoinAllowlistFields
} = require("../utils/joinAllowlist");
const {
  validateCustomThemeColors,
  validatePresentThemeCustom,
  normalizePresentThemeMode,
  PRESENT_THEME_MODES,
  PARTICIPANT_THEME_IDS
} = require("../utils/participantTheme");
const {
  SESSION_LOGO_PLACEMENTS,
  normalizeSessionLogoPlacement
} = require("../utils/sessionLogo");

function validateSessionLogoPlacementField(payload, errors) {
  if (payload?.session_logo_placement === undefined || payload.session_logo_placement === null) {
    return;
  }
  const raw = String(payload.session_logo_placement).trim().toLowerCase();
  if (!SESSION_LOGO_PLACEMENTS.includes(raw)) {
    errors.push(
      `session_logo_placement must be one of: ${SESSION_LOGO_PLACEMENTS.join(", ")}`
    );
  }
  normalizeSessionLogoPlacement(payload.session_logo_placement);
}

function validatePresentThemeFields(payload, errors) {
  if (payload?.present_theme_mode !== undefined && payload.present_theme_mode !== null) {
    const mode = String(payload.present_theme_mode).trim().toLowerCase();
    if (!PRESENT_THEME_MODES.includes(mode)) {
      errors.push(
        `present_theme_mode must be one of: ${PRESENT_THEME_MODES.join(", ")}`
      );
    }
  }
  if (payload?.present_theme !== undefined && payload.present_theme !== null) {
    const id = String(payload.present_theme).trim().toLowerCase();
    if (!PARTICIPANT_THEME_IDS.includes(id)) {
      errors.push(
        `present_theme must be one of: ${PARTICIPANT_THEME_IDS.join(", ")}`
      );
    }
  }
  const presentCustomError = validatePresentThemeCustom(payload?.present_theme_custom);
  if (presentCustomError) errors.push(presentCustomError);
  // Touch normalize so invalid empty strings still coerce consistently in services.
  if (payload?.present_theme_mode !== undefined) {
    normalizePresentThemeMode(payload.present_theme_mode);
  }
}
const {
  CUSTOMER_MATCH_ZONES,
  normalizeCustomerMatchZones,
  normalizeCustomerMatchWcCode
} = require("../utils/customerMatch");
const {
  LEADERBOARD_TOP_N_OPTIONS,
  normalizeLeaderboardTopN
} = require("../utils/leaderboardTopN");

function validateLeaderboardTopNField(payload, errors) {
  if (payload?.leaderboard_top_n === undefined) return;
  const n = Number(payload.leaderboard_top_n);
  if (!Number.isFinite(n) || !LEADERBOARD_TOP_N_OPTIONS.includes(Math.floor(n))) {
    errors.push(
      `leaderboard_top_n must be one of: ${LEADERBOARD_TOP_N_OPTIONS.join(", ")}`
    );
  } else {
    payload.leaderboard_top_n = normalizeLeaderboardTopN(n);
  }
}

function pickCustomerMatchZonesRaw(payload, previous = null) {
  if (payload?.customer_match_zones !== undefined) {
    return payload.customer_match_zones;
  }
  if (payload?.customer_match_zone !== undefined) {
    return payload.customer_match_zone;
  }
  if (previous?.customer_match_zones !== undefined) {
    return previous.customer_match_zones;
  }
  if (previous?.customer_match_zone !== undefined) {
    return previous.customer_match_zone;
  }
  return undefined;
}

function validateCustomerMatchZonesShape(raw, errors) {
  if (raw === undefined || raw === null || raw === "") return;
  if (typeof raw === "string") {
    if (!normalizeCustomerMatchZones(raw)) {
      errors.push(
        `customer_match_zones must use only: ${CUSTOMER_MATCH_ZONES.join(", ")}`
      );
    }
    return;
  }
  if (!Array.isArray(raw)) {
    errors.push("customer_match_zones must be an array of zone strings");
    return;
  }
  if (raw.length === 0) return;
  if (!normalizeCustomerMatchZones(raw)) {
    errors.push(
      `customer_match_zones must include at least one of: ${CUSTOMER_MATCH_ZONES.join(", ")}`
    );
  }
}

function validateCustomerMatchConfigFields(payload, { previous = null } = {}) {
  const errors = [];
  const enabled =
    payload?.customer_match_enabled !== undefined
      ? Boolean(payload.customer_match_enabled)
      : Boolean(previous?.customer_match_enabled);

  if (!enabled) return errors;

  const wcRaw =
    payload?.customer_match_wc_code !== undefined
      ? payload.customer_match_wc_code
      : previous?.customer_match_wc_code;
  const zonesRaw = pickCustomerMatchZonesRaw(payload, previous);

  const wc = normalizeCustomerMatchWcCode(wcRaw);
  const zones = normalizeCustomerMatchZones(zonesRaw);
  if (!wc) {
    errors.push(
      "customer_match_wc_code is required when customer match is enabled (numbers only)"
    );
  }
  if (!zones) {
    errors.push(
      `customer_match_zones is required when customer match is enabled (one or more of: ${CUSTOMER_MATCH_ZONES.join(", ")})`
    );
  }
  return errors;
}

function validateScheduledDate(value) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return "scheduled_date must be a valid date (YYYY-MM-DD)";
  }
  return null;
}

function validateScheduledTime(value) {
  if (value == null || value === "") return null;
  const trimmed = String(value).trim();
  // Accept HH:mm or HH:mm:ss (MySQL TIME / some browsers).
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    return "scheduled_time must be a valid time (HH:mm)";
  }
  const [hours, minutes, seconds = 0] = trimmed.split(":").map(Number);
  if (hours > 23 || minutes > 59 || seconds > 59) {
    return "scheduled_time must be a valid time (HH:mm)";
  }
  return null;
}

function validateAutoEndFields(payload, { requireFuture = true } = {}) {
  const errors = [];
  const enabled = Boolean(payload?.auto_end_enabled);
  if (!enabled) return errors;

  const dateError = validateScheduledDate(payload?.auto_end_date);
  if (dateError) {
    errors.push(dateError.replace("scheduled_date", "auto_end_date"));
  } else if (!payload?.auto_end_date) {
    errors.push("auto_end_date is required when automatic end is enabled");
  }

  const timeError = validateScheduledTime(payload?.auto_end_time);
  if (timeError) {
    errors.push(timeError.replace("scheduled_time", "auto_end_time"));
  } else if (!payload?.auto_end_time) {
    errors.push("auto_end_time is required when automatic end is enabled");
  }

  if (errors.length) return errors;

  const { buildSessionDateTime, buildScheduledStartAt } = require("../utils/sessionDateTime");
  const { normalizeTimezone, DEFAULT_TIMEZONE } = require("../utils/userLocale");
  const timezone = normalizeTimezone(payload?.timezone || DEFAULT_TIMEZONE);
  const endAt = buildSessionDateTime(payload.auto_end_date, payload.auto_end_time, timezone);
  if (!endAt || Number.isNaN(endAt.getTime())) {
    errors.push("auto end date and time must be valid");
    return errors;
  }

  // Future check is enforced on create; updates may re-save an existing past end.
  if (requireFuture && endAt.getTime() <= Date.now()) {
    errors.push("automatic end must be scheduled in the future");
  }

  const startAt = buildScheduledStartAt({ ...payload, timezone }, timezone);
  if (startAt && !Number.isNaN(startAt.getTime()) && endAt.getTime() <= startAt.getTime()) {
    errors.push("automatic end must be after the planned session start");
  }

  return errors;
}

const QUIZ_TOTAL_TIME_MIN_MINUTES = 1;
const QUIZ_TOTAL_TIME_MAX_MINUTES = 180;

function validateRandomQuestionOrder(payload) {
  if (
    payload?.random_question_order_enabled === undefined ||
    payload?.random_question_order_enabled === false ||
    payload?.random_question_order_enabled === null
  ) {
    return null;
  }
  if (typeof payload.random_question_order_enabled !== "boolean") {
    return "random_question_order_enabled must be a boolean";
  }
  if (payload.participant_navigation_enabled === false) {
    return "random_question_order_enabled requires multiple active questions";
  }
  return null;
}

function validateQuizTotalTimeMinutes(payload) {
  if (payload?.quiz_total_time_minutes == null || payload?.quiz_total_time_minutes === "") {
    return null;
  }
  const minutes = Number(payload.quiz_total_time_minutes);
  if (
    !Number.isFinite(minutes) ||
    !Number.isInteger(minutes) ||
    minutes < QUIZ_TOTAL_TIME_MIN_MINUTES ||
    minutes > QUIZ_TOTAL_TIME_MAX_MINUTES
  ) {
    return `quiz_total_time_minutes must be an integer between ${QUIZ_TOTAL_TIME_MIN_MINUTES} and ${QUIZ_TOTAL_TIME_MAX_MINUTES}`;
  }
  if (payload.participant_navigation_enabled === false) {
    return "quiz_total_time_minutes requires multiple active questions";
  }
  return null;
}

function validateQuizTotalQuestionTimersEnabled(payload, { requireQuizTotalInPayload = false } = {}) {
  if (
    payload?.quiz_total_question_timers_enabled === undefined ||
    payload?.quiz_total_question_timers_enabled === null
  ) {
    return null;
  }
  if (typeof payload.quiz_total_question_timers_enabled !== "boolean") {
    return "quiz_total_question_timers_enabled must be a boolean";
  }
  if (!payload.quiz_total_question_timers_enabled) return null;
  if (payload.participant_navigation_enabled === false) {
    return "quiz_total_question_timers_enabled requires multiple active questions";
  }
  if (
    requireQuizTotalInPayload ||
    Object.prototype.hasOwnProperty.call(payload, "quiz_total_time_minutes")
  ) {
    if (payload?.quiz_total_time_minutes == null || payload?.quiz_total_time_minutes === "") {
      return "quiz_total_question_timers_enabled requires quiz total time";
    }
  }
  return null;
}

function validateQuizTotalTimeSynced(payload, { requireQuizTotalInPayload = false } = {}) {
  if (payload?.quiz_total_time_synced === undefined || payload?.quiz_total_time_synced === null) {
    return null;
  }
  if (typeof payload.quiz_total_time_synced !== "boolean") {
    return "quiz_total_time_synced must be a boolean";
  }
  if (!payload.quiz_total_time_synced) return null;
  if (payload.participant_navigation_enabled === false) {
    return "quiz_total_time_synced requires multiple active questions";
  }
  if (
    requireQuizTotalInPayload ||
    Object.prototype.hasOwnProperty.call(payload, "quiz_total_time_minutes")
  ) {
    if (payload?.quiz_total_time_minutes == null || payload?.quiz_total_time_minutes === "") {
      return "quiz_total_time_synced requires quiz total time";
    }
  }
  return null;
}

const WAITING_SCREEN_MEDIA_TYPES = new Set([
  "image",
  "gif",
  "video_file",
  "audio_file"
]);

function validateWaitingScreenMediaType(payload, errors) {
  if (payload?.waiting_screen_media_type === undefined) return;

  if (
    payload.waiting_screen_media_type === null ||
    payload.waiting_screen_media_type === ""
  ) {
    payload.waiting_screen_media_type = null;
    return;
  }

  if (typeof payload.waiting_screen_media_type !== "string") {
    errors.push("waiting_screen_media_type must be a string or null");
    return;
  }

  const normalized = payload.waiting_screen_media_type.trim();
  if (!WAITING_SCREEN_MEDIA_TYPES.has(normalized)) {
    errors.push(
      `waiting_screen_media_type must be one of: ${[...WAITING_SCREEN_MEDIA_TYPES].join(", ")}`
    );
    return;
  }

  payload.waiting_screen_media_type = normalized;

  if (
    payload.waiting_screen_image_url === null ||
    payload.waiting_screen_image_url === ""
  ) {
    payload.waiting_screen_media_type = null;
  }
}

const CONTACT_JOIN_TYPES = new Set([
  "name_email",
  "name_mobile",
  "name_email_mobile"
]);

function isContactJoinType(joinType) {
  return CONTACT_JOIN_TYPES.has(joinType);
}

/** Contact join types default OTP on; name/anonymous always off. */
function resolveJoinOtpRequired(joinType, value) {
  if (!isContactJoinType(joinType)) return false;
  if (value === undefined || value === null) return true;
  return Boolean(value);
}

function coerceOptionalBoolean(value, fieldName, errors) {
  if (value === undefined) return;
  if (typeof value !== "boolean") {
    errors.push(`${fieldName} must be a boolean`);
  }
}

const TAB_SWITCH_BLOCK_AFTER_MIN = 1;
const TAB_SWITCH_BLOCK_AFTER_MAX = 20;
const TAB_SWITCH_BLOCK_AFTER_DEFAULT = 3;

/** When detection is on, returns 1–20 (default 3). When off, returns null. */
function normalizeTabSwitchBlockAfter(detectionEnabled, value) {
  if (!detectionEnabled) return null;
  if (value === undefined || value === null || value === "") {
    return TAB_SWITCH_BLOCK_AFTER_DEFAULT;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < TAB_SWITCH_BLOCK_AFTER_MIN) {
    return TAB_SWITCH_BLOCK_AFTER_DEFAULT;
  }
  return Math.min(TAB_SWITCH_BLOCK_AFTER_MAX, n);
}

function validateTabSwitchBlockAfter(payload, errors) {
  if (payload?.tab_switch_block_after === undefined) return;
  if (payload.tab_switch_block_after === null || payload.tab_switch_block_after === "") {
    return;
  }
  const n = Number(payload.tab_switch_block_after);
  if (
    !Number.isInteger(n) ||
    n < TAB_SWITCH_BLOCK_AFTER_MIN ||
    n > TAB_SWITCH_BLOCK_AFTER_MAX
  ) {
    errors.push(
      `tab_switch_block_after must be an integer between ${TAB_SWITCH_BLOCK_AFTER_MIN} and ${TAB_SWITCH_BLOCK_AFTER_MAX}`
    );
  }
}

function validateCertificateFields(payload, errors) {
  coerceOptionalBoolean(payload?.certificate_enabled, "certificate_enabled", errors);
  coerceOptionalBoolean(
    payload?.certificate_download_enabled,
    "certificate_download_enabled",
    errors
  );
  for (const field of ["certificate_template_url", "certificate_custom_font_url"]) {
    if (payload?.[field] !== undefined && payload[field] !== null && payload[field] !== "") {
      if (typeof payload[field] !== "string" || payload[field].trim().length === 0) {
        errors.push(`${field} must be a non-empty string or null`);
      }
    }
  }
  if (
    payload?.certificate_name_layout !== undefined &&
    payload.certificate_name_layout !== null &&
    typeof payload.certificate_name_layout !== "object"
  ) {
    errors.push("certificate_name_layout must be an object or null");
  }
  if (payload?.certificate_enabled === true) {
    const template = payload.certificate_template_url;
    if (template !== undefined && (template === null || String(template).trim() === "")) {
      errors.push("certificate_template_url is required when certificate_enabled is true");
    }
  }
}

const {
  validatePresentModeSettings
} = require("../utils/presentModeSettings");

function validateAdvancedBuilderFields(payload, { requireKWhenAdvanced = false } = {}) {
  const errors = [];
  if (payload?.builder_mode !== undefined) {
    if (!["normal", "advanced"].includes(payload.builder_mode)) {
      errors.push("builder_mode must be normal or advanced");
    }
  }

  const mode = payload?.builder_mode;
  const isAdvanced = mode === "advanced";

  if (
    payload?.advanced_selection_mode !== undefined &&
    !["random_all", "random_from_selected"].includes(payload.advanced_selection_mode)
  ) {
    errors.push("advanced_selection_mode must be random_all or random_from_selected");
  }

  if (payload?.questions_per_participant !== undefined && payload.questions_per_participant !== null) {
    const k = Number(payload.questions_per_participant);
    if (!Number.isInteger(k) || k < 1) {
      errors.push("questions_per_participant must be a positive integer");
    }
  }

  if (payload?.response_time_score_bands !== undefined && payload.response_time_score_bands !== null) {
    if (!Array.isArray(payload.response_time_score_bands)) {
      errors.push("response_time_score_bands must be an array or null");
    } else {
      for (const band of payload.response_time_score_bands) {
        const maxSeconds = Number(band?.max_seconds);
        const points = Number(band?.points);
        if (!Number.isFinite(maxSeconds) || maxSeconds <= 0 || !Number.isFinite(points) || points < 0) {
          errors.push(
            "each response_time_score_bands entry needs positive max_seconds and non-negative points"
          );
          break;
        }
      }
    }
  }

  if (requireKWhenAdvanced && isAdvanced) {
    const k = Number(payload?.questions_per_participant);
    if (!Number.isInteger(k) || k < 1) {
      errors.push("questions_per_participant is required for Advanced sessions");
    }
  }

  return errors;
}

function validateCreateSessionPayload(payload) {
  const errors = [];

  if (!payload?.title || typeof payload.title !== "string") {
    errors.push("title is required");
  }

  if (!payload?.host_id || Number.isNaN(Number(payload.host_id))) {
    errors.push("host_id is required");
  }

  if (
    payload?.max_participants !== undefined &&
    (Number.isNaN(Number(payload.max_participants)) ||
      Number(payload.max_participants) <= 0)
  ) {
    errors.push("max_participants must be a positive number");
  }

  if (
    payload?.join_type !== undefined &&
    !['name', 'anonymous', 'name_email', 'name_mobile', 'name_email_mobile'].includes(payload.join_type)
  ) {
    errors.push(
      "join_type must be one of: name, anonymous, name_email, name_mobile, name_email_mobile"
    );
  }

  coerceOptionalBoolean(payload?.join_otp_required, "join_otp_required", errors);
  coerceOptionalBoolean(payload?.join_allowlist_enabled, "join_allowlist_enabled", errors);
  coerceOptionalBoolean(payload?.customer_match_enabled, "customer_match_enabled", errors);
  errors.push(...validateJoinAllowlistFields(payload));
  errors.push(...validateCustomerMatchConfigFields(payload));

  if (
    payload?.participant_navigation_enabled !== undefined &&
    typeof payload.participant_navigation_enabled !== "boolean"
  ) {
    errors.push("participant_navigation_enabled must be a boolean");
  }

  if (
    payload?.random_question_order_enabled !== undefined &&
    typeof payload.random_question_order_enabled !== "boolean"
  ) {
    errors.push("random_question_order_enabled must be a boolean");
  }

  const scheduledDateError = validateScheduledDate(payload?.scheduled_date);
  if (scheduledDateError) errors.push(scheduledDateError);

  const scheduledTimeError = validateScheduledTime(payload?.scheduled_time);
  if (scheduledTimeError) errors.push(scheduledTimeError);

  if (payload?.logo_url !== undefined && payload.logo_url !== null && payload.logo_url !== "") {
    if (typeof payload.logo_url !== "string" || payload.logo_url.trim().length === 0) {
      errors.push("logo_url must be a non-empty string or null");
    }
  }
  if (
    payload?.waiting_screen_image_url !== undefined &&
    payload.waiting_screen_image_url !== null &&
    payload.waiting_screen_image_url !== ""
  ) {
    if (
      typeof payload.waiting_screen_image_url !== "string" ||
      payload.waiting_screen_image_url.trim().length === 0
    ) {
      errors.push("waiting_screen_image_url must be a non-empty string or null");
    }
  }
  validateWaitingScreenMediaType(payload, errors);
  if (
    payload?.thanks_screen_image_url !== undefined &&
    payload.thanks_screen_image_url !== null &&
    payload.thanks_screen_image_url !== ""
  ) {
    if (
      typeof payload.thanks_screen_image_url !== "string" ||
      payload.thanks_screen_image_url.trim().length === 0
    ) {
      errors.push("thanks_screen_image_url must be a non-empty string or null");
    }
  }

  const presentModeSettingsError = validatePresentModeSettings(payload?.present_mode_settings);
  if (presentModeSettingsError) errors.push(presentModeSettingsError);

  const customThemeError = validateCustomThemeColors(payload?.participant_theme_custom);
  if (customThemeError) errors.push(customThemeError);
  validatePresentThemeFields(payload, errors);
  validateSessionLogoPlacementField(payload, errors);

  const quizTotalTimeError = validateQuizTotalTimeMinutes(payload);
  if (quizTotalTimeError) errors.push(quizTotalTimeError);

  const quizTotalQuestionTimersError = validateQuizTotalQuestionTimersEnabled(payload, {
    requireQuizTotalInPayload: true
  });
  if (quizTotalQuestionTimersError) errors.push(quizTotalQuestionTimersError);

  const quizTotalTimeSyncedError = validateQuizTotalTimeSynced(payload, {
    requireQuizTotalInPayload: true
  });
  if (quizTotalTimeSyncedError) errors.push(quizTotalTimeSyncedError);

  const randomOrderError = validateRandomQuestionOrder(payload);
  if (randomOrderError) errors.push(randomOrderError);

  errors.push(...validateAutoEndFields(payload));
  errors.push(
    ...validateAdvancedBuilderFields(payload, {
      requireKWhenAdvanced: payload?.builder_mode === "advanced"
    })
  );
  validateLeaderboardTopNField(payload, errors);
  coerceOptionalBoolean(
    payload?.tab_switch_detection_enabled,
    "tab_switch_detection_enabled",
    errors
  );
  validateTabSwitchBlockAfter(payload, errors);
  validateCertificateFields(payload, errors);

  return errors;
}

function validateUpdateSessionPayload(payload) {
  const errors = [];
  const allowedFields = [
    "title",
    "description",
    "is_anonymous_default",
    "max_participants",
    "show_results_to_participants",
    "leaderboard_enabled",
    "current_rankings_enabled",
    "leaderboard_top_n",
    "survey_results_enabled",
    "show_participant_count",
    "show_session_title",
    "show_app_logo",
    "show_question_leaderboard",
    "participant_navigation_enabled",
    "quiz_total_time_minutes",
    "quiz_total_question_timers_enabled",
    "quiz_total_time_synced",
    "random_question_order_enabled",
    "join_type",
    "join_otp_required",
    "join_allowlist_enabled",
    "join_allowlist",
    "customer_match_enabled",
    "customer_match_wc_code",
    "customer_match_zones",
    "customer_match_zone", // legacy singular alias during rollout
    "join_locked",
    "tab_switch_detection_enabled",
    "tab_switch_block_after",
    "single_device_join_enabled",
    "auto_email_report_on_end",
    "scheduled_date",
    "scheduled_time",
    "auto_end_enabled",
    "auto_end_date",
    "auto_end_time",
    // timezone may be injected for auto-end validation; not persisted on update
    "timezone",
    "logo_url",
    "session_logo_placement",
    "waiting_screen_image_url",
    "waiting_screen_media_type",
    "thanks_screen_image_url",
    "certificate_enabled",
    "certificate_template_url",
    "certificate_custom_font_url",
    "certificate_name_layout",
    "certificate_download_enabled",
    "present_mode_settings",
    "participant_theme",
    "participant_theme_custom",
    "present_theme_mode",
    "present_theme",
    "present_theme_custom",
    "builder_mode",
    "questions_per_participant",
    "advanced_selection_mode",
    "response_time_score_bands"
  ];

  if (!payload || typeof payload !== "object") {
    return ["payload must be an object"];
  }

  const incoming = Object.keys(payload);
  if (incoming.length === 0) {
    errors.push("at least one field is required");
  }

  const invalidFields = incoming.filter((key) => !allowedFields.includes(key));
  if (invalidFields.length > 0) {
    errors.push(`invalid fields: ${invalidFields.join(", ")}`);
  }

  if (
    payload.max_participants !== undefined &&
    (Number.isNaN(Number(payload.max_participants)) ||
      Number(payload.max_participants) <= 0)
  ) {
    errors.push("max_participants must be a positive number");
  }

  if (
    payload?.join_type !== undefined &&
    !["name", "anonymous", "name_email", "name_mobile", "name_email_mobile"].includes(payload.join_type)
  ) {
    errors.push(
      "join_type must be one of: name, anonymous, name_email, name_mobile, name_email_mobile"
    );
  }

  coerceOptionalBoolean(payload?.join_otp_required, "join_otp_required", errors);
  coerceOptionalBoolean(payload?.join_allowlist_enabled, "join_allowlist_enabled", errors);
  coerceOptionalBoolean(payload?.customer_match_enabled, "customer_match_enabled", errors);
  if (payload?.customer_match_enabled === true) {
    errors.push(...validateCustomerMatchConfigFields(payload));
  }
  if (
    payload?.customer_match_wc_code !== undefined &&
    payload?.customer_match_wc_code !== null &&
    payload?.customer_match_wc_code !== "" &&
    !normalizeCustomerMatchWcCode(payload.customer_match_wc_code)
  ) {
    errors.push("customer_match_wc_code must contain digits only");
  }
  if (payload?.customer_match_zones !== undefined) {
    validateCustomerMatchZonesShape(payload.customer_match_zones, errors);
  } else if (
    payload?.customer_match_zone !== undefined &&
    payload?.customer_match_zone !== null &&
    payload?.customer_match_zone !== ""
  ) {
    validateCustomerMatchZonesShape(payload.customer_match_zone, errors);
  }
  coerceOptionalBoolean(payload?.join_locked, "join_locked", errors);
  coerceOptionalBoolean(
    payload?.tab_switch_detection_enabled,
    "tab_switch_detection_enabled",
    errors
  );
  validateTabSwitchBlockAfter(payload, errors);
  coerceOptionalBoolean(
    payload?.single_device_join_enabled,
    "single_device_join_enabled",
    errors
  );
  coerceOptionalBoolean(
    payload?.auto_email_report_on_end,
    "auto_email_report_on_end",
    errors
  );
  validateCertificateFields(payload, errors);
  errors.push(...validateJoinAllowlistFields(payload));

  const scheduledDateError = validateScheduledDate(payload?.scheduled_date);
  if (scheduledDateError) errors.push(scheduledDateError);

  const scheduledTimeError = validateScheduledTime(payload?.scheduled_time);
  if (scheduledTimeError) errors.push(scheduledTimeError);

  if (payload?.logo_url !== undefined && payload.logo_url !== null && payload.logo_url !== "") {
    if (typeof payload.logo_url !== "string" || payload.logo_url.trim().length === 0) {
      errors.push("logo_url must be a non-empty string or null");
    }
  }
  if (
    payload?.waiting_screen_image_url !== undefined &&
    payload.waiting_screen_image_url !== null &&
    payload.waiting_screen_image_url !== ""
  ) {
    if (
      typeof payload.waiting_screen_image_url !== "string" ||
      payload.waiting_screen_image_url.trim().length === 0
    ) {
      errors.push("waiting_screen_image_url must be a non-empty string or null");
    }
  }
  validateWaitingScreenMediaType(payload, errors);
  if (
    payload?.thanks_screen_image_url !== undefined &&
    payload.thanks_screen_image_url !== null &&
    payload.thanks_screen_image_url !== ""
  ) {
    if (
      typeof payload.thanks_screen_image_url !== "string" ||
      payload.thanks_screen_image_url.trim().length === 0
    ) {
      errors.push("thanks_screen_image_url must be a non-empty string or null");
    }
  }

  const presentModeSettingsError = validatePresentModeSettings(payload?.present_mode_settings);
  if (presentModeSettingsError) errors.push(presentModeSettingsError);

  const customThemeError = validateCustomThemeColors(payload?.participant_theme_custom);
  if (customThemeError) errors.push(customThemeError);
  validatePresentThemeFields(payload, errors);
  validateSessionLogoPlacementField(payload, errors);

  const quizTotalTimeError = validateQuizTotalTimeMinutes(payload);
  if (quizTotalTimeError) errors.push(quizTotalTimeError);

  const quizTotalQuestionTimersError = validateQuizTotalQuestionTimersEnabled(payload);
  if (quizTotalQuestionTimersError) errors.push(quizTotalQuestionTimersError);

  const quizTotalTimeSyncedError = validateQuizTotalTimeSynced(payload);
  if (quizTotalTimeSyncedError) errors.push(quizTotalTimeSyncedError);

  const randomOrderError = validateRandomQuestionOrder(payload);
  if (randomOrderError) errors.push(randomOrderError);

  if (payload?.auto_end_enabled !== undefined) {
    errors.push(...validateAutoEndFields(payload, { requireFuture: false }));
  }

  errors.push(...validateAdvancedBuilderFields(payload));
  validateLeaderboardTopNField(payload, errors);

  return errors;
}

function validateJoinSessionPayload(payload) {
  const errors = [];

  if (
    payload?.nickname !== undefined &&
    (typeof payload.nickname !== "string" || payload.nickname.trim().length === 0)
  ) {
    errors.push("nickname must be a non-empty string when provided");
  }

  if (
    payload?.email !== undefined &&
    payload?.email !== null &&
    (typeof payload.email !== "string" || payload.email.trim().length === 0)
  ) {
    errors.push("email must be a non-empty string when provided");
  }

  if (
    payload?.mobile !== undefined &&
    payload?.mobile !== null &&
    (typeof payload.mobile !== "string" || payload.mobile.trim().length === 0)
  ) {
    errors.push("mobile must be a non-empty string when provided");
  }

  if (
    payload?.force_new_participant !== undefined &&
    typeof payload.force_new_participant !== "boolean"
  ) {
    errors.push("force_new_participant must be a boolean when provided");
  }

  if (
    payload?.otp_token !== undefined &&
    payload?.otp_token !== null &&
    typeof payload.otp_token !== "string"
  ) {
    errors.push("otp_token must be a string when provided");
  }

  if (
    payload?.join_identity_token !== undefined &&
    payload?.join_identity_token !== null &&
    typeof payload.join_identity_token !== "string"
  ) {
    errors.push("join_identity_token must be a string when provided");
  }

  if (
    payload?.device_fingerprint !== undefined &&
    payload?.device_fingerprint !== null &&
    (typeof payload.device_fingerprint !== "string" ||
      payload.device_fingerprint.trim().length === 0 ||
      payload.device_fingerprint.length > 100)
  ) {
    errors.push("device_fingerprint must be a non-empty string up to 100 characters when provided");
  }

  return errors;
}

function validateMintJoinIdentityTokenPayload(payload) {
  const errors = [];
  const nickname = payload?.nickname ?? payload?.name;
  if (nickname !== undefined && nickname !== null) {
    if (typeof nickname !== "string" || nickname.trim().length === 0) {
      errors.push("nickname must be a non-empty string when provided");
    }
  } else {
    errors.push("nickname is required");
  }

  if (
    payload?.email !== undefined &&
    payload?.email !== null &&
    (typeof payload.email !== "string" || payload.email.trim().length === 0)
  ) {
    errors.push("email must be a non-empty string when provided");
  }

  if (
    payload?.mobile !== undefined &&
    payload?.mobile !== null &&
    (typeof payload.mobile !== "string" || payload.mobile.trim().length === 0)
  ) {
    errors.push("mobile must be a non-empty string when provided");
  }

  if (payload?.ttl_seconds !== undefined && payload?.ttl_seconds !== null) {
    const ttl = Number(payload.ttl_seconds);
    if (!Number.isFinite(ttl) || ttl <= 0) {
      errors.push("ttl_seconds must be a positive number when provided");
    }
  }

  return errors;
}

module.exports = {
  validateCreateSessionPayload,
  validateUpdateSessionPayload,
  validateJoinSessionPayload,
  validateMintJoinIdentityTokenPayload,
  resolveJoinOtpRequired,
  isContactJoinType,
  normalizeTabSwitchBlockAfter,
  TAB_SWITCH_BLOCK_AFTER_DEFAULT
};
