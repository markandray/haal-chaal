// @ts-check
// The languages both Bulbul (speech) and Voice Agents (phone calls) support.
// `code` is used by the speech and text APIs, `name` by Voice Agents.
// `gender` is how the voice sounds, so the AI's own verbs match it.

export const LANGUAGES = /** @type {const} */ ([
  { code: "hi-IN", name: "Hindi", native: "हिन्दी", script: "Devanagari", voice: "roopa_hi_companion", gender: "woman" },
  { code: "bn-IN", name: "Bengali", native: "বাংলা", script: "Bengali", voice: "roopa_bn_conversational", gender: "woman" },
  { code: "gu-IN", name: "Gujarati", native: "ગુજરાતી", script: "Gujarati", voice: "pooja_gu_conversational", gender: "woman" },
  { code: "kn-IN", name: "Kannada", native: "ಕನ್ನಡ", script: "Kannada", voice: "chaitra_kn_conversation", gender: "woman" },
  { code: "ml-IN", name: "Malayalam", native: "മലയാളം", script: "Malayalam", voice: "nimisha_ml_companion", gender: "woman" },
  { code: "mr-IN", name: "Marathi", native: "मराठी", script: "Devanagari", voice: "ishita_mr_conversational", gender: "woman" },
  { code: "od-IN", name: "Odia", native: "ଓଡ଼ିଆ", script: "Odia", voice: "rashmita_or_companion", gender: "woman" },
  { code: "pa-IN", name: "Punjabi", native: "ਪੰਜਾਬੀ", script: "Gurmukhi", voice: "anand_pa_conversation", gender: "man" },
  { code: "ta-IN", name: "Tamil", native: "தமிழ்", script: "Tamil", voice: "nila_ta_customer", gender: "woman" },
  { code: "te-IN", name: "Telugu", native: "తెలుగు", script: "Telugu", voice: "sravani_te_companion", gender: "woman" },
  { code: "en-IN", name: "English", native: "English", script: "Latin", voice: "aparna_en_companion", gender: "woman" },
]);

/** @typedef {(typeof LANGUAGES)[number]} Language */

/** @param {unknown} code @returns {Language | undefined} */
export const findLanguage = (code) => LANGUAGES.find((l) => l.code === code);
