// @ts-check
// Turns a finished conversation into the letter the family sees.
import { randomUUID } from "node:crypto";
import { LETTER_SCHEMA, letterPrompt, urgencyQuestions } from "./prompts.js";
import { findLanguage } from "./languages.js";
import { UserError } from "./profile.js";
import * as sarvam from "./sarvam.js";

/**
 * @typedef {import("./profile.js").Profile} Profile
 * @typedef {import("./profile.js").Turn} Turn
 * @typedef {import("./languages.js").Language} Language
 * @typedef {"now" | "today" | "week"} Urgency
 */
const ENGLISH = /** @type {Language} */ (findLanguage("en-IN"));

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

/**
 * Two reasons come out backwards. "Ask Nani when you are coming": only the
 * reader knows that. "Tell Nani to eat on time": Nani said that about the reader.
 * @param {string} reason @param {string} elder
 */
export function fixReason(reason, elder) {
  const told = `Tell ${elder} `;
  if (reason.startsWith(told) && /^(?:not )?to\b/.test(reason.slice(told.length))) return `${told}you got the message.`;
  return reason.replace(/^Ask (.{1,40}?) (if|whether|when|what|where|how) (you(?:'re|'ll|'ve)?)\b(?! (?:should|can|could|may)\b)/, "Tell $1 $2 $3");
}

/** @param {Record<string, number>} p @returns {Urgency} */
export function urgencyFrom({ needs_help, call_today, scam }) {
  // A missed cry for help costs far more than a false alarm, so this bar is low.
  if (needs_help >= 0.35) return "now";
  return call_today >= 0.5 || scam >= 0.5 ? "today" : "week";
}

/**
 * @param {Profile} profile
 * @param {Turn[]} transcript
 * @param {{ source: "browser" | "phone", spoken?: Language, ai?: Pick<typeof sarvam, "writeJson" | "translate" | "decide"> }} options
 */
export async function makeLetter(profile, transcript, { source, spoken = profile.language, ai = sarvam }) {
  if (!transcript.some((t) => t.role === "elder")) {
    throw new UserError(`There's no letter yet, because ${profile.elder} didn't say anything.`, 422);
  }
  /** @param {string[]} texts @param {Language} from @param {Language} to */
  const translate = (texts, from, to) => ai.translate(texts, from, to, profile).catch(() => texts.map(() => ""));

  // The model reads the elder's words with English beside them. Browser
  // check-ins for an English-reading family already have it.
  const theirs = transcript.filter((t) => t.role === "elder");
  const known = profile.familyLanguage === ENGLISH && theirs.every((t) => t.translated);
  const english = spoken === ENGLISH ? [] : known ? theirs.map((t) => t.translated) : await translate(theirs.map((t) => t.text), spoken, ENGLISH);
  // The AI's closing goodbye is left out, or its good wishes get credited to them.
  const lastWord = transcript.findLastIndex((t) => t.role === "elder");
  const lines = transcript.slice(0, lastWord + 1).map((t) => {
    if (t.role === "agent") return `AI: ${t.text}`;
    const meaning = english[theirs.indexOf(t)];
    return `${profile.elder}: ${t.text}${meaning ? `\n  (English: ${meaning})` : ""}`;
  });
  const text = lines.join("\n");

  const [draft, odds] = await Promise.all([
    ai.writeJson(letterPrompt(profile), text, LETTER_SCHEMA),
    // The letter is still useful without this, so a failure here isn't fatal.
    ai.decide(text, urgencyQuestions(profile)).catch(() => null),
  ]);
  const quote = groundedQuote(draft.quote, transcript);
  const notes = [fixReason(String(draft.reason), profile.elder), ...draft.summary.map(String).filter((/** @type {string} */ s) => s.trim()).slice(0, 3)];
  const [[quoteTranslated], forFamily] = await Promise.all([
    translate([quote], spoken, profile.familyLanguage),
    translate(notes, ENGLISH, profile.familyLanguage),
  ]);
  const [reason, ...summary] = notes.map((note, i) => forFamily[i] || note);

  return {
    id: randomUUID(),
    at: new Date().toISOString(),
    source,
    elder: profile.elder,
    caller: profile.caller,
    language: spoken.code,
    quote,
    quoteTranslated: quoteTranslated === quote ? "" : quoteTranslated,
    summary,
    reason,
    urgency: odds ? urgencyFrom(odds) : null,
    transcript,
  };
}
/** @typedef {Awaited<ReturnType<typeof makeLetter>>} Letter */
