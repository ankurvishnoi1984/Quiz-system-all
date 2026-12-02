const { LOCALES, normalizeLocale, isValidTimeZone } = require("../utils/userLocale");

function validateCreateClientPayload(payload) {
  const errors = [];

  if (!payload?.name || typeof payload.name !== "string") {
    errors.push("name is required");
  }

  if (!payload?.slug || typeof payload.slug !== "string") {
    errors.push("slug is required");
  }

  if (!payload?.contact_email || typeof payload.contact_email !== "string") {
    errors.push("contact_email is required");
  }

  if (payload?.default_locale != null && payload.default_locale !== "") {
    const raw = String(payload.default_locale).trim();
    const lower = raw.toLowerCase().replace("_", "-");
    const aliases = new Set(["en", "en-us", "en-gb", "en-uk", ...LOCALES.map((l) => l.toLowerCase())]);
    if (!aliases.has(lower) || !LOCALES.includes(normalizeLocale(raw))) {
      errors.push(`default_locale must be one of: ${LOCALES.join(", ")}`);
    }
  }

  if (payload?.default_timezone != null && payload.default_timezone !== "") {
    if (!isValidTimeZone(payload.default_timezone)) {
      errors.push("default_timezone must be a valid IANA time zone");
    }
  }

  return errors;
}

module.exports = {
  validateCreateClientPayload
};
