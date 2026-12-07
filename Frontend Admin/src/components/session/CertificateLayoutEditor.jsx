import { useEffect, useRef, useState } from 'react'
import { Download, FileUp, Loader2, X } from 'lucide-react'
import { resolveQuestionMediaUrl } from '../../utils/questionMedia'
import {
  CERTIFICATE_BOX_HEIGHT_MAX,
  CERTIFICATE_BOX_HEIGHT_MIN,
  CERTIFICATE_BOX_WIDTH_MAX,
  CERTIFICATE_BOX_WIDTH_MIN,
  CERTIFICATE_FONT_OPTIONS,
  CERTIFICATE_GOOGLE_FONTS_HREF,
  certificateFontStack,
  getCertificateNameBoxStyle,
  normalizeCertificateLayout,
  resolveCertificateNameFontPx,
} from '../../utils/certificateFonts'
import { downloadCertificatePreviewPng } from '../../utils/certificatePreviewDownload'
import { useUserLocale } from '../../hooks/useUserLocale'

const DEFAULT_SAMPLE_NAME = 'Participant Name'
const CUSTOM_FAMILY = 'CertificateCustom'

const RESIZE_HANDLES = [
  { id: 'nw', className: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize' },
  { id: 'n', className: 'left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize' },
  { id: 'ne', className: 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize' },
  { id: 'e', className: 'right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize' },
  { id: 'se', className: 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize' },
  { id: 's', className: 'left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-ns-resize' },
  { id: 'sw', className: 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize' },
  { id: 'w', className: 'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize' },
]

/**
 * Drag-position / resize name box on certificate template + typography controls.
 */
export function CertificateLayoutEditor({
  enabled,
  onEnabledChange,
  templateUrl,
  onTemplateUpload,
  onTemplateClear,
  templateUploading = false,
  templateError = '',
  customFontUrl,
  onFontUpload,
  onFontClear,
  fontUploading = false,
  fontError = '',
  layout,
  onLayoutChange,
  canUpload = true,
}) {
  const { spell } = useUserLocale()
  const templateInputRef = useRef(null)
  const fontInputRef = useRef(null)
  const stageRef = useRef(null)
  const templateImgRef = useRef(null)
  const dragRef = useRef(null)
  const layoutRef = useRef(normalizeCertificateLayout(layout))
  const normalized = normalizeCertificateLayout(layout)
  layoutRef.current = normalized

  const [fontsReady, setFontsReady] = useState(false)
  const [fontSizeDraft, setFontSizeDraft] = useState(String(normalized.font_size))
  const [testName, setTestName] = useState(DEFAULT_SAMPLE_NAME)
  const [templateNaturalWidth, setTemplateNaturalWidth] = useState(0)
  const [templateNaturalHeight, setTemplateNaturalHeight] = useState(0)
  const [stageWidth, setStageWidth] = useState(0)
  const [downloadBusy, setDownloadBusy] = useState(false)
  const [downloadError, setDownloadError] = useState('')
  const [boxSelected, setBoxSelected] = useState(true)

  useEffect(() => {
    setFontSizeDraft(String(normalized.font_size))
  }, [normalized.font_size])

  useEffect(() => {
    if (document.getElementById('certificate-google-fonts')) {
      setFontsReady(true)
      return undefined
    }
    const link = document.createElement('link')
    link.id = 'certificate-google-fonts'
    link.rel = 'stylesheet'
    link.href = CERTIFICATE_GOOGLE_FONTS_HREF
    link.onload = () => setFontsReady(true)
    document.head.appendChild(link)
    return undefined
  }, [])

  useEffect(() => {
    if (!customFontUrl) return undefined
    const href = resolveQuestionMediaUrl(customFontUrl)
    if (!href) return undefined
    const styleId = 'certificate-custom-font-face'
    let style = document.getElementById(styleId)
    if (!style) {
      style = document.createElement('style')
      style.id = styleId
      document.head.appendChild(style)
    }
    style.textContent = `
      @font-face {
        font-family: '${CUSTOM_FAMILY}';
        src: url('${href}');
        font-weight: normal;
        font-style: normal;
      }
    `
    return undefined
  }, [customFontUrl])

  useEffect(() => {
    const el = stageRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const sync = () => setStageWidth(el.clientWidth || 0)
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [templateUrl, enabled])

  const updateLayout = (patch) => {
    onLayoutChange(normalizeCertificateLayout({ ...layoutRef.current, ...patch }))
  }

  const pointerToPercent = (clientX, clientY) => {
    const el = stageRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    return {
      x: ((clientX - rect.left) / rect.width) * 100,
      y: ((clientY - rect.top) / rect.height) * 100,
      rect,
    }
  }

  const startDrag = (mode, event) => {
    event.preventDefault()
    event.stopPropagation()
    setBoxSelected(true)
    const point = pointerToPercent(event.clientX, event.clientY)
    if (!point) return
    const current = layoutRef.current
    dragRef.current = {
      mode,
      startX: point.x,
      startY: point.y,
      origin: { ...current },
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const onStagePointerMove = (event) => {
    const drag = dragRef.current
    if (!drag) return
    const point = pointerToPercent(event.clientX, event.clientY)
    if (!point) return
    const dx = point.x - drag.startX
    const dy = point.y - drag.startY
    const o = drag.origin

    if (drag.mode === 'move') {
      updateLayout({
        x_percent: Math.min(100, Math.max(0, o.x_percent + dx)),
        y_percent: Math.min(100, Math.max(0, o.y_percent + dy)),
      })
      return
    }

    let nextW = o.box_width_percent
    let nextH = o.box_height_percent
    let nextX = o.x_percent
    let nextY = o.y_percent
    const mode = drag.mode

    if (mode.includes('e')) nextW = o.box_width_percent + dx
    if (mode.includes('w')) {
      nextW = o.box_width_percent - dx
      if (o.text_align === 'center') nextX = o.x_percent + dx / 2
      else if (o.text_align === 'left') nextX = o.x_percent + dx
      // right align: anchor stays at right edge (x)
    }
    if (mode.includes('s')) nextH = o.box_height_percent + dy
    if (mode.includes('n')) {
      nextH = o.box_height_percent - dy
      nextY = o.y_percent + dy / 2
    }

    nextW = Math.min(
      CERTIFICATE_BOX_WIDTH_MAX,
      Math.max(CERTIFICATE_BOX_WIDTH_MIN, Math.round(nextW)),
    )
    nextH = Math.min(
      CERTIFICATE_BOX_HEIGHT_MAX,
      Math.max(CERTIFICATE_BOX_HEIGHT_MIN, Math.round(nextH)),
    )

    updateLayout({
      box_width_percent: nextW,
      box_height_percent: nextH,
      x_percent: Math.min(100, Math.max(0, nextX)),
      y_percent: Math.min(100, Math.max(0, nextY)),
    })
  }

  const endDrag = () => {
    dragRef.current = null
  }

  const usingCustom =
    Boolean(customFontUrl) &&
    (normalized.font_family === CUSTOM_FAMILY || normalized.font_family === '__custom__')
  const fontStack = certificateFontStack(
    usingCustom ? CUSTOM_FAMILY : normalized.font_family,
    CUSTOM_FAMILY,
  )
  const previewSrc = resolveQuestionMediaUrl(templateUrl)
  const previewName = String(testName || '').trim() || DEFAULT_SAMPLE_NAME
  const resolvedTemplatePx = resolveCertificateNameFontPx({
    fontSize: normalized.font_size,
    templateWidth: templateNaturalWidth || undefined,
    templateHeight: templateNaturalHeight || undefined,
    text: previewName,
    boxWidthPercent: normalized.box_width_percent,
    boxHeightPercent: normalized.box_height_percent,
  })
  const previewScale =
    templateNaturalWidth > 0 && stageWidth > 0 ? stageWidth / templateNaturalWidth : 0.35
  const previewFontPx = Math.max(8, resolvedTemplatePx * previewScale)
  const boxStyle = getCertificateNameBoxStyle(normalized)

  const handleDownloadPreview = async () => {
    if (downloadBusy || !previewSrc) return
    setDownloadBusy(true)
    setDownloadError('')
    try {
      await downloadCertificatePreviewPng({
        templateUrl,
        customFontUrl,
        layout: normalized,
        participantName: previewName,
      })
    } catch (error) {
      setDownloadError(error?.message || 'Could not download certificate preview.')
    } finally {
      setDownloadBusy(false)
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-amber-200/80 bg-amber-50/40 p-3">
      <label className="flex items-center justify-between gap-3 rounded-xl border border-blue-200/70 bg-white px-3 py-3">
        <div>
          <p className="text-sm font-semibold text-slate-700">Issue certificate for this session</p>
          <p className="text-xs text-slate-500">
            Upload a template and place the participant name. You can enable download from Live after
            the session.
          </p>
        </div>
        <input
          type="checkbox"
          checked={Boolean(enabled)}
          onChange={(event) => onEnabledChange(event.target.checked)}
          className="h-5 w-5 rounded border-slate-300 text-navy-700 focus:ring-blue-500/40"
        />
      </label>

      {enabled ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-blue-200/70 bg-white px-3 py-3">
            <p className="text-sm font-semibold text-slate-700">Certificate template</p>
            <p className="mt-1 text-xs text-slate-500">PNG, JPG, or WebP. Landscape works best.</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                ref={templateInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) void onTemplateUpload(file)
                }}
              />
              <button
                type="button"
                disabled={templateUploading || !canUpload}
                onClick={() => templateInputRef.current?.click()}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-blue-200/70 bg-white px-3 text-sm font-semibold text-navy-800 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {templateUploading ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <FileUp className="size-4" />
                )}
                {previewSrc ? 'Replace template' : 'Upload template'}
              </button>
              {previewSrc ? (
                <button
                  type="button"
                  disabled={templateUploading}
                  onClick={() => {
                    setTemplateNaturalWidth(0)
                    setTemplateNaturalHeight(0)
                    onTemplateClear()
                  }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 text-sm font-semibold text-red-700 transition hover:bg-red-50"
                >
                  <X className="size-4" />
                  Remove
                </button>
              ) : null}
            </div>
            {templateError ? (
              <p className="mt-1.5 text-xs font-semibold text-red-700">{templateError}</p>
            ) : null}
          </div>

          {previewSrc ? (
            <>
              <div className="rounded-xl border border-blue-200/70 bg-white px-3 py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-700">Name box</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Drag the box to move it. Pull the corners or edges to resize. Click outside the
                      box to hide guides; click the name again to edit.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={downloadBusy}
                    onClick={() => void handleDownloadPreview()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-blue-200/70 bg-navy-900 px-3 text-sm font-semibold text-white transition hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {downloadBusy ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Download className="size-4" />
                    )}
                    Download preview
                  </button>
                </div>

                <label className="mt-3 block text-sm font-semibold text-slate-700" htmlFor="cert-test-name">
                  Test name
                </label>
                <input
                  id="cert-test-name"
                  type="text"
                  value={testName}
                  onChange={(event) => setTestName(event.target.value)}
                  placeholder={DEFAULT_SAMPLE_NAME}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-500/15"
                />
                <p className="mt-1 text-xs text-slate-500">
                  Not saved with the session — only for preview and download testing.
                </p>
                {downloadError ? (
                  <p className="mt-1.5 text-xs font-semibold text-red-700">{downloadError}</p>
                ) : null}

                <div
                  ref={stageRef}
                  className="relative mt-3 w-full select-none overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                  onPointerDown={(event) => {
                    if (!event.target.closest?.('[data-cert-name-box]')) {
                      setBoxSelected(false)
                    }
                  }}
                  onPointerMove={onStagePointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                >
                  <img
                    ref={templateImgRef}
                    src={previewSrc}
                    alt="Certificate template preview"
                    className="pointer-events-none block w-full object-contain"
                    draggable={false}
                    onLoad={(event) => {
                      setTemplateNaturalWidth(event.currentTarget.naturalWidth || 0)
                      setTemplateNaturalHeight(event.currentTarget.naturalHeight || 0)
                      if (stageRef.current) {
                        setStageWidth(stageRef.current.clientWidth || 0)
                      }
                    }}
                  />

                  <div
                    data-cert-name-box
                    className={`absolute transition-colors ${
                      boxSelected
                        ? 'border-2 border-sky-500/90 bg-sky-400/10 shadow-[0_0_0_1px_rgba(14,165,233,0.35)]'
                        : 'border border-transparent bg-transparent'
                    }`}
                    style={boxStyle}
                    onPointerDown={(event) => startDrag('move', event)}
                  >
                    <div
                      className="flex h-full w-full items-center overflow-hidden px-1"
                      style={{
                        justifyContent:
                          normalized.text_align === 'left'
                            ? 'flex-start'
                            : normalized.text_align === 'right'
                              ? 'flex-end'
                              : 'center',
                        color: normalized.color,
                        fontFamily: fontStack,
                        fontSize: `${previewFontPx}px`,
                        fontWeight: normalized.font_weight,
                        textAlign: normalized.text_align,
                        textShadow: '0 1px 2px rgba(255,255,255,0.65)',
                        whiteSpace: 'nowrap',
                        opacity:
                          fontsReady ||
                          !CERTIFICATE_FONT_OPTIONS.find((f) => f.id === normalized.font_family)
                            ?.google
                            ? 1
                            : 0.85,
                      }}
                    >
                      {previewName}
                    </div>

                    {boxSelected
                      ? RESIZE_HANDLES.map((handle) => (
                          <button
                            key={handle.id}
                            type="button"
                            aria-label={`Resize ${handle.id}`}
                            className={`absolute z-10 size-3 rounded-sm border border-white bg-sky-600 shadow ${handle.className}`}
                            onPointerDown={(event) => startDrag(handle.id, event)}
                          />
                        ))
                      : null}
                  </div>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  Box {normalized.box_width_percent}% × {normalized.box_height_percent}% of the
                  certificate.
                </p>
              </div>

              <div className="grid gap-3 rounded-xl border border-blue-200/70 bg-white px-3 py-3 md:grid-cols-2">
                <div className="md:col-span-2">
                  <label className="text-sm font-semibold text-slate-700" htmlFor="cert-font-family">
                    Font family
                  </label>
                  <select
                    id="cert-font-family"
                    value={usingCustom ? CUSTOM_FAMILY : normalized.font_family}
                    onChange={(event) => updateLayout({ font_family: event.target.value })}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    style={{ fontFamily: fontStack }}
                  >
                    {CERTIFICATE_FONT_OPTIONS.map((font) => (
                      <option key={font.id} value={font.id} style={{ fontFamily: font.stack }}>
                        {font.label}
                      </option>
                    ))}
                    {customFontUrl ? (
                      <option
                        value={CUSTOM_FAMILY}
                        style={{ fontFamily: `"${CUSTOM_FAMILY}", Georgia, serif` }}
                      >
                        Custom uploaded font
                      </option>
                    ) : null}
                  </select>
                </div>

                <div>
                  <label className="text-sm font-semibold text-slate-700" htmlFor="cert-font-size">
                    Max font size
                  </label>
                  <input
                    id="cert-font-size"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={100}
                    step={1}
                    value={fontSizeDraft}
                    onChange={(event) => {
                      const raw = event.target.value
                      if (raw === '') {
                        setFontSizeDraft('')
                        return
                      }
                      if (!/^\d{1,3}$/.test(raw)) return
                      const next = Number(raw)
                      if (!Number.isFinite(next) || next > 100) return
                      setFontSizeDraft(raw)
                      if (next >= 1) {
                        updateLayout({ font_size: next })
                      }
                    }}
                    onBlur={() => {
                      const next = Number(fontSizeDraft)
                      const clamped =
                        Number.isFinite(next) && next >= 1 && next <= 100
                          ? Math.round(next)
                          : normalized.font_size
                      setFontSizeDraft(String(clamped))
                      updateLayout({ font_size: clamped })
                    }}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Starting size; long names shrink to stay inside the box.
                  </p>
                </div>
                <div>
                  <label className="text-sm font-semibold text-slate-700" htmlFor="cert-font-weight">
                    Font weight
                  </label>
                  <select
                    id="cert-font-weight"
                    value={normalized.font_weight}
                    onChange={(event) => updateLayout({ font_weight: event.target.value })}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                  >
                    <option value="400">Regular (400)</option>
                    <option value="500">Medium (500)</option>
                    <option value="600">Semi-bold (600)</option>
                    <option value="700">Bold (700)</option>
                    <option value="800">Extra-bold (800)</option>
                  </select>
                </div>
                <div>
                  <label className="text-sm font-semibold text-slate-700" htmlFor="cert-color">
                    {spell('Color')}
                  </label>
                  <input
                    id="cert-color"
                    type="color"
                    value={normalized.color}
                    onChange={(event) => updateLayout({ color: event.target.value })}
                    className="mt-1 h-10 w-full cursor-pointer rounded-lg border border-slate-300 bg-white px-1"
                  />
                </div>
                <div>
                  <label className="text-sm font-semibold text-slate-700" htmlFor="cert-align">
                    Alignment
                  </label>
                  <select
                    id="cert-align"
                    value={normalized.text_align}
                    onChange={(event) => updateLayout({ text_align: event.target.value })}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                  >
                    <option value="left">Left</option>
                    <option value="center">{spell('Center')}</option>
                    <option value="right">Right</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <p className="text-sm font-semibold text-slate-700">Custom font (optional)</p>
                  <p className="mt-1 text-xs text-slate-500">TTF, OTF, WOFF, or WOFF2 up to 5 MB.</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      ref={fontInputRef}
                      type="file"
                      accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        if (file) void onFontUpload(file)
                      }}
                    />
                    <button
                      type="button"
                      disabled={fontUploading || !canUpload}
                      onClick={() => fontInputRef.current?.click()}
                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-blue-200/70 bg-white px-3 text-sm font-semibold text-navy-800 transition hover:bg-blue-50 disabled:opacity-60"
                    >
                      {fontUploading ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <FileUp className="size-4" />
                      )}
                      {customFontUrl ? 'Replace font' : 'Upload font'}
                    </button>
                    {customFontUrl ? (
                      <button
                        type="button"
                        disabled={fontUploading}
                        onClick={() => {
                          onFontClear()
                          if (usingCustom) updateLayout({ font_family: 'Georgia' })
                        }}
                        className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 text-sm font-semibold text-red-700 hover:bg-red-50"
                      >
                        <X className="size-4" />
                        Remove font
                      </button>
                    ) : null}
                  </div>
                  {fontError ? (
                    <p className="mt-1.5 text-xs font-semibold text-red-700">{fontError}</p>
                  ) : null}
                </div>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export default CertificateLayoutEditor
