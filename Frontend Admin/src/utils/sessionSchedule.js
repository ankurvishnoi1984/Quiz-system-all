import {
  DEFAULT_LOCALE,
  formatDateOnlyForDisplay,
  formatTimeOnlyForDisplay,
  normalizeLocale,
} from './userLocale'

/** Normalize API time (HH:mm or HH:mm:ss) for `<input type="time">`. */
export function toTimeInputValue(time) {
  if (!time) return ''
  return String(time).slice(0, 5)
}

/** Normalize API date for `<input type="date">`. */
export function toDateInputValue(date) {
  if (!date) return ''
  return String(date).slice(0, 10)
}

/**
 * @param {string | null | undefined} date
 * @param {{ locale?: string } | string} [localeOrOptions]
 */
export function formatScheduledDateForDisplay(date, localeOrOptions) {
  const locale =
    typeof localeOrOptions === 'string'
      ? localeOrOptions
      : localeOrOptions?.locale || DEFAULT_LOCALE
  return formatDateOnlyForDisplay(date, { locale: normalizeLocale(locale) })
}

/**
 * @param {string | null | undefined} time
 * @param {{ locale?: string } | string} [localeOrOptions]
 */
export function formatScheduledTimeForDisplay(time, localeOrOptions) {
  const locale =
    typeof localeOrOptions === 'string'
      ? localeOrOptions
      : localeOrOptions?.locale || DEFAULT_LOCALE
  return formatTimeOnlyForDisplay(time, { locale: normalizeLocale(locale) })
}

export function formatScheduledSessionForDisplay(date, time, localeOrOptions) {
  if (!date && !time) return null

  const dateLabel = formatScheduledDateForDisplay(date, localeOrOptions)
  const timeLabel = formatScheduledTimeForDisplay(time, localeOrOptions)

  if (dateLabel && timeLabel) return `${dateLabel} at ${timeLabel}`
  if (dateLabel) return dateLabel
  return timeLabel || null
}
