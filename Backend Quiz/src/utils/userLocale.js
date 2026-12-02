"use strict";

const LOCALES = ["en-US", "en-GB"];
const DEFAULT_LOCALE = "en-US";
const DEFAULT_TIMEZONE = "Asia/Kolkata";

let cachedTimeZones = null;

function listSupportedTimeZones() {
  if (cachedTimeZones) return cachedTimeZones;
  try {
    if (typeof Intl.supportedValuesOf === "function") {
      cachedTimeZones = Intl.supportedValuesOf("timeZone");
      return cachedTimeZones;
    }
  } catch {
    // fall through
  }
  cachedTimeZones = [
    "Asia/Kolkata",
    "Europe/London",
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "UTC"
  ];
  return cachedTimeZones;
}

function normalizeLocale(value) {
  const raw = String(value || "")
    .trim()
    .replace("_", "-");
  const lower = raw.toLowerCase();
  if (lower === "en-us" || lower === "en") return "en-US";
  if (lower === "en-gb" || lower === "en-uk") return "en-GB";
  if (LOCALES.includes(raw)) return raw;
  return DEFAULT_LOCALE;
}

function isValidTimeZone(value) {
  const tz = String(value || "").trim();
  if (!tz) return false;
  try {
    Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function normalizeTimezone(value) {
  const tz = String(value || "").trim();
  if (isValidTimeZone(tz)) return tz;
  return DEFAULT_TIMEZONE;
}

/** Format an absolute instant (ISO / Date) in locale + timezone. */
function formatDateTimeInZone(
  value,
  {
    locale = DEFAULT_LOCALE,
    timezone = DEFAULT_TIMEZONE,
    dateStyle = "medium",
    timeStyle = "short"
  } = {}
) {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const loc = normalizeLocale(locale);
  const tz = normalizeTimezone(timezone);
  try {
    return new Intl.DateTimeFormat(loc, {
      dateStyle,
      timeStyle,
      timeZone: tz
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/** Format DATEONLY / YYYY-MM-DD for email/Excel calendar labels. */
function formatDateOnlyForDisplay(dateOnly, { locale = DEFAULT_LOCALE } = {}) {
  if (!dateOnly) return null;
  const parsed = new Date(`${String(dateOnly).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return String(dateOnly).slice(0, 10);
  const loc = normalizeLocale(locale);
  return parsed.toLocaleDateString(loc, {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
}

function formatPlanExpiryForDisplay(dateOnly, { locale = DEFAULT_LOCALE } = {}) {
  return formatDateOnlyForDisplay(dateOnly, { locale });
}

module.exports = {
  LOCALES,
  DEFAULT_LOCALE,
  DEFAULT_TIMEZONE,
  listSupportedTimeZones,
  normalizeLocale,
  normalizeTimezone,
  isValidTimeZone,
  formatDateTimeInZone,
  formatDateOnlyForDisplay,
  formatPlanExpiryForDisplay
};
