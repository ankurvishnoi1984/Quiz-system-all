import { useEffect, useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Check, Globe2, LoaderCircle } from 'lucide-react'
import { useAuthStore } from '../store/authStore'
import { updatePreferencesApi } from '../services/authApi'
import {
  DEFAULT_LOCALE,
  DEFAULT_TIMEZONE,
  LOCALE_OPTIONS,
  detectBrowserTimeZone,
  formatDateTimeInZone,
  listTimeZones,
  normalizeLocale,
  normalizeTimezone,
} from '../utils/userLocale'
import {
  formatScheduledDateForDisplay,
  formatScheduledTimeForDisplay,
} from '../utils/sessionSchedule'

function SettingsPage() {
  const accessToken = useAuthStore((state) => state.accessToken)
  const user = useAuthStore((state) => state.user)
  const setAuth = useAuthStore((state) => state.setAuth)
  const accessTokenStore = useAuthStore((state) => state.accessToken)
  const refreshToken = useAuthStore((state) => state.refreshToken)

  const [locale, setLocale] = useState(() => normalizeLocale(user?.locale || DEFAULT_LOCALE))
  const [timezone, setTimezone] = useState(() =>
    normalizeTimezone(user?.timezone || DEFAULT_TIMEZONE),
  )
  const [saveMessage, setSaveMessage] = useState('')
  const [saveError, setSaveError] = useState('')

  useEffect(() => {
    setLocale(normalizeLocale(user?.locale || DEFAULT_LOCALE))
    setTimezone(normalizeTimezone(user?.timezone || DEFAULT_TIMEZONE))
  }, [user?.locale, user?.timezone])

  const timeZones = useMemo(() => listTimeZones(), [])
  const browserTz = useMemo(() => detectBrowserTimeZone(), [])

  const previewNow = formatDateTimeInZone(new Date(), { locale, timezone })
  const previewDate = formatScheduledDateForDisplay('2026-11-30', { locale })
  const previewTime = formatScheduledTimeForDisplay('15:30', { locale })

  const mutation = useMutation({
    mutationFn: () =>
      updatePreferencesApi(accessToken, {
        locale,
        timezone,
      }),
    onSuccess: (response) => {
      const nextUser = response?.data?.user || response?.user
      if (nextUser) {
        setAuth({
          user: { ...user, ...nextUser },
          accessToken: accessTokenStore,
          refreshToken,
        })
      }
      setSaveError('')
      setSaveMessage('Preferences saved.')
    },
    onError: (error) => {
      setSaveMessage('')
      setSaveError(error.message || 'Unable to save preferences')
    },
  })

  const dirty =
    normalizeLocale(user?.locale || DEFAULT_LOCALE) !== locale ||
    normalizeTimezone(user?.timezone || DEFAULT_TIMEZONE) !== timezone

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-navy-700">Account</p>
        <h2 className="mt-1 text-2xl font-bold text-navy-900">Settings</h2>
        <p className="mt-1 text-sm text-slate-600">
          Choose how dates and times appear for you. Quiz questions stay as you write them.
        </p>
      </div>

      <div className="rounded-2xl border border-blue-200/70 bg-white p-5 shadow-sm shadow-blue-900/5">
        <div className="flex items-start gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-sky-50 text-sky-800">
            <Globe2 className="size-5" aria-hidden />
          </span>
          <div>
            <h3 className="text-lg font-bold text-navy-900">Language &amp; region</h3>
            <p className="mt-0.5 text-sm text-slate-600">
              English (US) or English (UK) controls date and time formats.
            </p>
          </div>
        </div>

        <fieldset className="mt-5 space-y-2">
          <legend className="text-sm font-semibold text-slate-700">Language</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {LOCALE_OPTIONS.map((option) => {
              const selected = locale === option.value
              return (
                <label
                  key={option.value}
                  className={`flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-3 ${
                    selected
                      ? 'border-navy-600 bg-blue-50/80'
                      : 'border-blue-100 bg-slate-50/80'
                  }`}
                >
                  <input
                    type="radio"
                    name="locale"
                    className="mt-1"
                    checked={selected}
                    onChange={() => {
                      setLocale(option.value)
                      setSaveMessage('')
                      setSaveError('')
                    }}
                  />
                  <span>
                    <span className="block text-sm font-semibold text-slate-800">
                      {option.label}
                    </span>
                    <span className="block text-xs text-slate-500">{option.description}</span>
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>

        <div className="mt-5 space-y-2">
          <label htmlFor="timezone" className="text-sm font-semibold text-slate-700">
            Timezone
          </label>
          <select
            id="timezone"
            value={timezone}
            onChange={(event) => {
              setTimezone(event.target.value)
              setSaveMessage('')
              setSaveError('')
            }}
            className="input-modern w-full"
          >
            {timeZones.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-slate-500">
              Detected on this device: <span className="font-medium text-slate-700">{browserTz}</span>
            </p>
            {browserTz !== timezone ? (
              <button
                type="button"
                onClick={() => {
                  setTimezone(browserTz)
                  setSaveMessage('')
                  setSaveError('')
                }}
                className="text-xs font-semibold text-navy-800 underline decoration-navy-300 underline-offset-2"
              >
                Use detected timezone
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Preview</p>
          <p className="mt-1">
            Now: <span className="font-semibold text-navy-900">{previewNow || '—'}</span>
          </p>
          <p className="mt-1">
            Sample schedule:{' '}
            <span className="font-semibold text-navy-900">
              {previewDate} at {previewTime}
            </span>
          </p>
        </div>

        {saveError ? (
          <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {saveError}
          </p>
        ) : null}
        {saveMessage ? (
          <p className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700">
            <Check className="size-4" aria-hidden />
            {saveMessage}
          </p>
        ) : null}

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            disabled={!dirty || mutation.isPending || !accessToken}
            onClick={() => mutation.mutate()}
            className="btn-primary inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {mutation.isPending ? <LoaderCircle className="size-4 animate-spin" /> : null}
            {mutation.isPending ? 'Saving…' : 'Save preferences'}
          </button>
        </div>
      </div>
    </section>
  )
}

export default SettingsPage
