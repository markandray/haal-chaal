// Microphone and speaker. Everything goes through one AudioContext, which has
// to be started by a tap for phones to allow sound.
let context;
let playing;

export async function unlockSound() {
  context ??= new AudioContext();
  await context.resume();
}

const bytesOf = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** Plays base64 audio. Resolves when it ends or is stopped. */
export async function play(base64) {
  stopPlaying();
  const buffer = await context.decodeAudioData(bytesOf(base64).buffer);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  playing = source;
  await new Promise((done) => { source.onended = done; source.start(); });
  if (playing === source) playing = undefined;
}

export function stopPlaying() {
  try { playing?.stop(); } catch { /* It had already ended. */ }
  playing = undefined;
}

/** A recording made by `record`, ready to play. A browser can always play its own format this way. */
export const soundFrom = ({ audio, mime }) => new Audio(URL.createObjectURL(new Blob([bytesOf(audio)], { type: mime })));

export const canRecord = () => Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

/** Starts recording. `finish()` gives the audio, `cancel()` throws it away. */
export async function record(onLimit) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const recorder = new MediaRecorder(stream);
  const parts = [];
  recorder.ondataavailable = (event) => parts.push(event.data);
  const stopped = new Promise((done) => { recorder.onstop = done; });
  recorder.start();
  // Saaras accepts up to 30 seconds at a time.
  const timer = setTimeout(onLimit, 28_000);
  const end = async () => {
    clearTimeout(timer);
    if (recorder.state !== "inactive") recorder.stop();
    await stopped;
    stream.getTracks().forEach((track) => track.stop());
  };
  return {
    cancel: end,
    async finish() {
      await end();
      const blob = new Blob(parts, { type: recorder.mimeType });
      const url = await new Promise((done, fail) => {
        const reader = new FileReader();
        reader.onload = () => done(reader.result);
        reader.onerror = fail;
        reader.readAsDataURL(blob);
      });
      return { audio: url.slice(url.indexOf(",") + 1), mime: blob.type };
    },
  };
}
