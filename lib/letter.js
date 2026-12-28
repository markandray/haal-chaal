// @ts-check
// Turns a finished conversation into the letter the family sees.
import { randomUUID } from "node:crypto";
import { LETTER_SCHEMA, NAME, letterPrompt, urgencyQuestions } from "./prompts.js";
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
 * A second tip tacked on, like "and ask when you are visiting", is often
 * backwards too, so only the first is kept.
 * @param {string} reason @param {string} elder
 */
export function fixReason(reason, elder) {
  if (!reason.startsWith("Check")) reason = reason.replace(/,? and (?:then )?(?:ask|tell|check)\b(?! you\b).*$/s, ".");
  const told = `Tell ${elder} `;
  if (reason.startsWith(told) && /^(?:not )?to\b/.test(reason.slice(told.length))) return `${told}you got the message.`;
  return reason.replace(/^(?:Ask .{1,40}?|Check) (if|whether|when|what|where|how) (you(?:'re|'ll|'ve)?)\b(?! (?:should|can|could|may)\b)/, `${told}$1 $2`);
}

/**
 * Drops blank notes, and padding like "She did not mention anything else".
 * @param {unknown[]} notes @param {string} elder
 */
export const usefulNotes = (notes, elder) =>
  notes.map((n) => String(n).trim()).filter((n) => {
    const said = n.startsWith(`${elder} `) ? n.slice(elder.length + 1) : n.replace(/^(?:He|She|They) /, "");
    return n && !/^(?:did not|didn't) (?:mention|say|report|share)\b/.test(said);
  }).slice(0, 3);

/**
 * Translates the notes with the elder's name hidden, then puts it back as the
 * family typed it. A note that lost the name stays in English: that is better
 * than naming the wrong person.
 * @param {string[]} notes @param {string} elder @param {(notes: string[]) => Promise<string[]>} translate
 */
export async function translateNotes(notes, elder, translate) {
  const name = new RegExp(`(?<![\\p{L}\\p{M}])${elder.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{M}])`, "gu");
  const hidden = notes.map((n) => n.replace(name, () => NAME));
  const done = await translate(hidden);
  return notes.map((note, i) => (done[i] && hidden[i].includes(NAME) === done[i].includes(NAME) ? done[i].replaceAll(NAME, () => elder) : note));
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
  /** @param {string[]} texts @param {Language} from @param {Language} to @param {"notes"} [kind] */
  const translate = (texts, from, to, kind) => ai.translate(texts, from, to, profile, kind).catch(() => texts.map(() => ""));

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
  const notes = [fixReason(String(draft.reason), profile.elder), ...usefulNotes(draft.summary, profile.elder)];
  const [[quoteTranslated], forFamily] = await Promise.all([
    translate([quote], spoken, profile.familyLanguage),
    translateNotes(notes, profile.elder, (hidden) => translate(hidden, ENGLISH, profile.familyLanguage, "notes")),
  ]);
  const [reason, ...summary] = forFamily;

  return {
    id: randomUUID(),
    at: new Date().toISOString(),
    source,
    elder: profile.elder,
    caller: profile.caller,
    language: spoken.code,
    quote,
    quoteTranslated: quoteTranslated === quote ? "" : quoteTranslated,
    // Which of their replies the quote is from (0 is the first), so the page can play that recording.
    quotedReply: theirs.findIndex((t) => plain(t.text).includes(plain(quote))),
    summary,
    reason,
    urgency: odds ? urgencyFrom(odds) : null,
    transcript,
  };
}
/** @typedef {Awaited<ReturnType<typeof makeLetter>>} Letter */
