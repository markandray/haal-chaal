// @ts-check
// The languages both Bulbul (speech) and Voice Agents (phone calls) support.
// `code` is used by the speech and text APIs, `name` by Voice Agents.

export const LANGUAGES = /** @type {const} */ ([
  { code: "hi-IN", name: "Hindi", native: "हिन्दी", script: "Devanagari", voice: "roopa_hi_companion" },
  { code: "bn-IN", name: "Bengali", native: "বাংলা", script: "Bengali", voice: "roopa_bn_conversational" },
  { code: "gu-IN", name: "Gujarati", native: "ગુજરાતી", script: "Gujarati", voice: "pooja_gu_conversational" },
  { code: "kn-IN", name: "Kannada", native: "ಕನ್ನಡ", script: "Kannada", voice: "chaitra_kn_conversation" },
  { code: "ml-IN", name: "Malayalam", native: "മലയാളം", script: "Malayalam", voice: "nimisha_ml_companion" },
  { code: "mr-IN", name: "Marathi", native: "मराठी", script: "Devanagari", voice: "ishita_mr_conversational" },
  { code: "od-IN", name: "Odia", native: "ଓଡ଼ିଆ", script: "Odia", voice: "rashmita_or_companion" },
  { code: "pa-IN", name: "Punjabi", native: "ਪੰਜਾਬੀ", script: "Gurmukhi", voice: "anand_pa_conversation" },
  { code: "ta-IN", name: "Tamil", native: "தமிழ்", script: "Tamil", voice: "nila_ta_customer" },
  { code: "te-IN", name: "Telugu", native: "తెలుగు", script: "Telugu", voice: "sravani_te_companion" },
  { code: "en-IN", name: "English", native: "English", script: "Latin", voice: "aparna_en_companion" },
]);

/** @typedef {(typeof LANGUAGES)[number]} Language */

/** @param {unknown} code @returns {Language | undefined} */
export const findLanguage = (code) => LANGUAGES.find((l) => l.code === code);
