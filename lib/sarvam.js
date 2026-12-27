// @ts-check
// Every call to Sarvam's speech, language and decision models goes through here.
import { SarvamAIClient, SarvamAIError } from "sarvamai";
import { UserError } from "./profile.js";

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
    console.error(`[sarvam] ${step} failed`, { status, requestId, message: /** @type {Error} */ (error).message?.slice(0, 300) });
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

/** Mayura for short, everyday speech. Sarvam Translate for anything longer. */
/** @param {string} text @param {Language} from @param {Language} to */
export const translate = (text, from, to) =>
  call("translating", async () => {
    if (from.code === to.code || !text) return text;
    const short = text.length <= 1000;
    const { translated_text } = await api().text.translate({
      input: text.slice(0, 2000),
      source_language_code: from.code,
      target_language_code: to.code,
      model: short ? "mayura:v1" : "sarvam-translate:v1",
      ...(short && { mode: "modern-colloquial" }),
    });
    return translated_text;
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

/** Sarvam 105B with a fixed JSON shape. */
/** @param {string} system @param {string} user @param {Record<string, unknown>} schema @returns {Promise<any>} */
export const writeJson = (system, user, schema) =>
  call("writing the letter", async () => {
    const { choices } = await api().chat.completionsV2({
      model: "sarvam-105b",
      temperature: 0.3,
      reasoning_effort: "low",
      max_tokens: 4096,
      response_format: { type: "json_schema", json_schema: { name: "letter", strict: true, schema } },
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    });
    return JSON.parse(choices[0]?.message?.content ?? "");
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
