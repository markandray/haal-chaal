import { keepRecordings, loadRecording, saveRecording } from "./recordings.js";
import { sampleLetter, sampleProfile, sampleTranscript } from "./sample.js";
import { canRecord, play, record, soundFrom, stopPlaying, unlockSound } from "./voice.js";

const $ = (id) => document.getElementById(id);
const KEY = "haal-chaal";
const MONTH = new Intl.DateTimeFormat("en-IN", { month: "long" });
const DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });
const SVG = "http://www.w3.org/2000/svg";
const STAMP_INKS = ["#b01e2b", "#143a5e", "#1c6b4a", "#8a5a00", "#6b3480"];

// ---------- What this browser remembers ----------
const blank = { profile: null, letters: [], calls: [], pendingCall: null };
let state = { ...blank };
try { state = { ...blank, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* Start fresh. */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* Private mode. */ } };

let config = { live: false, phone: false, languages: [] };
let openLetterId = null;
let hearing = null; // The recording being played from a letter.
const profile = () => state.profile ?? sampleProfile;
const isSample = () => !state.profile;
const languageName = (code) => config.languages.find((l) => l.code === code)?.name ?? "their language";

// ---------- Small helpers ----------
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (key === "onclick") node.onclick = value;
    else if (key === "class") node.className = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.filter((c) => c != null && c !== false && c !== ""));
  return node;
}

function stamp(date, index) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("fill", "currentColor");
  path.setAttribute("d", "M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.400 11.400 0 0 0 3.600.6 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.500a1 1 0 0 1 1 1c0 1.250.2 2.450.6 3.600a1 1 0 0 1-.25 1z");
  svg.append(path);
  return el("div", { class: "stamp", style: `--stamp:${STAMP_INKS[index % STAMP_INKS.length]}` }, svg, DAY.format(date));
}

async function api(path, body, headers = {}) {
  let response;
  try {
    response = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: { ...(body && { "Content-Type": "application/json" }), ...headers },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach Haal-Chaal. Check your internet connection and try again.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error ?? "Something went wrong. Please try again."), { status: response.status });
  return data;
}

function showError(node, error) {
  node.textContent = error?.message ?? "";
  node.hidden = !error;
}

// ---------- Home ----------
const letters = () => (state.letters.length ? state.letters : isSample() ? [sampleLetter] : []);

function render({ arriving = false } = {}) {
  const p = profile();
  const all = letters();
  const letter = all.find((l) => l.id === openLetterId) ?? all[0];

  $("open-setup").textContent = isSample() ? "Set up your family" : "Edit details";
  $("headline").textContent = letter ? `A letter from ${letter.elder}` : `Find out how ${p.elder} is doing`;
  $("lede").textContent = isSample()
    ? "Haal-Chaal is an AI that chats with your grandparent in their language, then gives you a reason to call. This is a sample family."
    : letter ? "Here's what they said, and a good reason to call." : `Send a check-in, and ${p.elder}'s words will arrive here as a letter.`;

  hearing?.pause();
  $("letter-slot").replaceChildren(letter ? letterCard(letter, arriving) : emptyLetter(p));

  $("checkin-text").textContent = `It chats with ${p.elder} in ${languageName(p.language)} for about two minutes. It always says it's an AI.`;
  $("try-here").textContent = config.live ? `Try it here: you play ${p.elder}` : "Play the sample call";
  $("phone-them").hidden = !config.phone;
  $("phone-them").textContent = `Phone ${p.elder}`;
  $("phone-them").disabled = Boolean(state.pendingCall);

  const now = new Date();
  const calls = state.calls.map((c) => new Date(c)).filter((d) => d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear());
  $("stamps-title").textContent = calls.length
    ? `${calls.length} real ${calls.length === 1 ? "call" : "calls"} in ${MONTH.format(now)}`
    : `No calls yet in ${MONTH.format(now)}`;
  $("stamps").replaceChildren(
    ...calls.map((d, i) => el("li", {}, stamp(d, i))),
    el("li", { class: "empty" }, "Your next call"),
  );

  const past = all.filter((l) => l !== letter);
  $("past").hidden = !past.length;
  $("past-list").replaceChildren(...past.map((l) =>
    el("li", {}, el("button", { type: "button", onclick: () => { openLetterId = l.id; render(); scrollTo({ top: 0, behavior: "smooth" }); } },
      el("b", {}, l.quoteTranslated || l.quote), l.at ? DAY.format(new Date(l.at)) : "Sample"))));
}

function emptyLetter(p) {
  return el("article", { class: "letter" },
    el("p", { class: "reason", style: "margin:0" }, `No letter from ${p.elder} yet`),
    el("p", { style: "margin-top:.4rem" }, "Send your first check-in to get one."));
}

function letterCard(letter, arriving) {
  const sent = letter.at ? new Date(letter.at) : new Date();
  const phone = state.profile?.phone?.replace(/[^\d+]/g, "");
  const label = { now: `Call now. ${letter.elder} may need help.`, today: `${letter.elder} would love a call today` }[letter.urgency];

  return el("article", { class: `letter${arriving ? " arriving" : ""}` },
    el("div", { class: "letter-top" },
      el("dl", {}, el("dt", {}, "From"), el("dd", {}, letter.elder), el("dt", {}, "To"), el("dd", {}, letter.caller),
        el("dt", {}, "Heard by"), el("dd", {}, { phone: "Haal-Chaal, by phone", browser: "Haal-Chaal, in the browser", sample: "Haal-Chaal (sample)" }[letter.source])),
      stamp(sent, 0)),
    label && el("p", { class: `urgent ${letter.urgency}` }, label),
    el("blockquote", {},
      el("p", { lang: letter.language }, letter.quote),
      letter.quoteTranslated && el("footer", {}, letter.quoteTranslated),
      hearButton(letter)),
    el("p", { class: "reason" }, el("small", {}, "When you call"), letter.reason),
    el("div", { class: "letter-actions" },
      phone
        ? el("a", { class: "primary", href: `tel:${phone}` }, `Call ${letter.elder}`)
        : el("button", { class: "primary", type: "button", onclick: noNumber }, `Call ${letter.elder}`),
      el("button", { class: "secondary", type: "button", onclick: logCall }, "We talked: add a stamp")),
    el("ul", { class: "facts" }, ...letter.summary.map((s) => el("li", {}, s))),
    el("details", {}, el("summary", {}, "Read the whole conversation"),
      el("ol", {}, ...letter.transcript.map((t) => el("li", {},
        el("b", {}, t.role === "elder" ? `${letter.elder}: ` : "Haal-Chaal: "),
        el("bdi", { lang: letter.language }, t.text), t.translated && el("span", {}, t.translated))))));
}

/** Plays the reply the quote came from. Hidden if it was typed, or its recording is gone. */
function hearButton(letter) {
  const label = `Hear ${letter.elder} say it`;
  const button = el("button", { class: "hear", type: "button", hidden: true }, label);
  // Loaded before the tap, because phones only allow sound that starts right on it.
  loadRecording(letter.id).then((recording) => {
    if (!recording || !button.isConnected) return;
    const sound = soundFrom(recording);
    const show = () => {
      button.classList.toggle("on", !sound.paused);
      button.textContent = sound.paused ? label : "Stop";
    };
    sound.onplay = sound.onpause = show;
    sound.onerror = () => { button.disabled = true; button.textContent = "This recording won't play in this browser"; };
    button.onclick = () => {
      if (!sound.paused) return sound.pause();
      hearing = sound;
      sound.currentTime = 0;
      sound.play().catch(() => { /* Stopped before it began, or onerror has said why. */ });
    };
    button.hidden = false;
  });
  return button;
}

function noNumber() {
  openSetup();
  showError($("setup-error"), new Error(isSample()
    ? "Nani is a sample, so there's nobody to call. Add your own family member to call them from here."
    : `Add ${profile().elder}'s phone number to call from here.`));
  if (!isSample()) $("setup-form").elements.phone.focus();
}

function logCall() {
  state.calls.push(new Date().toISOString());
  save();
  render();
  $("stamps-title").scrollIntoView({ behavior: "smooth", block: "center" });
}

function addLetter(letter) {
  if (state.letters.some((l) => l.id === letter.id)) return;
  state.letters = [letter, ...state.letters].slice(0, 30);
  tidyRecordings();
  openLetterId = letter.id;
  save();
  render({ arriving: true });
  scrollTo({ top: 0 });
}

const tidyRecordings = () => keepRecordings(state.letters.map((l) => l.id));

// ---------- Setup ----------
function openSetup() {
  const form = $("setup-form");
  const p = state.profile ?? { language: "hi-IN", familyLanguage: "en-IN" };
  for (const name of ["language", "familyLanguage"]) {
    form.elements[name].replaceChildren(...config.languages.map((l) =>
      el("option", { value: l.code }, l.native === l.name ? l.name : `${l.name} (${l.native})`)));
  }
  for (const input of form.querySelectorAll("input, select")) input.value = p[input.name] ?? "";
  showError($("setup-error"));
  $("setup-clear").hidden = isSample();
  $("setup").showModal();
}

$("open-setup").onclick = openSetup;
$("setup-cancel").onclick = () => $("setup").close();
$("setup-clear").onclick = () => {
  if (!confirm("Delete these details, letters, recordings and stamps from this browser?")) return;
  state = { ...blank, letters: [], calls: [] };
  save();
  tidyRecordings();
  $("setup").close();
  render();
};
$("setup-form").onsubmit = (event) => {
  event.preventDefault();
  const next = Object.fromEntries([...new FormData(event.target)].map(([k, v]) => [k, v.trim()]));
  const digits = next.phone.replace(/[\s().-]/g, "");
  if (digits && !/^(\+[1-9]\d{7,14}|(91|0)?[6-9]\d{9})$/.test(digits)) {
    return showError($("setup-error"), new Error("That phone number doesn't look right. Use a 10-digit number, or add the country code."));
  }
  // Letters and stamps belong to one person, so a new person starts fresh.
  if (state.profile?.elder !== next.elder) {
    state = { ...blank, letters: [], calls: [] };
    tidyRecordings();
  }
  state.profile = next;
  save();
  $("setup").close();
  render();
};

// ---------- Browser check-in ----------
let session = null;

function setCall(phase, text) {
  if (session) session.phase = phase;
  $("call-status").textContent = text;
  const yours = phase === "yours";
  $("mic").hidden = !session?.live || !canRecord();
  $("mic").disabled = !yours && phase !== "recording" && phase !== "speaking";
  $("mic").classList.toggle("on", phase === "recording");
  $("mic").textContent = phase === "recording" ? "Tap when you're done" : phase === "speaking" ? "Interrupt and speak" : "Tap to speak";
  $("typed").hidden = !session?.live;
  $("typed").querySelector("button").disabled = !yours && phase !== "speaking";
  $("call-end").disabled = !session?.transcript.some((t) => t.role === "elder") || phase === "thinking" || phase === "writing";
}

function addTurn(turn) {
  session.transcript.push(turn);
  $("talk").append(el("li", { class: turn.role },
    el("bdi", { lang: session.profile.language }, turn.text),
    turn.translated && turn.translated !== turn.text && el("span", {}, turn.translated)));
  $("talk").scrollTop = $("talk").scrollHeight;
}

$("try-here").onclick = async () => {
  const p = profile();
  // recordings: one for each of their replies, or null if it was typed.
  session = { profile: config.live ? p : sampleProfile, transcript: [], recordings: [], live: config.live };
  hearing?.pause();
  $("call-name").textContent = config.live ? `Haal-Chaal is calling ${p.elder}` : "Sample call with Nani";
  $("call-end").textContent = config.live ? "End the call and get the letter" : isSample() ? "Skip to the letter" : "End the sample";
  $("talk").replaceChildren();
  showError($("call-error"));
  $("call").showModal();
  if (!config.live) return playSample(session);
  setCall("thinking", "Ringing…");
  try {
    await unlockSound();
    const mine = session;
    const { reply, audio } = await api("/api/talk/start", { profile: mine.profile });
    if (session !== mine) return;
    addTurn(reply);
    await sayAloud(mine, audio);
  } catch (error) {
    failCall(error);
  }
};

async function playSample(mine) {
  setCall("sample", "This is a recorded example, shown as text");
  for (const turn of sampleTranscript) {
    if (session !== mine) return;
    addTurn(turn);
    setCall("sample", "This is a recorded example, shown as text");
    await new Promise((r) => setTimeout(r, 900 + turn.text.length * 14));
  }
  if (session === mine) finishCall();
}

async function sayAloud(mine, audio, done = false) {
  setCall("speaking", "Haal-Chaal is speaking");
  await play(audio).catch(() => showError($("call-error"), new Error("The sound didn't play, but you can read the words above.")));
  if (session !== mine || mine.phase !== "speaking") return;
  if (done) return finishCall();
  setCall("yours", `Your turn. You're playing ${mine.profile.elder}.`);
}

function failCall(error) {
  if (!session) return;
  showError($("call-error"), error);
  setCall("yours", session.transcript.length ? `Your turn. You're playing ${session.profile.elder}.` : "The call didn't connect");
  if (!session.transcript.length) { $("mic").disabled = true; $("typed").hidden = true; }
}

async function sendTurn(input) {
  const mine = session;
  showError($("call-error"));
  setCall("thinking", "Haal-Chaal is thinking");
  try {
    const { heard, reply, audio, done } = await api("/api/talk/turn", { profile: mine.profile, transcript: mine.transcript, ...input });
    if (session !== mine) return;
    mine.recordings.push(input.audio ? input : null);
    addTurn(heard);
    addTurn(reply);
    await sayAloud(mine, audio, done);
  } catch (error) {
    if (session !== mine) return;
    if (input.text) $("typed-text").value = input.text; // Keep what they typed.
    failCall(error);
  }
}

$("mic").onclick = async () => {
  const mine = session;
  if (mine.phase === "recording") {
    const recording = mine.recording;
    mine.recording = null;
    setCall("thinking", "Haal-Chaal is thinking");
    return sendTurn(await recording.finish());
  }
  showError($("call-error"));
  mine.phase = "recording"; // Set first, so stopping the sound doesn't start a new turn.
  stopPlaying();
  try {
    const recording = await record(() => mine.recording && $("mic").click());
    if (session !== mine) return recording.cancel();
    mine.recording = recording;
    setCall("recording", `Listening to ${mine.profile.elder}`);
  } catch {
    failCall(new Error("The microphone is blocked. Allow it in your browser's address bar, or type a reply."));
  }
};

$("typed").onsubmit = (event) => {
  event.preventDefault();
  const text = $("typed-text").value.trim();
  if (!text || !["yours", "speaking"].includes(session.phase)) return;
  $("typed-text").value = "";
  session.phase = "thinking";
  stopPlaying();
  sendTurn({ text });
};

async function finishCall() {
  const mine = session;
  mine.recording?.cancel();
  mine.recording = null;
  setCall("writing", "Writing your letter…");
  stopPlaying();
  if (!mine.live) {
    closeCall();
    if (!isSample()) $("checkin-note").textContent = `That was a sample. Checking in on ${profile().elder} needs a Sarvam API key on this server.`;
    return render({ arriving: isSample() });
  }
  showError($("call-error"));
  try {
    const letter = await api("/api/letters", { profile: mine.profile, transcript: mine.transcript });
    if (session !== mine) return;
    closeCall();
    // Only the quoted reply is kept. The other recordings are thrown away here.
    const recording = mine.recordings[letter.quotedReply];
    if (recording) await saveRecording(letter.id, recording);
    addLetter(letter);
  } catch (error) {
    failCall(error);
  }
}
function closeCall() {
  session?.recording?.cancel();
  session = null;
  stopPlaying();
  $("call").close();
}
$("call-end").onclick = finishCall;
$("call-leave").onclick = closeCall;
$("call").oncancel = (event) => { event.preventDefault(); closeCall(); };

// ---------- Real phone call ----------
const passcode = () => ({ "x-family-passcode": sessionStorage.getItem("passcode") ?? "" });

$("phone-them").onclick = () => {
  const p = profile();
  if (!state.profile?.phone) return noNumber();
  $("pass-title").textContent = `Phone ${p.elder} now?`;
  $("pass-text").textContent = `This rings ${p.phone} straight away.`;
  $("pass-go").textContent = `Phone ${p.elder}`;
  $("pass-form").elements.passcode.value = sessionStorage.getItem("passcode") ?? "";
  showError($("pass-error"));
  $("pass").showModal();
};
$("pass-cancel").onclick = () => $("pass").close();
$("pass-form").onsubmit = async (event) => {
  event.preventDefault();
  sessionStorage.setItem("passcode", event.target.elements.passcode.value);
  $("pass-go").disabled = true;
  showError($("pass-error"));
  try {
    const { id } = await api("/api/phone/calls", { profile: state.profile }, passcode());
    state.pendingCall = { id, at: Date.now() };
    save();
    $("pass").close();
    render();
    watchCall();
  } catch (error) {
    if (error.status === 401) sessionStorage.removeItem("passcode");
    showError($("pass-error"), error);
  } finally {
    $("pass-go").disabled = false;
  }
};

async function watchCall() {
  const { elder } = profile();
  const finish = (message, letter) => {
    state.pendingCall = null;
    save();
    $("checkin-note").textContent = message;
    if (letter) addLetter(letter); else render();
  };
  while (state.pendingCall) {
    if (Date.now() - state.pendingCall.at > 30 * 60_000) return finish("No result came back from that call. You can try again.");
    try {
      const { status, letter } = await api(`/api/phone/calls/${state.pendingCall.id}`, undefined, passcode());
      if (status === "done") return finish(`${elder}'s letter is here.`, letter);
      if (status === "missed") return finish(`${elder} didn't pick up. Try again later.`);
      if (status === "failed") return finish("That call didn't work, so there's no letter. You can try again.");
      $("checkin-note").textContent = status === "writing" ? "The call is over. Writing your letter…" : `Calling ${elder}. The letter arrives here after the call.`;
    } catch (error) {
      if (error.status === 401 || error.status === 404) return finish(error.message);
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
}

// ---------- Start ----------
try {
  config = await api("/api/config");
} catch (error) {
  $("checkin-note").textContent = error.message;
}
if (!config.live) $("checkin-note").textContent ||= "Live check-ins are off on this server, so you'll see a sample.";
render();
if (state.pendingCall) watchCall();
