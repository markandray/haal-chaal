// @ts-check
// Every call to Sarvam's speech, language and decision models goes through here.
import { SarvamAIClient, SarvamAIError } from "sarvamai";
import { UserError } from "./profile.js";
import { translateNotesPrompt, translatePrompt } from "./prompts.js";

/** @typedef {import("./languages.js").Language} Language */

/** @type {SarvamAIClient | undefined} */
let client;
export const hasKey = () => Boolean(process.env.SARVAM_API_KEY);

function api() {
  if (!hasKey()) throw new UserError("Live check-ins need a Sarvam API key on the server. You can still play the sample.", 503);
  client ??= new SarvamAIClient({
    apiSubscriptionKey: /** @type {string} */ (process.env.SARVAM_API_KEY),
    timeoutInSeconds: 45,
  });
  return client;
}

/** Turns Sarvam's errors into something a person can act on. */
/** @template T @param {string} step @param {() => Promise<T>} run @returns {Promise<T>} */
async function call(step, run) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof UserError) throw error;
    const status = error instanceof SarvamAIError ? error.statusCode : undefined;
    const requestId = error instanceof SarvamAIError ? error.requestId : undefined;
    console.error(`[sarvam] ${step} failed`, { status, requestId, message: /** @type {Error} */ (error).message?.replace(/\s+/g, " ").slice(0, 200) });
    if (status === 401 || status === 403) throw new UserError("Sarvam didn't accept the server's API key. Check SARVAM_API_KEY.", 502);
    if (status === 402) throw new UserError("This app has used up its Sarvam credits.", 502);
    if (status === 429) throw new UserError("Sarvam is busy right now. Wait a few seconds and try again.", 503);
    throw new UserError(`Something went wrong while ${step}. Please try again.`, 502);
  }
}

/** Saaras: speech to text. */
/** @param {Buffer} audio @param {string} mime @param {Language} language @param {string[]} names */
export const listen = (audio, mime, language, names) =>
  call("listening", async () => {
    const type = mime.split(";")[0];
    const { transcript } = await api().speechToText.transcribe({
      file: { data: audio, filename: `speech.${type.split("/")[1] || "webm"}`, contentType: type },
      model: "saaras:v4",
      mode: "transcribe",
      language_code: language.code,
      keyterms: names,
    });
    return transcript.trim();
  });

/** Bulbul: text to speech. Slightly slow, because the listener is older. */
/** @param {string} text @param {Language} language @returns {Promise<string>} base64 MP3 */
export const speak = (text, language) =>
  call("speaking", async () => {
    const { audios } = await api().textToSpeech.convert({
      text: text.slice(0, 2500),
      model: "bulbul:v4-flash",
      language_code: language.code,
      // Some newer voices are missing from the SDK's type list but valid in the API.
      speaker: /** @type {any} */ (language.voice),
      pace: 0.9,
      output_audio_codec: "mp3",
    });
    return audios.join("");
  });

/**
 * Reads "1. text" lines back into a list. The model often drops the numbers, so
 * if the count of lines is right, their order is used. Otherwise missing numbers
 * are left empty, because a guess could put words in the wrong person's mouth.
 * The numbers may be in the language's own digits, like ১ and ২.
 * @param {string} reply @param {number} count
 */
export function readNumbered(reply, count) {
  const lines = reply.split("\n").map((l) => l.trim()).filter(Boolean).map((line) => {
    const [, digits, text] = line.match(/^(\p{Nd}+)\s*[.:)]\s*(.+)$/u) ?? [];
    // In Unicode, every Indian script's zero ends in 6, so 6 is taken off.
    const number = digits && Number(digits.replace(/[^\d]/g, (d) => String((d.charCodeAt(0) & 15) - 6)));
    return { number, text: text ?? line };
  });
  if (count === 1 && !lines.some((l) => l.number)) return [reply.trim()];
  if (lines.length === count && lines.every((l, i) => !l.number || l.number === i + 1)) return lines.map((l) => l.text);
  return Array.from({ length: count }, (_, i) => lines.find((l) => l.number === i + 1)?.text ?? "");
}

/**
 * Sarvam 105B translates, because it can be told who is who. All lines go in one
 * request, because the whole app shares 60 a minute. Mayura is the backup for
 * anything missing, but it turns names like Asha into words like "hope".
 * @param {string[]} texts @param {Language} from @param {Language} to
 * @param {Pick<import("./profile.js").Profile, "elder" | "caller">} people
 * @param {"start" | "later" | "notes"} [kind] which part of the call the lines come from, or the letter's notes
 * @returns {Promise<string[]>}
 */
export const translate = (texts, from, to, people, kind) =>
  call("translating", async () => {
    if (from.code === to.code || !texts.length) return texts;
    let translated = texts.map(() => "");
    try {
      const { choices } = await api().chat.completionsV2({
        model: "sarvam-105b-conversations",
        temperature: 0.1,
        max_tokens: 2000,
        messages: [
          { role: "system", content: kind === "notes" ? translateNotesPrompt(people, from.name, to.name) : translatePrompt(people, from.name, to.name, kind) },
          { role: "user", content: texts.map((t, i) => `${i + 1}. ${t.replace(/\s+/g, " ")}`).join("\n") },
        ],
      });
      translated = readNumbered(choices[0]?.message?.content ?? "", texts.length);
    } catch (error) {
      console.error("[sarvam] 105B could not translate, trying Mayura", error instanceof SarvamAIError ? error.statusCode : error);
    }
    const missing = translated.filter((done, i) => !done && texts[i]).length;
    if (missing) console.warn(`[sarvam] Mayura is translating ${missing} of ${texts.length} lines`);
    return Promise.all(translated.map(async (done, i) => {
      if (done || !texts[i]) return done;
      const { translated_text } = await api().text.translate({
        input: texts[i].slice(0, 1000),
        source_language_code: from.code,
        target_language_code: to.code,
        model: "mayura:v1",
        mode: "modern-colloquial",
      });
      return translated_text;
    }));
  });

/** Sarvam 105B, tuned for live conversation. */
/** @param {string} system @param {import("./profile.js").Turn[]} transcript */
export const converse = (system, transcript) =>
  call("thinking of a reply", async () => {
    const { choices } = await api().chat.completionsV2({
      model: "sarvam-105b-conversations",
      temperature: 0.6,
      max_tokens: 400,
      messages: [
        { role: "system", content: system },
        { role: "user", content: "(The call connects.)" },
        ...transcript.map((t) => /** @type {const} */ ({ role: t.role === "agent" ? "assistant" : "user", content: t.text })),
      ],
    });
    const text = choices[0]?.message?.content?.trim();
    if (!text) throw new Error("empty reply");
    return text;
  });

/**
 * Sarvam 105B with a fixed JSON shape. Now and then it never closes the JSON and
 * runs to the token limit, so the limit is low and a cut-off reply is tried again.
 */
/** @param {string} system @param {string} user @param {Record<string, unknown>} schema @returns {Promise<any>} */
export const writeJson = (system, user, schema) =>
  call("writing the letter", async () => {
    for (let attempt = 1; ; attempt++) {
      const { choices } = await api().chat.completionsV2({
        model: "sarvam-105b-conversations",
        temperature: 0.3,
        max_tokens: 700,
        response_format: { type: "json_schema", json_schema: { name: "letter", strict: true, schema } },
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      });
      try {
        return JSON.parse(choices[0]?.message?.content ?? "");
      } catch (error) {
        if (attempt === 3) throw error;
      }
    }
  });

/** Sarvam Prism: a probability of "yes" for each question. */
/** @param {string} state @param {Record<string, import("sarvamai").SarvamAI.SystemOneQuestion>} questions */
export const decide = (state, questions) =>
  call("deciding", async () => {
    const { answers } = await api().decisions.create({ model: "sarvam-prism", state, questions });
    return Object.fromEntries(
      Object.entries(answers).map(([id, a]) => [id, a.type === "noul" ? a.noul : NaN]),
    );
  });
