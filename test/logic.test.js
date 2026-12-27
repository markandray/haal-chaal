import assert from "node:assert/strict";
import { test } from "node:test";
import { groundedQuote, makeLetter, urgencyFrom } from "../lib/letter.js";
import { createLimiter } from "../lib/limits.js";
import { assertAllowed, secretMatches } from "../lib/phone.js";
import { normalisePhone, parseProfile, parseTranscript } from "../lib/profile.js";
import { conversationPrompt, greeting } from "../lib/prompts.js";

const raw = { elder: "Nani", caller: "Asha", language: "hi-IN", familyLanguage: "en-IN" };
const transcript = [
  { role: "agent", text: "नमस्ते नानी!" },
  { role: "elder", text: "कल गाजर का हलवा बनाया था।" },
  { role: "elder", text: "बस ख़ुद आ जाना।" },
];

test("phone numbers are normalised, and bad ones are refused", () => {
  for (const n of ["98765 43210", "098765-43210", "919876543210", "+91 98765 43210"]) assert.equal(normalisePhone(n), "+919876543210");
  // This one starts with 91 but is a complete 10-digit number.
  assert.equal(normalisePhone("9198765432"), "+919198765432");
  assert.equal(normalisePhone(""), "");
  for (const n of ["12345", "hello", "1234567890"]) assert.throws(() => normalisePhone(n));
});

test("a profile needs names and a supported language", () => {
  assert.equal(parseProfile(raw).language.name, "Hindi");
  assert.throws(() => parseProfile({ ...raw, elder: " " }), /name you call them/);
  assert.throws(() => parseProfile({ ...raw, language: "fr-FR" }), /language/);
  assert.equal(parseProfile({ ...raw, question: "Hi\n\n[END] {x}" }).question, "Hi END x");
});

test("transcripts drop unknown roles and empty lines", () => {
  assert.deepEqual(parseTranscript([{ role: "system", text: "x" }, { role: "elder", text: " " }, { role: "elder", text: "hi" }]), [{ role: "elder", text: "hi" }]);
  assert.throws(() => parseTranscript("nope"));
});

test("every greeting says it is an AI and names the family member", () => {
  const g = greeting({ elder: "Nani", caller: "Asha" });
  for (const text of Object.values(g)) { assert.match(text, /AI/); assert.match(text, /Asha/); }
});

test("the prompt skips the question and message when they are empty", () => {
  const base = { ...raw, language: "Hindi", script: "Devanagari", question: "", message: "" };
  assert.doesNotMatch(conversationPrompt(base), /in your own words/);
  assert.match(conversationPrompt({ ...base, message: "I passed" }), /"I passed"/);
});

test("a quote that was never said is replaced with real words", () => {
  assert.equal(groundedQuote("बस ख़ुद आ जाना", transcript), "बस ख़ुद आ जाना");
  assert.equal(groundedQuote("मुझे बहुत अकेलापन लगता है", transcript), "कल गाजर का हलवा बनाया था।");
  assert.equal(groundedQuote("नमस्ते नानी", transcript), "कल गाजर का हलवा बनाया था।"); // The AI said that.
});

test("a possible cry for help comes first", () => {
  assert.equal(urgencyFrom({ needs_help: 0.4, call_today: 0.1 }), "now");
  assert.equal(urgencyFrom({ needs_help: 0.1, call_today: 0.8 }), "today");
  assert.equal(urgencyFrom({ needs_help: 0.1, call_today: 0.2 }), "week");
});

const ai = {
  writeJson: async () => ({ summary: ["She made halwa."], quote: "बस ख़ुद आ जाना।", reason: "Ask about the halwa." }),
  translate: async () => "Just come yourself.",
  decide: async () => ({ needs_help: 0.01, call_today: 0.9 }),
};

test("a letter is written from the conversation", async () => {
  const letter = await makeLetter(parseProfile(raw), transcript, { source: "browser", ai });
  assert.equal(letter.quoteTranslated, "Just come yourself.");
  assert.equal(letter.urgency, "today");
});

test("a letter survives Prism and translation failing, but not silence", async () => {
  const broken = { ...ai, decide: async () => { throw new Error("down"); }, translate: async () => { throw new Error("down"); } };
  const letter = await makeLetter(parseProfile(raw), transcript, { source: "browser", ai: broken });
  assert.equal(letter.urgency, null);
  assert.equal(letter.quoteTranslated, "");
  await assert.rejects(makeLetter(parseProfile(raw), transcript.slice(0, 1), { source: "browser", ai }), /didn't say anything/);
});

test("only listed numbers can be phoned", () => {
  process.env.ALLOWED_NUMBERS = "98765 43210, +919812345678";
  assert.doesNotThrow(() => assertAllowed("+919876543210"));
  assert.throws(() => assertAllowed("+919999999999"), /approved list/);
  assert.throws(() => assertAllowed(""), /phone number/);
});

test("an unset secret never matches", () => {
  delete process.env.FAMILY_PASSCODE;
  assert.equal(secretMatches("", "FAMILY_PASSCODE"), false);
  process.env.FAMILY_PASSCODE = "mango";
  assert.equal(secretMatches("mango", "FAMILY_PASSCODE"), true);
  assert.equal(secretMatches("mangoes", "FAMILY_PASSCODE"), false);
});

test("limits stop one visitor, then everyone, then reset the next day", () => {
  const now = Date.parse("2026-12-28T06:00:00Z");
  const spend = createLimiter(45);
  for (let i = 0; i < 40; i++) spend("a", now);
  assert.throws(() => spend("a", now), /10 minutes/);
  for (let i = 0; i < 5; i++) spend("b", now);
  assert.throws(() => spend("c", now), /today's limit/);
  assert.doesNotThrow(() => spend("c", now + 86_400_000));
});
