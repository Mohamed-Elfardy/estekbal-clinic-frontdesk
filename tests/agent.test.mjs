import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { runClinicAgent } from "../src/agent.mjs";
import { createReviewer } from "../src/reviewer.mjs";

const DATA = new URL("../data/clinic.json", import.meta.url).pathname;

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "estekbal-"));
}

async function run(dir, opts = {}) {
  return runClinicAgent({
    dataPath: DATA,
    stateDir: path.join(dir, "state"),
    outboxDir: path.join(dir, "outbox"),
    reportsDir: path.join(dir, "reports"),
    reviewer: createReviewer({ mode: opts.mode ?? "auto" }),
    crashAfterSends: opts.crashAfterSends ?? 0,
    model: "clinic-policy",
    writeReport: true,
  });
}

function outboxLines(dir) {
  const f = path.join(dir, "outbox", "2026-12-30.jsonl");
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

test("one full run works the whole list", async () => {
  const dir = tmp();
  const { result } = await run(dir);
  const s = JSON.parse(fs.readFileSync(path.join(dir, "state", "2026-12-30.json"), "utf8"));
  assert.equal(Object.keys(s.sent).length, 3);
  assert.equal(Object.keys(s.flags).length, 3);
  assert.equal(Object.keys(s.skipped).length, 2);
  assert.match(result.content, /خلصت قائمة/);
  const lines = outboxLines(dir);
  assert.equal(lines.length, 3);
  assert.ok(lines.every((l) => l.approved_by === "reception" && l.to));
});

test("no message ever contains a fact outside its record", async () => {
  const dir = tmp();
  await run(dir);
  const { verifyDraft } = await import("../src/clinic/guard.mjs");
  const { loadClinic } = await import("../src/clinic/records.mjs");
  const clinic = loadClinic(DATA);
  const names = [...clinic.patients.values()].map((p) => p.name);
  for (const line of outboxLines(dir)) {
    const verdict = verifyDraft({ message: line.message, record: clinic.recordOf(line.appointment_id), allPatientNames: names });
    assert.equal(verdict.ok, true, `${line.appointment_id}: ${JSON.stringify(verdict.violations)}`);
  }
});

test("a second run sends nothing twice", async () => {
  const dir = tmp();
  await run(dir);
  const before = outboxLines(dir).length;
  await run(dir);
  assert.equal(outboxLines(dir).length, before);
});

test("a run killed halfway resumes and finishes the list", async () => {
  const dir = tmp();
  const crashed = spawnSync(
    process.execPath,
    ["src/run.mjs", "--data", DATA, "--crash-after", "2", "--quiet",
     "--state-dir", path.join(dir, "state"),
     "--outbox-dir", path.join(dir, "outbox"),
     "--reports-dir", path.join(dir, "reports")],
    { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" },
  );
  assert.equal(crashed.status, 9, crashed.stderr);
  assert.equal(outboxLines(dir).length, 2);
  const { result } = await run(dir);
  assert.equal(outboxLines(dir).length, 3);
  const s = JSON.parse(fs.readFileSync(path.join(dir, "state", "2026-12-30.json"), "utf8"));
  assert.equal(Object.keys(s.sent).length, 3);
  assert.equal(Object.keys(s.flags).length, 3);
  assert.match(result.content, /خلصت/);
});

test("a refused send is flagged, not retried forever", async () => {
  const dir = tmp();
  const { result } = await run(dir, { mode: "reject" });
  assert.equal(outboxLines(dir).length, 0);
  const s = JSON.parse(fs.readFileSync(path.join(dir, "state", "2026-12-30.json"), "utf8"));
  assert.equal(Object.keys(s.sent).length, 0);
  assert.ok(Object.keys(s.flags).length >= 3);
  assert.match(result.content, /خلصت/);
});
