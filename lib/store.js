// @ts-check
// Phone calls finish after the page has moved on, so their results are kept here.
// Browser check-ins are never stored on the server.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const KEEP = 50;

/**
 * @typedef {{ id: string, at: string, status: "calling" | "writing" | "done" | "missed" | "failed", profile: import("./profile.js").Profile, letter?: import("./letter.js").Letter }} PhoneCall
 * @param {string} file
 */
export function openStore(file) {
  /** @type {PhoneCall[]} */
  let calls = [];
  try {
    calls = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== "ENOENT") throw error;
  }
  const save = () => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(calls));
    renameSync(`${file}.tmp`, file);
  };
  return {
    list: () => calls,
    find: (/** @type {unknown} */ id) => calls.find((c) => c.id === id),
    add(/** @type {PhoneCall} */ call) { calls = [call, ...calls].slice(0, KEEP); save(); },
    update(/** @type {string} */ id, /** @type {Partial<PhoneCall>} */ change) {
      const call = calls.find((c) => c.id === id);
      if (call) { Object.assign(call, change); save(); }
    },
  };
}
