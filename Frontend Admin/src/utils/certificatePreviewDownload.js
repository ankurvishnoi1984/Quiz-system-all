import {
  certificateFontStack,
  normalizeCertificateLayout,
  resolveCertificateNameFontPx,
} from './certificateFonts'
import { resolveQuestionMediaUrl } from './questionMedia'

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not load certificate template image.'))
    img.src = src
  })
}

/**
 * Render a full-resolution certificate PNG in the browser for Look-section testing.
 */
export async function downloadCertificatePreviewPng({
  templateUrl,
  customFontUrl,
  layout,
  participantName,
  filename,
} = {}) {
  const src = resolveQuestionMediaUrl(templateUrl)
  if (!src) throw new Error('Upload a certificate template first.')

  const name = String(participantName || '').trim() || 'Participant Name'
  const normalized = normalizeCertificateLayout(layout)
  const img = await loadImage(src)
  const width = img.naturalWidth || img.width
  const height = img.naturalHeight || img.height
  if (!width || !height) throw new Error('Certificate template has no dimensions.')

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create canvas for certificate preview.')

  ctx.drawImage(img, 0, 0, width, height)

  const usingCustom = Boolean(customFontUrl)
  const family = usingCustom
    ? 'CertificateCustom'
    : normalized.font_family
  const fontStack = certificateFontStack(family, 'CertificateCustom')
  const fontPx = resolveCertificateNameFontPx({
    fontSize: normalized.font_size,
    templateWidth: width,
    templateHeight: height,
    text: name,
    boxWidthPercent: normalized.box_width_percent,
    boxHeightPercent: normalized.box_height_percent,
  })
  const weight =
    normalized.font_weight === 'bold' ? '700' : String(normalized.font_weight || '700')

  ctx.fillStyle = normalized.color
  ctx.font = `${weight} ${fontPx}px ${fontStack}`
  ctx.textBaseline = 'middle'
  ctx.textAlign =
    normalized.text_align === 'left'
      ? 'left'
      : normalized.text_align === 'right'
        ? 'right'
        : 'center'

  const x = (normalized.x_percent / 100) * width
  const y = (normalized.y_percent / 100) * height
  ctx.fillText(name, x, y)

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (!result) reject(new Error('Could not export certificate PNG.'))
        else resolve(result)
      },
      'image/png',
    )
  })

  const safe = name
    .replace(/[^\w\-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
  const outName = filename || `certificate-preview-${safe || 'name'}.png`
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = outName
  anchor.click()
  URL.revokeObjectURL(url)
}
