import assert from "node:assert/strict";
import { test } from "node:test";
import { fixReason, groundedQuote, makeLetter, translateNotes, urgencyFrom, usefulNotes } from "../lib/letter.js";
import { LANGUAGES } from "../lib/languages.js";
import { createLimiter } from "../lib/limits.js";
import { assertAllowed, secretMatches } from "../lib/phone.js";
import { normalisePhone, parseProfile, parseTranscript } from "../lib/profile.js";
import { conversationPrompt, greeting } from "../lib/prompts.js";
import { readNumbered } from "../lib/sarvam.js";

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
  for (const language of LANGUAGES) {
    const text = greeting({ elder: "Nani", caller: "Asha", language });
    for (const word of [/AI/, /Nani/, /Asha/]) assert.match(text, word, language.name);
  }
});

test("the prompt skips the question and message when they are empty", () => {
  const base = { ...raw, language: "Hindi", script: "Devanagari", gender: "woman", question: "", message: "" };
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
  assert.equal(urgencyFrom({ needs_help: 0.1, call_today: 0.2, scam: 0.1 }), "week");
  assert.equal(urgencyFrom({ needs_help: 0.1, call_today: 0.2, scam: 0.9 }), "today");
});

test("a tip never tells the family to ask about themselves", () => {
  assert.equal(fixReason("Ask Nani when you are coming to visit.", "Nani"), "Tell Nani when you are coming to visit.");
  assert.equal(fixReason("Ask Paati if you ate.", "Paati"), "Tell Paati if you ate.");
  assert.equal(fixReason("Check if you have eaten.", "Paati"), "Tell Paati if you have eaten.");
  for (const fine of ["Ask Nani what you should bring.", "Ask Nani how the halwa turned out."]) assert.equal(fixReason(fine, "Nani"), fine);
  // Nani's advice is for the reader, so it must never be handed back to Nani.
  assert.equal(fixReason("Tell Nani to eat on time.", "Nani"), "Tell Nani you got the message.");
  assert.equal(fixReason("Tell Nani not to drink too much tea.", "Nani"), "Tell Nani you got the message.");
  for (const fine of ["Tell Nani you will eat on time.", "Tell Nani today is a holiday."]) assert.equal(fixReason(fine, "Nani"), fine);
  // One tip only: the second half is often the wrong way round.
  assert.equal(fixReason("Tell Nani you will eat on time and ask when you are visiting.", "Nani"), "Tell Nani you will eat on time.");
  assert.equal(fixReason("Ask Nani when you are coming, and tell her about the job.", "Nani"), "Tell Nani when you are coming.");
  for (const fine of ["Check if Nani is hurt and ask a neighbour to go over.", "Ask Nani to sit down and tell you the story."]) assert.equal(fixReason(fine, "Nani"), fine);
});

test("only the letter's notes are translated as a letter", async () => {
  const kinds = [];
  const translate = async (texts, _from, _to, _people, kind) => { kinds.push([texts.length, kind]); return texts; };
  await makeLetter(parseProfile({ ...raw, language: "mr-IN", familyLanguage: "hi-IN" }), transcript, { source: "browser", ai: { ...ai, translate } });
  assert.deepEqual(kinds, [[2, undefined], [1, undefined], [2, "notes"]]);
});

test("a translated letter never renames the grandparent", async () => {
  const notes = ["Tell Ma you will eat.", "Make time for Ma's call.", "The roses bloomed."];
  const same = async (/** @type {string[]} */ hidden) => { assert.deepEqual(hidden, ["Tell [NAME] you will eat.", "Make time for [NAME]'s call.", "The roses bloomed."]); return hidden; };
  assert.deepEqual(await translateNotes(notes, "Ma", same), notes);
  assert.deepEqual(await translateNotes(notes, "Ma", async () => ["[NAME] से कहो", "अंजलि से बात", ""]), ["Ma से कहो", notes[1], notes[2]]);
});

test("a letter has no blank or padded notes", () => {
  const notes = ["Dadu has had a fever since yesterday.", " ", "He did not mention any other issues.", "Dadu didn't say anything else.", "The doctor did not say when he can go out."];
  assert.deepEqual(usefulNotes(notes, "Dadu"), [notes[0], notes[4]]);
});

test("the letter writer never sees the AI's closing goodbye", async () => {
  let seen = "";
  const writeJson = async (_system, user) => { seen = user; return ai.writeJson(); };
  await makeLetter(parseProfile(raw), [...transcript, { role: "agent", text: "GOODBYE" }], { source: "browser", ai: { ...ai, writeJson } });
  assert.match(seen, /नमस्ते नानी/);
  assert.doesNotMatch(seen, /GOODBYE/);
});

test("numbered translations are matched to their lines", () => {
  assert.deepEqual(readNumbered("1. Hello\n 2) Come at 5. Bring rice.\n", 2), ["Hello", "Come at 5. Bring rice."]);
  assert.deepEqual(readNumbered("2: Only this one", 3), ["", "Only this one", ""]);
  assert.deepEqual(readNumbered(" When will Asha come? ", 1), ["When will Asha come?"]);
  assert.deepEqual(readNumbered("no numbers", 2), ["", ""]);
  assert.deepEqual(readNumbered("Tell Asha to eat on time.\n\nYes, Nani.\n", 2), ["Tell Asha to eat on time.", "Yes, Nani."]);
  assert.deepEqual(readNumbered("Tell Asha to eat on time.\n2. Yes, Nani.", 2), ["Tell Asha to eat on time.", "Yes, Nani."]);
  assert.deepEqual(readNumbered("2. Second\n1. First", 2), ["First", "Second"]);
  for (const own of ["২. Second\n১. First", "२. Second\n१. First", "௨. Second\n௧. First", "೨. Second\n೧. First"]) assert.deepEqual(readNumbered(own, 2), ["First", "Second"]);
  assert.deepEqual(readNumbered("One line\nAnother\nOne too many", 2), ["", ""]);
});

const ai = {
  writeJson: async () => ({ summary: ["She made halwa."], quote: "बस ख़ुद आ जाना।", reason: "Ask about the halwa." }),
  translate: async (texts) => texts.map(() => "Just come yourself."),
  decide: async () => ({ needs_help: 0.01, call_today: 0.9 }),
};

test("a letter is written from the conversation", async () => {
  const letter = await makeLetter(parseProfile(raw), transcript, { source: "browser", ai });
  assert.equal(letter.quoteTranslated, "Just come yourself.");
  assert.equal(letter.urgency, "today");
});

test("a letter knows which reply its quote came from", async () => {
  const say = (/** @type {string} */ text) => ({ role: "elder", text });
  const talk = [transcript[0], say("हाँ बेटा, ठीक हूँ।"), { role: "agent", text: "और?" }, say("कुछ मत लाना, बस ख़ुद आ जाना!"), say("नमस्ते।")];
  const { quotedReply } = await makeLetter(parseProfile(raw), talk, { source: "browser", ai });
  assert.equal(quotedReply, 1);
  const invented = { ...ai, writeJson: async () => ({ ...(await ai.writeJson()), quote: "मैंने यह कभी नहीं कहा" }) };
  const letter = await makeLetter(parseProfile(raw), talk, { source: "browser", ai: invented });
  assert.equal(letter.quote, talk[3].text); // The longest real reply, and its own recording.
  assert.equal(letter.quotedReply, 1);
});

test("blank notes never reach the letter", async () => {
  const writeJson = async () => ({ ...(await ai.writeJson()), summary: ["She made halwa.", " ", ""] });
  const letter = await makeLetter(parseProfile(raw), transcript, { source: "browser", ai: { ...ai, writeJson, translate: async (texts) => texts } });
  assert.deepEqual(letter.summary, ["She made halwa."]);
});

test("notes are translated for a family that doesn't read English", async () => {
  const seen = [];
  const translate = async (texts, from, to) => { seen.push(`${from.code}>${to.code}`); return texts.map((t) => `[${to.code}] ${t}`); };
  const profile = parseProfile({ ...raw, language: "mr-IN", familyLanguage: "hi-IN" });
  const letter = await makeLetter(profile, transcript, { source: "browser", ai: { ...ai, translate } });
  assert.equal(letter.reason, "[hi-IN] Ask about the halwa.");
  assert.deepEqual(letter.summary, ["[hi-IN] She made halwa."]);
  assert.equal(letter.quote, "बस ख़ुद आ जाना।"); // Never translated in place.
  assert.deepEqual(seen.sort(), ["en-IN>hi-IN", "mr-IN>en-IN", "mr-IN>hi-IN"]);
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
