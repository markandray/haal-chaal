// @ts-check
// Turns a finished conversation into the letter the family sees.
import { randomUUID } from "node:crypto";
import { LETTER_SCHEMA, letterPrompt, urgencyQuestions } from "./prompts.js";
import { UserError } from "./profile.js";
import * as sarvam from "./sarvam.js";

/**
 * @typedef {import("./profile.js").Profile} Profile
 * @typedef {import("./profile.js").Turn} Turn
 * @typedef {"now" | "today" | "week"} Urgency
 */

/** @param {string} s */
const plain = (s) => s.toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, " ").trim();

/**
 * Never put words in someone's mouth. If the model's quote isn't really in the
 * transcript, use the longest thing they said instead.
 * @param {unknown} quote @param {Turn[]} transcript
 */
export function groundedQuote(quote, transcript) {
  const lines = transcript.filter((t) => t.role === "elder").map((t) => t.text);
  const wanted = plain(String(quote ?? ""));
  if (wanted && lines.some((l) => plain(l).includes(wanted))) return String(quote).trim();
  return lines.reduce((a, b) => (b.length > a.length ? b : a), "");
}

/** @param {Record<string, number>} p @returns {Urgency} */
export function urgencyFrom({ needs_help, call_today }) {
  // A missed cry for help costs far more than a false alarm, so this bar is low.
  if (needs_help >= 0.35) return "now";
  return call_today >= 0.5 ? "today" : "week";
}

/**
 * @param {Profile} profile
 * @param {Turn[]} transcript
 * @param {{ source: "browser" | "phone", spoken?: import("./languages.js").Language, ai?: Pick<typeof sarvam, "writeJson" | "translate" | "decide"> }} options
 */
export async function makeLetter(profile, transcript, { source, spoken = profile.language, ai = sarvam }) {
  if (!transcript.some((t) => t.role === "elder")) {
    throw new UserError(`There's no letter yet, because ${profile.elder} didn't say anything.`, 422);
  }
  const text = transcript.map((t) => `${t.role === "elder" ? profile.elder : "AI"}: ${t.text}`).join("\n");

  const [draft, odds] = await Promise.all([
    ai.writeJson(letterPrompt(profile), text, LETTER_SCHEMA),
    // The letter is still useful without this, so a failure here isn't fatal.
    ai.decide(text, urgencyQuestions(profile)).catch(() => null),
  ]);
  const quote = groundedQuote(draft.quote, transcript);
  const quoteTranslated = await ai.translate(quote, spoken, profile.familyLanguage).catch(() => "");

  return {
    id: randomUUID(),
    at: new Date().toISOString(),
    source,
    elder: profile.elder,
    caller: profile.caller,
    language: spoken.code,
    quote,
    quoteTranslated: quoteTranslated === quote ? "" : quoteTranslated,
    summary: /** @type {string[]} */ (draft.summary).map(String).slice(0, 3),
    reason: String(draft.reason),
    urgency: odds ? urgencyFrom(odds) : null,
    transcript,
  };
}
/** @typedef {Awaited<ReturnType<typeof makeLetter>>} Letter */
