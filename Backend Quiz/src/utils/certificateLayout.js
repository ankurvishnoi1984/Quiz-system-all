const DEFAULT_LAYOUT = {
  x_percent: 50,
  y_percent: 55,
  font_family: "Georgia",
  font_size: 48,
  font_weight: "700",
  color: "#1e293b",
  text_align: "center",
  box_width_percent: 85,
  box_height_percent: 12
};

/** Host size is defined for this template width (px). */
const CERTIFICATE_FONT_REFERENCE_WIDTH = 1200;
/** Rough average glyph width as a fraction of font size. */
const CERTIFICATE_GLYPH_WIDTH_RATIO = 0.55;
/** Floor relative to scaled base size. */
const CERTIFICATE_FONT_MIN_RATIO = 0.4;
const CERTIFICATE_FONT_ABSOLUTE_MIN_PX = 8;
const CERTIFICATE_BOX_WIDTH_MIN = 10;
const CERTIFICATE_BOX_WIDTH_MAX = 100;
const CERTIFICATE_BOX_HEIGHT_MIN = 4;
const CERTIFICATE_BOX_HEIGHT_MAX = 40;

const ALLOWED_WEIGHTS = new Set(["400", "500", "600", "700", "800", "bold", "normal"]);

function clampPercent(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, n));
}

function clampBoxWidthPercent(value, fallback = DEFAULT_LAYOUT.box_width_percent) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(
    CERTIFICATE_BOX_WIDTH_MAX,
    Math.max(CERTIFICATE_BOX_WIDTH_MIN, Math.round(n))
  );
}

function clampBoxHeightPercent(value, fallback = DEFAULT_LAYOUT.box_height_percent) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(
    CERTIFICATE_BOX_HEIGHT_MAX,
    Math.max(CERTIFICATE_BOX_HEIGHT_MIN, Math.round(n))
  );
}

/**
 * Scale host font_size with template width, then shrink so the name fits the box.
 * Keep in sync with Frontend Admin/src/utils/certificateFonts.js.
 */
function resolveCertificateNameFontPx({
  fontSize,
  templateWidth,
  templateHeight,
  text,
  boxWidthPercent,
  boxHeightPercent,
  maxWidthPercent
} = {}) {
  const size = Number(fontSize);
  const width = Number(templateWidth);
  const height = Number(templateHeight);
  const safeSize =
    Number.isFinite(size) && size >= 1 ? size : DEFAULT_LAYOUT.font_size;
  const safeWidth =
    Number.isFinite(width) && width > 0 ? width : CERTIFICATE_FONT_REFERENCE_WIDTH;
  const safeHeight =
    Number.isFinite(height) && height > 0 ? height : Math.round(safeWidth * 0.75);
  const basePx = safeSize * (safeWidth / CERTIFICATE_FONT_REFERENCE_WIDTH);
  const name = String(text || "").trim();
  if (!name) {
    return Math.max(CERTIFICATE_FONT_ABSOLUTE_MIN_PX, basePx);
  }

  const widthPercent = clampBoxWidthPercent(
    boxWidthPercent != null ? boxWidthPercent : maxWidthPercent
  );
  const heightPercent = clampBoxHeightPercent(boxHeightPercent);
  const maxTextWidth = safeWidth * (widthPercent / 100);
  const maxTextHeight = safeHeight * (heightPercent / 100);

  const estimatedWidth = name.length * basePx * CERTIFICATE_GLYPH_WIDTH_RATIO;
  let px = basePx;
  if (estimatedWidth > maxTextWidth && estimatedWidth > 0) {
    px = basePx * (maxTextWidth / estimatedWidth);
  }
  if (px > maxTextHeight) {
    px = maxTextHeight;
  }
  const floor = Math.max(
    CERTIFICATE_FONT_ABSOLUTE_MIN_PX,
    basePx * CERTIFICATE_FONT_MIN_RATIO
  );
  return Math.max(floor, Math.min(px, maxTextHeight));
}

function normalizeCertificateNameLayout(raw) {
  if (raw == null || typeof raw !== "object") {
    return { ...DEFAULT_LAYOUT };
  }
  const fontSize = Number(raw.font_size);
  const weight = String(raw.font_weight || DEFAULT_LAYOUT.font_weight).trim();
  const align = String(raw.text_align || DEFAULT_LAYOUT.text_align).trim().toLowerCase();
  const color = String(raw.color || DEFAULT_LAYOUT.color).trim();
  const family = String(raw.font_family || DEFAULT_LAYOUT.font_family).trim();
  const legacyMaxWidth = raw.max_width_percent;

  return {
    x_percent: clampPercent(raw.x_percent, DEFAULT_LAYOUT.x_percent),
    y_percent: clampPercent(raw.y_percent, DEFAULT_LAYOUT.y_percent),
    font_family: family || DEFAULT_LAYOUT.font_family,
    font_size:
      Number.isFinite(fontSize) && fontSize >= 1 && fontSize <= 100
        ? Math.round(fontSize)
        : DEFAULT_LAYOUT.font_size,
    font_weight: ALLOWED_WEIGHTS.has(weight) ? weight : DEFAULT_LAYOUT.font_weight,
    color: /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(color)
      ? color
      : DEFAULT_LAYOUT.color,
    text_align: ["left", "center", "right"].includes(align)
      ? align
      : DEFAULT_LAYOUT.text_align,
    box_width_percent: clampBoxWidthPercent(
      raw.box_width_percent != null ? raw.box_width_percent : legacyMaxWidth,
      DEFAULT_LAYOUT.box_width_percent
    ),
    box_height_percent: clampBoxHeightPercent(
      raw.box_height_percent,
      DEFAULT_LAYOUT.box_height_percent
    )
  };
}

function trimUrlOrNull(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

function resolveCertificateFields(input, { forUpdate = false, existing = null } = {}) {
  const enabled =
    input.certificate_enabled !== undefined
      ? Boolean(input.certificate_enabled)
      : forUpdate
        ? Boolean(existing?.certificate_enabled)
        : Boolean(input.certificate_enabled);

  if (!enabled) {
    return {
      certificate_enabled: false,
      certificate_template_url: null,
      certificate_custom_font_url: null,
      certificate_name_layout: null,
      certificate_download_enabled: forUpdate
        ? input.certificate_download_enabled !== undefined
          ? Boolean(input.certificate_download_enabled)
          : Boolean(existing?.certificate_download_enabled)
        : false
    };
  }

  const templateUrl =
    input.certificate_template_url !== undefined
      ? trimUrlOrNull(input.certificate_template_url)
      : forUpdate
        ? existing?.certificate_template_url || null
        : trimUrlOrNull(input.certificate_template_url);

  const fontUrl =
    input.certificate_custom_font_url !== undefined
      ? trimUrlOrNull(input.certificate_custom_font_url)
      : forUpdate
        ? existing?.certificate_custom_font_url || null
        : trimUrlOrNull(input.certificate_custom_font_url);

  const layoutSource =
    input.certificate_name_layout !== undefined
      ? input.certificate_name_layout
      : forUpdate
        ? existing?.certificate_name_layout
        : input.certificate_name_layout;

  return {
    certificate_enabled: true,
    certificate_template_url: templateUrl,
    certificate_custom_font_url: fontUrl,
    certificate_name_layout: normalizeCertificateNameLayout(layoutSource),
    certificate_download_enabled:
      input.certificate_download_enabled !== undefined
        ? Boolean(input.certificate_download_enabled)
        : forUpdate
          ? Boolean(existing?.certificate_download_enabled)
          : false
  };
}

module.exports = {
  DEFAULT_LAYOUT,
  CERTIFICATE_FONT_REFERENCE_WIDTH,
  normalizeCertificateNameLayout,
  resolveCertificateNameFontPx,
  resolveCertificateFields,
  trimUrlOrNull
};
