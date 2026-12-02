export const LOCALES = Object.freeze(['en-US', 'en-GB'])
export const DEFAULT_LOCALE = 'en-US'
export const DEFAULT_TIMEZONE = 'Asia/Kolkata'

export const LOCALE_OPTIONS = [
  {
    value: 'en-US',
    label: 'English (United States)',
    description: 'Dates like Nov 30, 2026 · 12-hour time',
  },
  {
    value: 'en-GB',
    label: 'English (United Kingdom)',
    description: 'Dates like 30 Nov 2026 · 24-hour time',
  },
]

export function normalizeLocale(value) {
  const raw = String(value || '')
    .trim()
    .replace('_', '-')
  const lower = raw.toLowerCase()
  if (lower === 'en-us' || lower === 'en') return 'en-US'
  if (lower === 'en-gb' || lower === 'en-uk') return 'en-GB'
  if (LOCALES.includes(raw)) return raw
  return DEFAULT_LOCALE
}

export function isValidTimeZone(value) {
  const tz = String(value || '').trim()
  if (!tz) return false
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date())
    return true
  } catch {
    return false
  }
}

export function normalizeTimezone(value) {
  const tz = String(value || '').trim()
  if (isValidTimeZone(tz)) return tz
  return DEFAULT_TIMEZONE
}

export function detectBrowserTimeZone() {
  try {
    return normalizeTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone)
  } catch {
    return DEFAULT_TIMEZONE
  }
}

export function listTimeZones() {
  try {
    if (typeof Intl.supportedValuesOf === 'function') {
      return Intl.supportedValuesOf('timeZone')
    }
  } catch {
    // fall through
  }
  return [
    'Asia/Kolkata',
    'Europe/London',
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Los_Angeles',
    'UTC',
  ]
}

/** Format an absolute instant (ISO / Date) in the user's timezone + locale. */
export function formatDateTimeInZone(
  value,
  { locale = DEFAULT_LOCALE, timezone = DEFAULT_TIMEZONE, dateStyle = 'medium', timeStyle = 'short' } = {},
) {
  if (value == null || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const loc = normalizeLocale(locale)
  const tz = normalizeTimezone(timezone)
  try {
    return new Intl.DateTimeFormat(loc, {
      dateStyle,
      timeStyle,
      timeZone: tz,
    }).format(date)
  } catch {
    return date.toISOString()
  }
}

/** Format a DATEONLY / YYYY-MM-DD for display (calendar label, noon local to avoid day shift). */
export function formatDateOnlyForDisplay(dateOnly, { locale = DEFAULT_LOCALE } = {}) {
  if (!dateOnly) return null
  const parsed = new Date(`${String(dateOnly).slice(0, 10)}T12:00:00`)
  if (Number.isNaN(parsed.getTime())) return null
  const loc = normalizeLocale(locale)
  return parsed.toLocaleDateString(loc, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

/** Format HH:mm wall-clock with locale (en-GB → 24h, en-US → 12h). */
export function formatTimeOnlyForDisplay(time, { locale = DEFAULT_LOCALE } = {}) {
  if (!time) return null
  const [hours, minutes] = String(time).slice(0, 5).split(':')
  const parsed = new Date()
  parsed.setHours(Number(hours), Number(minutes), 0, 0)
  if (Number.isNaN(parsed.getTime())) return null
  const loc = normalizeLocale(locale)
  return parsed.toLocaleTimeString(loc, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: loc !== 'en-GB',
  })
}

export function formatPlanExpiryForDisplay(dateOnly, { locale = DEFAULT_LOCALE } = {}) {
  if (!dateOnly) return null
  const parsed = new Date(`${String(dateOnly).slice(0, 10)}T12:00:00`)
  if (Number.isNaN(parsed.getTime())) return String(dateOnly).slice(0, 10)
  const loc = normalizeLocale(locale)
  return parsed.toLocaleDateString(loc, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

/** Excel-friendly datetime cell; falls back to em dash. */
export function formatExcelDateTime(
  value,
  { locale = DEFAULT_LOCALE, timezone = DEFAULT_TIMEZONE } = {},
) {
  if (!value) return '—'
  return formatDateTimeInZone(value, { locale, timezone }) || '—'
}
