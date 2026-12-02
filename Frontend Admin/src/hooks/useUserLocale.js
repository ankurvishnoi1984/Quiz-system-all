import { useAuthStore } from '../store/authStore'
import {
  DEFAULT_LOCALE,
  DEFAULT_TIMEZONE,
  normalizeLocale,
  normalizeTimezone,
} from '../utils/userLocale'
import { spell, spellPhrase } from '../utils/spelling'

export function useUserLocale() {
  const user = useAuthStore((state) => state.user)
  const locale = normalizeLocale(user?.locale || DEFAULT_LOCALE)
  const timezone = normalizeTimezone(user?.timezone || DEFAULT_TIMEZONE)
  return {
    locale,
    timezone,
    user,
    spell: (term) => spell(term, locale),
    spellPhrase: (phrase) => spellPhrase(phrase, locale),
  }
}
