import { DEFAULT_TIMEZONE, normalizeTimezone } from './userLocale'

function parseTimeParts(timeStr) {
  const trimmed = String(timeStr || '').trim().slice(0, 5)
  if (!/^\d{2}:\d{2}$/.test(trimmed)) return null
  const [hours, minutes] = trimmed.split(':').map(Number)
  if (hours > 23 || minutes > 59) return null
  return { hours, minutes }
}

function getZonedParts(date, timeZone) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  const parts = {}
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value
  }
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour === '24' ? '0' : parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  }
}

/**
 * Convert wall-clock date+time in an IANA timezone to a UTC Date.
 * Matches Backend Quiz/src/utils/sessionDateTime.js (no luxon).
 */
export function buildSessionDateTime(dateStr, timeStr, timeZone = DEFAULT_TIMEZONE) {
  if (!dateStr || !timeStr) return null
  const datePart = String(dateStr).trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null
  const timeParts = parseTimeParts(timeStr)
  if (!timeParts) return null

  const [year, month, day] = datePart.split('-').map(Number)
  const { hours, minutes } = timeParts
  const tz = normalizeTimezone(timeZone)

  let utcMs = Date.UTC(year, month - 1, day, hours, minutes, 0, 0)
  for (let i = 0; i < 3; i += 1) {
    const parts = getZonedParts(new Date(utcMs), tz)
    const desiredAsUtc = Date.UTC(year, month - 1, day, hours, minutes, 0, 0)
    const actualAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      0,
    )
    const delta = desiredAsUtc - actualAsUtc
    if (delta === 0) break
    utcMs += delta
  }

  const result = new Date(utcMs)
  if (Number.isNaN(result.getTime())) return null
  return result
}
