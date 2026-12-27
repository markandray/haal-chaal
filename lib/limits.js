// @ts-check
// Protects the Sarvam credits, because anyone can open the live link.
import { UserError } from "./profile.js";

const WINDOW_MS = 10 * 60_000;
const PER_VISITOR = 40;

/** @param {number} perDay */
export function createLimiter(perDay) {
  /** @type {Map<string, number[]>} */
  const visits = new Map();
  let day = "";
  let used = 0;
  return (/** @type {string} */ visitor, now = Date.now()) => {
    const today = new Date(now).toISOString().slice(0, 10);
    if (today !== day) { day = today; used = 0; visits.clear(); }
    const recent = (visits.get(visitor) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= PER_VISITOR) throw new UserError("You've done a lot of check-ins in a short time. Try again in 10 minutes.", 429);
    if (used >= perDay) throw new UserError("Live check-ins have reached today's limit. You can still play the sample.", 429);
    used++;
    visits.set(visitor, [...recent, now]);
  };
}
