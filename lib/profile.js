// @ts-check
import { findLanguage } from "./languages.js";

/**
 * @typedef {object} Profile
 * @property {string} elder    What the family calls them, e.g. "Nani"
 * @property {string} caller   The family member who asked for the check-in
 * @property {import("./languages.js").Language} language  What the elder speaks
 * @property {import("./languages.js").Language} familyLanguage  What the family reads
 * @property {string} question Something to ask
 * @property {string} message  Something to tell them
 * @property {string} phone    E.164, or empty
 *
 * @typedef {{ role: "agent" | "elder", text: string, translated?: string }} Turn
 */

/** An error whose message is safe to show to the person using the app. */
export class UserError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** One line, no control characters, no braces that could look like a template. */
/** @param {unknown} value @param {number} max */
const line = (value, max) =>
  String(value ?? "").replace(/[\p{Cc}{}<>[\]]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** @param {any} raw @returns {Profile} */
export function parseProfile(raw) {
  const elder = line(raw?.elder, 40);
  const caller = line(raw?.caller, 40);
  const language = findLanguage(raw?.language);
  const familyLanguage = findLanguage(raw?.familyLanguage ?? "en-IN");
  if (!elder) throw new UserError("Add the name you call them, like Nani or Dadu.");
  if (!caller) throw new UserError("Add your own name, so they know who is asking.");
  if (!language || !familyLanguage) throw new UserError("Choose a language from the list.");

  return {
    elder, caller, language, familyLanguage,
    question: line(raw?.question, 200),
    message: line(raw?.message, 200),
    phone: normalisePhone(raw?.phone),
  };
}

/** Accepts "98765 43210", "+91 98765 43210" and "098765 43210". */
/** @param {unknown} raw */
export function normalisePhone(raw) {
  const text = String(raw ?? "").replace(/[\s().-]/g, "");
  if (!text) return "";
  if (/^\+[1-9]\d{7,14}$/.test(text)) return text;
  const local = text.replace(/^(?:91(?=\d{10}$)|0)/, "");
  if (/^[6-9]\d{9}$/.test(local)) return `+91${local}`;
  throw new UserError("That phone number doesn't look right. Use a 10-digit number, or add the country code.");
}

const MAX_TURNS = 40;

/** @param {unknown} raw @returns {Turn[]} */
export function parseTranscript(raw) {
  if (!Array.isArray(raw)) throw new UserError("The conversation is missing.");
  return raw.slice(-MAX_TURNS).flatMap((t) => {
    const text = String(t?.text ?? "").trim().slice(0, 1000);
    if (!text || (t.role !== "agent" && t.role !== "elder")) return [];
    const translated = String(t.translated ?? "").trim().slice(0, 1500);
    return [{ role: t.role, text, ...(translated && { translated }) }];
  });
}
