// @ts-check
import { existsSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import { LANGUAGES } from "./lib/languages.js";
import { makeLetter } from "./lib/letter.js";
import { createLimiter } from "./lib/limits.js";
import { missingSettings, assertAllowed, phoneReady, placeCall, readTranscript, secretMatches } from "./lib/phone.js";
import { parseProfile, parseTranscript, UserError } from "./lib/profile.js";
import { conversationPrompt, END_MARK, greeting } from "./lib/prompts.js";
import * as sarvam from "./lib/sarvam.js";
import { openStore } from "./lib/store.js";

if (existsSync(".env")) process.loadEnvFile(".env");

const LAST_REPLY = 8; // Elder replies before the AI is told to say goodbye.
const store = openStore(fileURLToPath(new URL("./data/calls.json", import.meta.url)));
const spend = createLimiter(Number(process.env.DAILY_AI_REQUESTS || 400));

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(express.static(fileURLToPath(new URL("./public", import.meta.url))));
const small = express.json({ limit: "200kb" });
const withAudio = express.json({ limit: "4mb" });
/**
 * On Render, visitors arrive through Cloudflare, so req.ip can be a proxy that
 * many people share. Cloudflare sets this header itself and visitors can't fake
 * it, but only trust it there.
 * @param {express.Request} req
 */
const visitorOf = (req) => (process.env.RENDER && req.get("cf-connecting-ip")) || req.ip || "unknown";
/** @type {express.RequestHandler} */
const limited = (req, _res, next) => { spend(visitorOf(req)); next(); };
/** @type {Map<string, number[]>} */
const wrongPasscodes = new Map();
/** @type {express.RequestHandler} */
const familyOnly = (req, _res, next) => {
  if (!phoneReady()) throw new UserError("Phone calls aren't set up on this server yet.", 503);
  const visitor = visitorOf(req);
  const misses = (wrongPasscodes.get(visitor) ?? []).filter((t) => Date.now() - t < 10 * 60_000);
  if (misses.length >= 8) throw new UserError("Too many wrong passcodes. Try again in 10 minutes.", 429);
  if (!secretMatches(req.get("x-family-passcode"), "FAMILY_PASSCODE")) {
    wrongPasscodes.set(visitor, [...misses, Date.now()]);
    throw new UserError("That passcode isn't right.", 401);
  }
  next();
};

app.get("/api/config", (req, res) => {
  res.json({
    // Lets us check, after a deploy, that visitors are told apart by their own address.
    visitor: createHash("sha256").update(visitorOf(req)).digest("hex").slice(0, 10),
    live: sarvam.hasKey(),
    phone: phoneReady(),
    languages: LANGUAGES.map(({ code, name, native }) => ({ code, name, native })),
  });
});

// Browser check-in: the AI speaks first.
app.post("/api/talk/start", small, limited, async (req, res) => {
  const profile = parseProfile(req.body.profile);
  const text = greeting(profile);
  const translated = greeting({ ...profile, language: profile.familyLanguage });
  const audio = await sarvam.speak(text, profile.language);
  res.json({ reply: { role: "agent", text, translated }, audio });
});

// Browser check-in: hear one reply, answer it out loud.
app.post("/api/talk/turn", withAudio, limited, async (req, res) => {
  const profile = parseProfile(req.body.profile);
  const transcript = parseTranscript(req.body.transcript);
  const { language, familyLanguage, elder, caller } = profile;

  let said = String(req.body.text ?? "").trim().slice(0, 1000);
  if (req.body.audio) {
    const audio = Buffer.from(String(req.body.audio), "base64");
    said = audio.length > 800 ? await sarvam.listen(audio, String(req.body.mime || "audio/webm"), language, [elder, caller]) : "";
  }
  if (!said) throw new UserError("I couldn't hear anything. Move closer to the microphone and try again.", 422);

  const heard = { role: /** @type {const} */ ("elder"), text: said };
  const history = [...transcript, heard];
  const replies = history.filter((t) => t.role === "elder").length;
  const prompt = conversationPrompt({ ...profile, language: language.name, script: language.script, gender: language.gender })
    + (replies >= LAST_REPLY ? `\n\nThis has been a long call. Say your final goodbye now and write ${END_MARK}.` : "");

  const raw = await sarvam.converse(prompt, history);
  const text = raw.replaceAll(END_MARK, "").trim();
  const done = raw.includes(END_MARK) || replies >= LAST_REPLY;
  const moment = replies === 1 && !done ? "start" : "later";
  const [audio, [heardTranslated, translated]] = await Promise.all([
    sarvam.speak(text, language),
    sarvam.translate([said, text], language, familyLanguage, profile, moment).catch(() => ["", ""]),
  ]);
  res.json({
    heard: { ...heard, translated: heardTranslated },
    reply: { role: "agent", text, translated },
    audio,
    done,
  });
});

app.post("/api/letters", small, limited, async (req, res) => {
  res.json(await makeLetter(parseProfile(req.body.profile), parseTranscript(req.body.transcript), { source: "browser" }));
});

// Real phone calls. Only the family can place them or read the results.
app.post("/api/phone/calls", small, familyOnly, limited, async (req, res) => {
  const profile = parseProfile(req.body.profile);
  assertAllowed(profile.phone);
  if (store.list().some((c) => c.status === "calling" && c.profile.phone === profile.phone && Date.now() - Date.parse(c.at) < 5 * 60_000)) {
    throw new UserError(`A call to ${profile.elder} is already under way.`, 409);
  }
  const id = randomUUID();
  const text = greeting(profile);
  store.add({ id, at: new Date().toISOString(), status: "calling", profile });
  try {
    await placeCall(profile, id, text);
  } catch (error) {
    store.update(id, { status: "failed" });
    throw error;
  }
  res.status(201).json({ id });
});

app.get("/api/phone/calls/:id", familyOnly, (req, res) => {
  const call = store.find(req.params.id);
  if (!call) throw new UserError("That call can't be found.", 404);
  res.json({ status: call.status, letter: call.letter });
});

app.post("/api/webhooks/sarvam", withAudio, (req, res) => {
  if (!secretMatches(req.query.token, "WEBHOOK_TOKEN")) throw new UserError("Not allowed.", 401);
  const call = store.find(req.body?.metadata?.call_id);
  res.sendStatus(200);
  if (!call || call.status !== "calling") return;
  if (req.body.connectivity_status !== "connected") return store.update(call.id, { status: "missed" });
  store.update(call.id, { status: "writing" }); // A repeated delivery is now ignored.
  readTranscript(req.body)
    .then(({ transcript, spoken }) => makeLetter(call.profile, transcript, { source: "phone", spoken }))
    .then((letter) => store.update(call.id, { status: "done", letter }))
    .catch((error) => {
      console.error("[letter]", error.message);
      store.update(call.id, { status: "failed" });
    });
});

app.use("/api", () => { throw new UserError("Not found.", 404); });

/** @type {express.ErrorRequestHandler} */
const onError = (error, _req, res, _next) => {
  const known = error instanceof UserError;
  if (!known) console.error("[server]", error);
  const status = known ? error.status : error.status >= 400 && error.status < 500 ? error.status : 500;
  res.status(status).json({ error: known ? error.message : status === 413 ? "That recording is too long. Keep it under 30 seconds." : "Something went wrong. Please try again." });
};
app.use(onError);

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`Haal-Chaal is running at http://localhost:${port}`);
  console.log(`  Browser check-ins: ${sarvam.hasKey() ? "on" : "off (add SARVAM_API_KEY to .env)"}`);
  console.log(`  Phone calls: ${phoneReady() ? "on" : `off (missing ${missingSettings().join(", ")})`}`);
});
