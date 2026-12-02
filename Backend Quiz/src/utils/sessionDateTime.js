const { DEFAULT_TIMEZONE, normalizeTimezone } = require("./userLocale");

function parseTimeParts(timeStr) {
  const trimmed = String(timeStr || "").trim();
  if (!/^\d{2}:\d{2}$/.test(trimmed)) return null;
  const [hours, minutes] = trimmed.split(":").map(Number);
  if (hours > 23 || minutes > 59) return null;
  return { hours, minutes };
}

function getZonedParts(date, timeZone) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  });
  const parts = {};
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour === "24" ? "0" : parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second)
  };
}

/**
 * Convert a wall-clock date+time in `timeZone` to a UTC Date instant.
 * Uses iterative offset correction via Intl (no extra dependency).
 */
function buildSessionDateTime(dateStr, timeStr, timeZone = DEFAULT_TIMEZONE) {
  if (!dateStr || !timeStr) return null;
  const datePart = String(dateStr).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null;
  const timeParts = parseTimeParts(timeStr);
  if (!timeParts) return null;

  const [year, month, day] = datePart.split("-").map(Number);
  const { hours, minutes } = timeParts;
  const tz = normalizeTimezone(timeZone);

  // Guess: treat wall clock as UTC, then correct using TZ parts.
  let utcMs = Date.UTC(year, month - 1, day, hours, minutes, 0, 0);
  for (let i = 0; i < 3; i += 1) {
    const parts = getZonedParts(new Date(utcMs), tz);
    const desiredAsUtc = Date.UTC(year, month - 1, day, hours, minutes, 0, 0);
    const actualAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      0
    );
    const delta = desiredAsUtc - actualAsUtc;
    if (delta === 0) break;
    utcMs += delta;
  }

  const result = new Date(utcMs);
  if (Number.isNaN(result.getTime())) return null;
  return result;
}

function resolveSessionTimezone(session, fallbackTimezone = DEFAULT_TIMEZONE) {
  if (session?.timezone) return normalizeTimezone(session.timezone);
  if (session?.host?.timezone) return normalizeTimezone(session.host.timezone);
  if (session?.User?.timezone) return normalizeTimezone(session.User.timezone);
  if (session?.hostTimezone) return normalizeTimezone(session.hostTimezone);
  return normalizeTimezone(fallbackTimezone);
}

function buildAutoEndAt(session, fallbackTimezone = DEFAULT_TIMEZONE) {
  if (!session?.auto_end_enabled) return null;
  const tz = resolveSessionTimezone(session, fallbackTimezone);
  return buildSessionDateTime(session.auto_end_date, session.auto_end_time, tz);
}

function buildScheduledStartAt(session, fallbackTimezone = DEFAULT_TIMEZONE) {
  const tz = resolveSessionTimezone(session, fallbackTimezone);
  return buildSessionDateTime(session?.scheduled_date, session?.scheduled_time, tz);
}

/** Calendar YYYY-MM-DD in the given IANA timezone. */
function todayDateOnlyInZone(timeZone = DEFAULT_TIMEZONE, now = new Date()) {
  const tz = normalizeTimezone(timeZone);
  const parts = getZonedParts(now instanceof Date ? now : new Date(now), tz);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

module.exports = {
  buildSessionDateTime,
  buildAutoEndAt,
  buildScheduledStartAt,
  parseTimeParts,
  resolveSessionTimezone,
  todayDateOnlyInZone,
  getZonedParts
};
