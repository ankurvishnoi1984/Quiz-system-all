import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  applyUserContextChange,
  getZoomSdkBridgeDiagnostic,
  isBrowserDemoContext,
  isHostLikeRole,
  isLikelyZoomClient,
  isLinuxZoomClient,
  messageForSdkBootFailure,
  resetZoomSdkForRetry,
  resolveZoomMeetingContext,
  subscribeMyUserContextChange,
  ZOOM_RESOLVE_WATCHDOG_MS,
} from '../../utils/zoomContext'
import { EmbedShell } from '../embed/EmbedControlsPage'
import ZoomHostPanel from './ZoomHostPanel'
import ZoomParticipantPanel from './ZoomParticipantPanel'

function messageForResolveError(err) {
  if (err?.code === 'ZOOM_OUT_OF_MEETING') {
    return (
      err.message ||
      'Open the Quiz app from inside a Zoom meeting (Apps during the call), not only from the main Apps tab.'
    )
  }
  if (err?.code === 'ZOOM_SDK_TIMEOUT' || err?.code === 'ZOOM_SDK_FAILED') {
    return messageForSdkBootFailure(err)
  }
  return err?.message || 'Failed to load Zoom context'
}

function BrowserDemoBanner() {
  return (
    <div className="rounded-xl border border-[#F2AF00]/50 border-l-[4px] border-l-[#F2AF00] bg-[#FFF6DB]/90 px-3 py-2 text-xs text-[#8A6200]">
      <p className="font-semibold">Browser demo</p>
      <p className="mt-0.5 leading-relaxed text-[#8A6200]/85">
        Not inside Zoom. You can sign in and link a session here for local testing. For the real
        in-meeting flow, start a meeting → bottom toolbar <span className="font-semibold">Apps</span>{' '}
        (or More → Apps) → open this app.
      </p>
    </div>
  )
}

/**
 * Zoom App home URL entry. Resolves meeting context (SDK or mock) and routes
 * host vs participant experiences.
 */
export default function ZoomAppPage() {
  const [searchParams] = useSearchParams()
  const [context, setContext] = useState(null)
  const [error, setError] = useState('')
  const [errorCode, setErrorCode] = useState('')
  const [loading, setLoading] = useState(true)
  const [retryToken, setRetryToken] = useState(0)
  const [elapsedSec, setElapsedSec] = useState(0)
  const forceRole = searchParams.get('forceRole')

  useEffect(() => {
    let cancelled = false
    let settled = false

    const finishError = (code, message) => {
      if (cancelled || settled) return
      settled = true
      setErrorCode(code)
      setError(message)
      setContext(null)
      setLoading(false)
    }

    const finishOk = (nextContext) => {
      if (cancelled || settled) return
      settled = true
      setContext(nextContext)
      setError('')
      setErrorCode('')
      setLoading(false)
    }

    setLoading(true)
    setError('')
    setErrorCode('')
    setContext(null)
    setElapsedSec(0)

    // Only fires if resolve never settles (should be rare now — browser demo returns fast).
    const watchdog = setTimeout(() => {
      if (cancelled || settled) return
      finishError(
        'ZOOM_SDK_TIMEOUT',
        isLikelyZoomClient()
          ? messageForSdkBootFailure({ code: 'ZOOM_SDK_TIMEOUT' })
          : 'Zoom took too long to start the app. Start a meeting, then open this app from the in-meeting Apps button (or More → Apps). Or use a Share → Zoom local mock link in the browser.',
      )
      resetZoomSdkForRetry()
    }, ZOOM_RESOLVE_WATCHDOG_MS)

    const tick = setInterval(() => {
      if (!cancelled && !settled) setElapsedSec((value) => value + 1)
    }, 1000)

    ;(async () => {
      try {
        const resolved = await resolveZoomMeetingContext(searchParams)
        if (cancelled || settled) return
        if (!resolved) {
          finishError(
            'ZOOM_NO_CONTEXT',
            'Open the Quiz app from inside a Zoom meeting (Apps during the call), not only from the main Apps tab. For browser-only testing, use a Share → Zoom local mock link.',
          )
          return
        }
        const role =
          forceRole === 'host' || forceRole === 'participant'
            ? forceRole === 'host'
              ? 'host'
              : 'participant'
            : resolved.role
        finishOk({ ...resolved, role })
      } catch (err) {
        if (cancelled || settled) return
        finishError(err?.code || 'ZOOM_RESOLVE_FAILED', messageForResolveError(err))
      } finally {
        clearTimeout(watchdog)
        clearInterval(tick)
      }
    })()

    return () => {
      cancelled = true
      clearTimeout(watchdog)
      clearInterval(tick)
    }
  }, [searchParams, forceRole, retryToken])

  const handleRetry = () => {
    resetZoomSdkForRetry()
    setRetryToken((value) => value + 1)
  }

  const isSdkContext = context?.source === 'sdk'
  const showBrowserDemoBanner = isBrowserDemoContext(context)

  useEffect(() => {
    if (!isSdkContext) return undefined
    return subscribeMyUserContextChange((event) => {
      setContext((prev) => {
        if (!prev) return prev
        const next = applyUserContextChange(prev, event)
        if (forceRole === 'host' || forceRole === 'participant') {
          return { ...next, role: forceRole === 'host' ? 'host' : 'participant' }
        }
        if (next.status === 'unauthenticated') {
          return { ...next, role: 'participant' }
        }
        return next
      })
    })
  }, [isSdkContext, forceRole])

  const likelyZoom = isLikelyZoomClient()
  const linuxZoomClient = isLinuxZoomClient()
  const bridgeDiag =
    errorCode === 'ZOOM_SDK_TIMEOUT' || errorCode === 'ZOOM_SDK_FAILED'
      ? getZoomSdkBridgeDiagnostic()
      : null

  if (loading) {
    let waitHint = `Waiting ${elapsedSec}s — browser demo starts automatically if Zoom SDK is unavailable.`
    if (linuxZoomClient) {
      waitHint = 'Zoom Apps SDK is not supported on Linux — use Windows or macOS Zoom Workplace.'
    } else if (likelyZoom) {
      if (elapsedSec >= 10) {
        waitHint = `Still waiting for Zoom Apps SDK… ${elapsedSec}s. If this hangs, update Zoom Workplace or reopen the app from the in-meeting Apps panel.`
      } else if (elapsedSec >= 5) {
        waitHint = `Still connecting to Zoom Apps SDK… ${elapsedSec}s`
      } else {
        waitHint = `Connecting to Zoom Apps SDK… ${elapsedSec}s`
      }
    }
    return (
      <EmbedShell brandTheme>
        <p className="rounded-xl border border-blue-200/70 bg-white p-4 text-sm text-slate-600">
          Starting Zoom Quiz app…
        </p>
        <p className="text-[11px] text-slate-500">{waitHint}</p>
      </EmbedShell>
    )
  }

  if (error || !context) {
    const outOfMeeting =
      errorCode === 'ZOOM_OUT_OF_MEETING' || errorCode === 'ZOOM_NO_CONTEXT'
    const sdkFailed =
      errorCode === 'ZOOM_SDK_TIMEOUT' || errorCode === 'ZOOM_SDK_FAILED'
    const linuxZoom = Boolean(bridgeDiag?.linuxUnsupported || linuxZoomClient)
    const bridgePresent =
      bridgeDiag?.bridge === 'webview' || bridgeDiag?.bridge === 'webkit'
    const sdkTitle = linuxZoom
      ? 'Zoom Apps SDK not supported on Linux'
      : bridgePresent
        ? 'Zoom bridge present — no config reply'
        : 'Zoom SDK did not connect'
    const sdkHint = linuxZoom
      ? 'Use Windows or macOS Zoom Workplace for in-meeting Apps. Linux Zoom can open the panel but will not complete zoomSdk.config().'
      : bridgePresent
        ? 'If webviewMessages=0, Marketplace domains highq… and demoquizapi… must show Allowed (not “requires review”). Enable webview DevTools, check console for 403s, finish Local Test, remove/re-add the app, then Try again.'
        : 'Check Marketplace → Features → Zoom App SDK and domain allow-list (both custom domains Allowed), then remove/re-add the app and Try again.'
    const showSdkPanel = sdkFailed && (likelyZoom || linuxZoom)
    return (
      <EmbedShell brandTheme>
        <div className="rounded-xl border border-[#1365B0]/30 border-l-[4px] border-l-[#F2AF00] bg-[#E8F3FB]/90 p-4 text-sm text-[#0C4578]">
          <p className="font-semibold">
            {outOfMeeting
              ? 'Open from a Zoom meeting'
              : showSdkPanel
                ? sdkTitle
                : 'Zoom context unavailable'}
          </p>
          <p className="mt-1 text-xs leading-relaxed">{error}</p>
          {showSdkPanel ? (
            <>
              <p className="mt-2 text-xs leading-relaxed text-[#1365B0]/85">{sdkHint}</p>
              {bridgeDiag ? (
                <pre className="mt-2 max-h-40 overflow-auto rounded-lg border border-[#1365B0]/20 bg-white/80 p-2 text-[10px] leading-relaxed text-slate-700">
                  {`origin=${bridgeDiag.origin}
os=${bridgeDiag.os}
bridge=${bridgeDiag.bridge}
chrome.webview=${bridgeDiag.chromeWebview}
webkit.jsOCHelper=${bridgeDiag.webkitJsOcHelper}
webviewMessages=${bridgeDiag.webviewMessages}
inIframe=${bridgeDiag.inIframe}
likelyZoom=${bridgeDiag.likelyZoom}
linuxUnsupported=${bridgeDiag.linuxUnsupported}
lastConfig=${bridgeDiag.lastConfigDetail || '(none)'}
ua=${bridgeDiag.uaSnippet}`}
                </pre>
              ) : null}
            </>
          ) : (
            <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs leading-relaxed text-[#1365B0]/85">
              <li>Click New Meeting (or join a meeting you host).</li>
              <li>
                On the <span className="font-semibold">bottom meeting toolbar</span>, click{' '}
                <span className="font-semibold">Apps</span>. If missing, click{' '}
                <span className="font-semibold">More (…)</span> → Apps.
              </li>
              <li>
                Open <span className="font-semibold">General app 485</span> / Quiz from My Apps.
              </li>
            </ol>
          )}
          <button
            type="button"
            onClick={handleRetry}
            className="mt-3 h-10 w-full rounded-lg bg-[#1365B0] text-sm font-semibold text-white shadow-sm shadow-[#1365B0]/25 transition hover:bg-[#0F5A9E]"
          >
            Try again
          </button>
          {!likelyZoom && !linuxZoom ? (
            <p className="mt-3 text-[11px] text-[#1365B0]/80">
              Or open in the browser:{' '}
              <code className="rounded bg-white/70 px-1">
                /zoom/app?mockMeetingUuid=dev-1&amp;mockRole=host&amp;sessionCode=ABC123
              </code>
            </p>
          ) : null}
        </div>
      </EmbedShell>
    )
  }

  const panel = isHostLikeRole(context.role) && context.status !== 'unauthenticated' ? (
    <ZoomHostPanel context={context} />
  ) : (
    <ZoomParticipantPanel context={context} />
  )

  // Never show “Not inside Zoom” browser-demo chrome on Linux Zoom Workplace.
  if (!showBrowserDemoBanner || linuxZoomClient) return panel

  // Banner only — do not wrap another min-h-dvh EmbedShell above the host/participant panel.
  return (
    <div className="bg-[linear-gradient(160deg,#DCEAF5_0%,#F3F7FA_42%,#EEF4F9_72%,#E8F0F6_100%)]">
      <div className="mx-auto max-w-md space-y-3 px-3 pt-3">
        <BrowserDemoBanner />
      </div>
      {panel}
    </div>
  )
}
