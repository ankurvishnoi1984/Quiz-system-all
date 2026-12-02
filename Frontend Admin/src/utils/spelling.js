import { normalizeLocale, DEFAULT_LOCALE } from './userLocale'

/**
 * Light en-US ↔ en-GB chrome spelling for Admin UI.
 * Not a full i18n catalog — quiz content stays as the host wrote it.
 */
const GB_SPELLINGS = Object.freeze({
  Color: 'Colour',
  color: 'colour',
  Colors: 'Colours',
  colors: 'colours',
  Customize: 'Customise',
  customize: 'customise',
  Customized: 'Customised',
  customized: 'customised',
  Center: 'Centre',
  center: 'centre',
  Organization: 'Organisation',
  organization: 'organisation',
})

export function spell(term, locale = DEFAULT_LOCALE) {
  const loc = normalizeLocale(locale)
  if (loc !== 'en-GB') return term
  return GB_SPELLINGS[term] ?? term
}

/** Apply known word swaps inside a short chrome phrase. */
export function spellPhrase(phrase, locale = DEFAULT_LOCALE) {
  const loc = normalizeLocale(locale)
  if (loc !== 'en-GB' || !phrase) return phrase
  return String(phrase).replace(
    /\b(Color|color|Colors|colors|Customize|customize|Customized|customized|Center|center|Organization|organization)\b/g,
    (match) => GB_SPELLINGS[match] || match,
  )
}
