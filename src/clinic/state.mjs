import fs from "node:fs";
import path from "node:path";

/**
 * Everything the run did, written to disk as it happens.
 * This is what makes the job resumable: a killed run leaves its progress behind,
 * and the next run continues instead of starting over or messaging anyone twice.
 */
export function openState(dir, day) {
  const file = path.join(dir, `${day}.json`);
  const read = () => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return { day, sent: {}, flags: {}, skipped: {}, notes: [] };
    }
  };
  let state = read();
  const save = () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state, null, 2));
  };
  return {
    file,
    day,
    get: () => state,
    sentIds: () => Object.keys(state.sent),
    flaggedIds: () => Object.keys(state.flags),
    skippedIds: () => Object.keys(state.skipped),
    markSent(id, payload) {
      state.sent[id] = { ...payload, at: new Date().toISOString() };
      save();
    },
    markFlag(id, code, detail) {
      state.flags[id] = { code, detail, at: new Date().toISOString() };
      save();
    },
    markSkipped(id, reason) {
      state.skipped[id] = { reason, at: new Date().toISOString() };
      save();
    },
    note(text) {
      state.notes.push({ text, at: new Date().toISOString() });
      save();
    },
  };
}
