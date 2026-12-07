/** Curated fonts for certificate name preview + layout. */
export const CERTIFICATE_FONT_OPTIONS = [
  { id: 'Georgia', label: 'Georgia', stack: 'Georgia, "Times New Roman", serif', google: false },
  {
    id: 'Times New Roman',
    label: 'Times New Roman',
    stack: '"Times New Roman", Times, serif',
    google: false,
  },
  { id: 'Palatino', label: 'Palatino', stack: 'Palatino, "Palatino Linotype", serif', google: false },
  { id: 'Arial', label: 'Arial', stack: 'Arial, Helvetica, sans-serif', google: false },
  { id: 'Helvetica', label: 'Helvetica', stack: 'Helvetica, Arial, sans-serif', google: false },
  { id: 'Verdana', label: 'Verdana', stack: 'Verdana, Geneva, sans-serif', google: false },
  {
    id: 'Trebuchet MS',
    label: 'Trebuchet MS',
    stack: '"Trebuchet MS", Helvetica, sans-serif',
    google: false,
  },
  {
    id: 'Courier New',
    label: 'Courier New',
    stack: '"Courier New", Courier, monospace',
    google: false,
  },
  { id: 'Impact', label: 'Impact', stack: 'Impact, Haettenschweiler, sans-serif', google: false },
  {
    id: 'Playfair Display',
    label: 'Playfair Display',
    stack: '"Playfair Display", Georgia, serif',
    google: true,
  },
  {
    id: 'Montserrat',
    label: 'Montserrat',
    stack: 'Montserrat, Arial, sans-serif',
    google: true,
  },
  {
    id: 'Great Vibes',
    label: 'Great Vibes',
    stack: '"Great Vibes", cursive',
    google: true,
  },
]

export const CERTIFICATE_GOOGLE_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Great+Vibes&family=Montserrat:wght@400;600;700&family=Playfair+Display:wght@400;600;700&display=swap'

export const DEFAULT_CERTIFICATE_LAYOUT = {
  x_percent: 50,
  y_percent: 55,
  font_family: 'Georgia',
  font_size: 48,
  font_weight: '700',
  color: '#1e293b',
  text_align: 'center',
  /** Name box width as % of template width. */
  box_width_percent: 85,
  /** Name box height as % of template height. */
  box_height_percent: 12,
}

/** Host size is defined for this template width (px). */
export const CERTIFICATE_FONT_REFERENCE_WIDTH = 1200
/** Rough average glyph width as a fraction of font size. */
export const CERTIFICATE_GLYPH_WIDTH_RATIO = 0.55
/** Floor relative to scaled base size. */
export const CERTIFICATE_FONT_MIN_RATIO = 0.4
export const CERTIFICATE_FONT_ABSOLUTE_MIN_PX = 8
export const CERTIFICATE_BOX_WIDTH_MIN = 10
export const CERTIFICATE_BOX_WIDTH_MAX = 100
export const CERTIFICATE_BOX_HEIGHT_MIN = 4
export const CERTIFICATE_BOX_HEIGHT_MAX = 40

function clampBoxWidthPercent(value, fallback = DEFAULT_CERTIFICATE_LAYOUT.box_width_percent) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(CERTIFICATE_BOX_WIDTH_MAX, Math.max(CERTIFICATE_BOX_WIDTH_MIN, Math.round(n)))
}

function clampBoxHeightPercent(value, fallback = DEFAULT_CERTIFICATE_LAYOUT.box_height_percent) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(CERTIFICATE_BOX_HEIGHT_MAX, Math.max(CERTIFICATE_BOX_HEIGHT_MIN, Math.round(n)))
}

/**
 * Scale host font_size with template width, then shrink so the name fits the box.
 * Keep in sync with Backend Quiz/src/utils/certificateLayout.js.
 */
export function resolveCertificateNameFontPx({
  fontSize,
  templateWidth,
  templateHeight,
  text,
  boxWidthPercent,
  boxHeightPercent,
  /** @deprecated use boxWidthPercent */
  maxWidthPercent,
} = {}) {
  const size = Number(fontSize)
  const width = Number(templateWidth)
  const height = Number(templateHeight)
  const safeSize = Number.isFinite(size) && size >= 1 ? size : DEFAULT_CERTIFICATE_LAYOUT.font_size
  const safeWidth =
    Number.isFinite(width) && width > 0 ? width : CERTIFICATE_FONT_REFERENCE_WIDTH
  const safeHeight =
    Number.isFinite(height) && height > 0 ? height : Math.round(safeWidth * 0.75)
  const basePx = safeSize * (safeWidth / CERTIFICATE_FONT_REFERENCE_WIDTH)
  const name = String(text || '').trim()
  if (!name) {
    return Math.max(CERTIFICATE_FONT_ABSOLUTE_MIN_PX, basePx)
  }

  const widthPercent = clampBoxWidthPercent(
    boxWidthPercent != null ? boxWidthPercent : maxWidthPercent,
  )
  const heightPercent = clampBoxHeightPercent(boxHeightPercent)
  const maxTextWidth = safeWidth * (widthPercent / 100)
  const maxTextHeight = safeHeight * (heightPercent / 100)

  const estimatedWidth = name.length * basePx * CERTIFICATE_GLYPH_WIDTH_RATIO
  let px = basePx
  if (estimatedWidth > maxTextWidth && estimatedWidth > 0) {
    px = basePx * (maxTextWidth / estimatedWidth)
  }
  if (px > maxTextHeight) {
    px = maxTextHeight
  }
  const floor = Math.max(CERTIFICATE_FONT_ABSOLUTE_MIN_PX, basePx * CERTIFICATE_FONT_MIN_RATIO)
  return Math.max(floor, Math.min(px, maxTextHeight))
}

/** CSS percent box for the name region, anchored by text_align. */
export function getCertificateNameBoxStyle(layout) {
  const normalized = normalizeCertificateLayout(layout)
  const w = normalized.box_width_percent
  const h = normalized.box_height_percent
  const x = normalized.x_percent
  const y = normalized.y_percent
  let left
  if (normalized.text_align === 'left') left = x
  else if (normalized.text_align === 'right') left = x - w
  else left = x - w / 2
  const top = y - h / 2
  return {
    left: `${Math.min(100 - w, Math.max(0, left))}%`,
    top: `${Math.min(100 - h, Math.max(0, top))}%`,
    width: `${w}%`,
    height: `${h}%`,
  }
}

export function normalizeCertificateLayout(raw) {
  const base = { ...DEFAULT_CERTIFICATE_LAYOUT }
  if (!raw || typeof raw !== 'object') return base
  const size = Number(raw.font_size)
  const x = Number(raw.x_percent)
  const y = Number(raw.y_percent)
  const legacyMaxWidth = raw.max_width_percent
  return {
    x_percent: Number.isFinite(x) ? Math.min(100, Math.max(0, x)) : base.x_percent,
    y_percent: Number.isFinite(y) ? Math.min(100, Math.max(0, y)) : base.y_percent,
    font_family: String(raw.font_family || base.font_family),
    font_size:
      Number.isFinite(size) && size >= 1 && size <= 100 ? Math.round(size) : base.font_size,
    font_weight: String(raw.font_weight || base.font_weight),
    color: String(raw.color || base.color),
    text_align: ['left', 'center', 'right'].includes(raw.text_align)
      ? raw.text_align
      : base.text_align,
    box_width_percent: clampBoxWidthPercent(
      raw.box_width_percent != null ? raw.box_width_percent : legacyMaxWidth,
      base.box_width_percent,
    ),
    box_height_percent: clampBoxHeightPercent(raw.box_height_percent, base.box_height_percent),
  }
}

export function certificateFontStack(fontFamily, customFamilyName = 'CertificateCustom') {
  if (fontFamily === customFamilyName || fontFamily === '__custom__') {
    return `"${customFamilyName}", Georgia, serif`
  }
  const found = CERTIFICATE_FONT_OPTIONS.find((f) => f.id === fontFamily)
  return found?.stack || `"${fontFamily}", Georgia, serif`
}
