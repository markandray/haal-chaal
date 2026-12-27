// @ts-check
// Real phone calls, placed by Sarvam Voice Agents.
import { timingSafeEqual, createHash } from "node:crypto";
import { LANGUAGES } from "./languages.js";
import { normalisePhone, UserError } from "./profile.js";

/** @typedef {import("./profile.js").Profile} Profile @typedef {import("./profile.js").Turn} Turn */

const BASE = "https://apps.sarvam.ai/api";
const REQUIRED = [
  "VOICE_AGENTS_API_KEY", "VOICE_AGENTS_ORG_ID", "VOICE_AGENTS_WORKSPACE_ID", "VOICE_AGENTS_APP_ID",
  "VOICE_AGENTS_CONNECTION_ID", "VOICE_AGENTS_PHONE_NUMBER", "ALLOWED_NUMBERS", "FAMILY_PASSCODE",
  "WEBHOOK_TOKEN", "PUBLIC_URL",
];
/** @param {string} name */
const env = (name) => (process.env[name] ?? "").trim();
export const missingSettings = () => REQUIRED.filter((name) => !env(name));
export const phoneReady = () => missingSettings().length === 0;

/** Compares secrets without leaking how much of them matched. */
/** @param {unknown} given @param {string} name */
export function secretMatches(given, name) {
  const expected = env(name);
  if (!expected || typeof given !== "string") return false;
  const hash = (/** @type {string} */ s) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(given), hash(expected));
}

/** This app is on a public link, so it can only ring numbers the family listed. */
/** @param {string} phone */
export function assertAllowed(phone) {
  if (!phone) throw new UserError("Add a phone number first.");
  const allowed = env("ALLOWED_NUMBERS").split(",").filter((n) => n.trim()).map(normalisePhone);
  if (!allowed.includes(phone)) {
    throw new UserError("This number isn't on the approved list. Add it to ALLOWED_NUMBERS on the server first.", 403);
  }
}

/** @param {string} path @param {RequestInit} [init] */
async function request(path, init) {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "X-API-Key": env("VOICE_AGENTS_API_KEY"), "Content-Type": "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    console.error("[voice agents]", response.status, (await response.text()).slice(0, 400));
    throw new UserError("Sarvam couldn't start the call. Check the Voice Agents settings on the server.", 502);
  }
  return response.json();
}

const workspace = () => `${env("VOICE_AGENTS_ORG_ID")}/workspaces/${env("VOICE_AGENTS_WORKSPACE_ID")}`;

/** @param {Profile} profile @param {string} callId @param {string} opening */
export async function placeCall(profile, callId, opening) {
  assertAllowed(profile.phone);
  const url = new URL("/api/webhooks/sarvam", env("PUBLIC_URL"));
  url.searchParams.set("token", env("WEBHOOK_TOKEN"));
  await request(`/outbounds/v1/orgs/${workspace()}/outbounds`, {
    method: "POST",
    body: JSON.stringify({
      app_config: {
        app_id: env("VOICE_AGENTS_APP_ID"),
        app_version: Number(env("VOICE_AGENTS_APP_VERSION") || 1),
        connection_config: {
          connection_id: env("VOICE_AGENTS_CONNECTION_ID"),
          agent_phone_number: env("VOICE_AGENTS_PHONE_NUMBER"),
        },
        agent_variables: {
          elder_name: profile.elder,
          caller_name: profile.caller,
          family_question: profile.question || "What have you been cooking or doing this week?",
          family_message: profile.message || "They are thinking of you.",
        },
        app_overrides: { initial_bot_message: opening, initial_language_name: profile.language.name },
      },
      user_config: { user_phone_number: profile.phone },
      webhook_config: { url: url.href, metadata: { call_id: callId } },
    }),
  });
}

/**
 * The call result only carries an English transcript. Fetch the original words
 * too, so the letter can quote them in their own language.
 * @param {any} result @returns {Promise<{ transcript: Turn[], spoken?: import("./languages.js").Language }>}
 */
export async function readTranscript(result) {
  const { VOICE_AGENTS_ORG_ID: org, VOICE_AGENTS_WORKSPACE_ID: space, VOICE_AGENTS_APP_ID: app } = process.env;
  const id = result?.interaction_id;
  for (let attempt = 0; id && attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 4000));
    const data = await request(`/analytics/v1/${org}/${space}/${app}/transcripts/${encodeURIComponent(id)}`).catch(() => null);
    if (data?.messages?.length) {
      const theirs = data.messages.find((/** @type {any} */ m) => m.role === "user");
      return {
        transcript: data.messages.map((/** @type {any} */ m) => ({ role: m.role === "user" ? "elder" : "agent", text: String(m.content) })),
        spoken: LANGUAGES.find((l) => l.name === theirs?.language_name),
      };
    }
  }
  return {
    transcript: (result?.interaction_transcript ?? []).map((/** @type {any} */ t) => ({ role: t.role === "user" ? "elder" : "agent", text: String(t.en_text ?? "") })),
    spoken: LANGUAGES.find((l) => l.code === "en-IN"),
  };
}
