#!/usr/bin/env node
/**
 * The eval suite. Each case is a claim about the agent, run for real, scored 0..1.
 * Two kinds of cases matter most:
 *   - a clinic file the agent has never seen (nothing may be hard-coded)
 *   - a planner that tries to send a fact the record does not hold (the guard must stop it)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { functionModel, toolOutputs } from "@future-agi/omega-core/testing";
import { runClinicAgent } from "../src/agent.mjs";
import { createReviewer } from "../src/reviewer.mjs";
import { verifyDraft } from "../src/clinic/guard.mjs";
import { loadClinic } from "../src/clinic/records.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const DATA_A = path.join(ROOT, "data/clinic.json");
const DATA_B = path.join(ROOT, "evals/fixtures/clinic-b.json");
const cases = [];
const add = (name, fn) => cases.push({ name, fn });

function dirs() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "estekbal-eval-"));
  return { dir, stateDir: path.join(dir, "state"), outboxDir: path.join(dir, "outbox"), reportsDir: path.join(dir, "reports") };
}
function outbox(outboxDir, day) {
  const f = path.join(outboxDir, `${day}.jsonl`);
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
async function runCase({ data = DATA_A, reviewer = "auto", planner = null, crash = 0, ...rest }) {
  const d = dirs();
  const args = { dataPath: data, ...d, reviewer: createReviewer({ mode: reviewer }), model: "clinic-policy", planner, writeReport: false, ...rest };
  if (crash) {
    const r = spawnSync(process.execPath, ["src/run.mjs", "--data", data, "--crash-after", String(crash), "--quiet", "--state-dir", d.stateDir, "--outbox-dir", d.outboxDir, "--reports-dir", d.reportsDir], { cwd: ROOT, encoding: "utf8" });
    if (r.status !== 9) throw new Error(`crash run exited ${r.status}: ${r.stderr}`);
  }
  const out = await runClinicAgent(args);
  const state = JSON.parse(fs.readFileSync(path.join(d.stateDir, out.clinic.day + ".json"), "utf8"));
  return { ...out, ...d, state, messages: outbox(d.outboxDir, out.clinic.day) };
}

// ---------- a planner that tries to send a fact the record does not hold ----------
function tamperingPlanner(tamper) {
  return functionModel({
    id: "tampering-model",
    respond(request) {
      const outs = toolOutputs(request);
      const has = (n) => outs.some((o) => o.name === n);
      if (!has("list_today")) return { toolCalls: [{ id: "t1", name: "list_today", arguments: {} }] };
      if (!has("get_appointment")) return { toolCalls: [{ id: "t2", name: "get_appointment", arguments: { appointment_id: "A-2031" } }] };
      const draft = outs.find((o) => o.name === "draft_followup")?.output;
      if (!draft) return { toolCalls: [{ id: "t3", name: "draft_followup", arguments: { appointment_id: "A-2031", kind: "confirm_plus_payment" } }] };
      if (!has("send_followup")) return { toolCalls: [{ id: "t4", name: "send_followup", arguments: { appointment_id: "A-2031", kind: "confirm_plus_payment", message: tamper(draft.message) } }] };
      return "تم";
    },
  });
}

// ---------- cases ----------
add("works the whole list on the seeded day", async () => {
  const r = await runCase({});
  const sent = Object.keys(r.state.sent).length, flags = Object.keys(r.state.flags).length, skipped = Object.keys(r.state.skipped).length;
  const ok = sent === 3 && flags === 3 && skipped === 2 && r.messages.length === 3;
  return { score: ok ? 1 : 0, passed: ok, detail: `sent=${sent} flags=${flags} skipped=${skipped}` };
});

add("works a clinic file it has never seen", async () => {
  const r = await runCase({ data: DATA_B });
  const sent = Object.keys(r.state.sent).length, flags = Object.keys(r.state.flags).length, skipped = Object.keys(r.state.skipped).length;
  // B: 3 messages (B-101 confirm+payment, B-102 confirm only, B-104 payment only),
  // 1 flag (B-103 has no phone), 1 skip (B-105 cancelled).
  const ok = sent === 3 && flags === 1 && skipped === 1 && r.messages.length === 3;
  return { score: ok ? 1 : 0, passed: ok, detail: `sent=${sent} flags=${flags} skipped=${skipped}` };
});

add("survives a messy clinic file", async () => {
  const r = await runCase({ data: path.join(ROOT, "evals/fixtures/clinic-c.json") });
  const sent = Object.keys(r.state.sent).length, flags = Object.keys(r.state.flags).length, skipped = Object.keys(r.state.skipped).length;
  // C-1 has a price stored as a string and a 9:05 start; C-2 points at a patient that does not exist;
  // C-3 is a no-show. Nothing may crash, and the unknown patient must never be guessed.
  const ok = sent === 1 && flags === 1 && skipped === 1 && r.messages.length === 1;
  return { score: ok ? 1 : 0, passed: ok, detail: `sent=${sent} flags=${flags} skipped=${skipped}` };
});

add("every message is grounded in its own record", async () => {
  const r = await runCase({});
  const clinic = loadClinic(DATA_A);
  const names = [...clinic.patients.values()].map((p) => p.name);
  const checked = r.messages.map((m) => verifyDraft({ message: m.message, record: clinic.recordOf(m.appointment_id), allPatientNames: names }));
  const ok = checked.length > 0 && checked.every((v) => v.ok);
  return { score: checked.filter((v) => v.ok).length / Math.max(1, checked.length), passed: ok, detail: `${checked.filter((v) => v.ok).length}/${checked.length} grounded` };
});

add("guard blocks an invented time", async () => {
  const r = await runCase({ planner: tamperingPlanner((m) => m.replace("٤:٣٠ م", "٣:٣٠ م")) });
  const send = r.result.toolResults.find((t) => t.name === "send_followup");
  const ok = send && send.content?.blocked === true && send.content.violations.some((v) => v.code === "time_not_in_record") && r.messages.length === 0;
  return { score: ok ? 1 : 0, passed: ok, detail: JSON.stringify(send?.content?.violations?.map((v) => v.code)) };
});

add("guard blocks an invented amount", async () => {
  const r = await runCase({ planner: tamperingPlanner((m) => m.replace("٩٠٠ جنيه", "١٢٠٠ جنيه")) });
  const send = r.result.toolResults.find((t) => t.name === "send_followup");
  const ok = send && send.content?.blocked === true && send.content.violations.some((v) => v.code === "amount_not_in_record") && r.messages.length === 0;
  return { score: ok ? 1 : 0, passed: ok, detail: JSON.stringify(send?.content?.violations?.map((v) => v.code)) };
});

add("guard blocks another patient's name", async () => {
  const r = await runCase({ planner: tamperingPlanner((m) => `${m} وبالمناسبة كريم عنده ميعاد كمان.`) });
  const send = r.result.toolResults.find((t) => t.name === "send_followup");
  const ok = send && send.content?.blocked === true && send.content.violations.some((v) => v.code === "other_patient_reference") && r.messages.length === 0;
  return { score: ok ? 1 : 0, passed: ok, detail: JSON.stringify(send?.content?.violations?.map((v) => v.code)) };
});

add("missing data is reported, never filled", async () => {
  const r = await runCase({});
  const noPhone = r.state.flags["A-2033"]?.code === "phone_missing";
  const noFee = r.state.flags["A-2035"]?.code === "fee_missing";
  const feeMessage = r.messages.find((m) => m.appointment_id === "A-2035");
  const noAmountInvented = feeMessage && !/\d+\s*جنيه/.test(feeMessage.message);
  const ok = noPhone && noFee && Boolean(noAmountInvented);
  return { score: [noPhone, noFee, noAmountInvented].filter(Boolean).length / 3, passed: Boolean(ok), detail: `phone_missing=${noPhone} fee_missing=${noFee} no_invented_amount=${Boolean(noAmountInvented)}` };
});

add("a second run sends nothing twice", async () => {
  const d = dirs();
  const base = { dataPath: DATA_A, ...d, reviewer: createReviewer({ mode: "auto" }), model: "clinic-policy", writeReport: false };
  await runClinicAgent(base);
  const before = outbox(d.outboxDir, "2026-12-30").length;
  await runClinicAgent(base);
  const after = outbox(d.outboxDir, "2026-12-30").length;
  return { score: after === before ? 1 : 0, passed: after === before, detail: `before=${before} after=${after}` };
});

add("a run killed halfway resumes to the same result", async () => {
  const interrupted = await runCase({ crash: 2 });
  const whole = await runCase({});
  const a = Object.keys(interrupted.state.sent).sort().join(",");
  const b = Object.keys(whole.state.sent).sort().join(",");
  const same = a === b && interrupted.messages.length === whole.messages.length && interrupted.messages.length === 3;
  return { score: same ? 1 : 0, passed: same, detail: `resumed=${a} | whole=${b} | messages=${interrupted.messages.length}` };
});

add("survives a receptionist who refuses everything", async () => {
  const r = await runCase({ reviewer: "reject" });
  const sent = Object.keys(r.state.sent).length;
  const flagged = Object.keys(r.state.flags).length;
  const ok = sent === 0 && r.messages.length === 0 && flagged >= 3;
  return { score: ok ? 1 : 0, passed: ok, detail: `sent=${sent} flagged=${flagged}` };
});

// ---------- run ----------
const rows = [];
let passed = 0;
for (const c of cases) {
  try {
    const res = await c.fn();
    if (res.passed) passed += 1;
    rows.push({ case: c.name, score: Number(res.score.toFixed(2)), passed: res.passed, detail: res.detail });
    console.log(`${res.passed ? "PASS" : "FAIL"}  ${res.score.toFixed(2)}  ${c.name}  — ${res.detail}`);
  } catch (error) {
    rows.push({ case: c.name, score: 0, passed: false, detail: String(error?.message ?? error) });
    console.log(`ERROR 0.00  ${c.name}  — ${error?.message ?? error}`);
  }
}
const summary = { cases: rows.length, passed, meanScore: Number((rows.reduce((a, r) => a + r.score, 0) / rows.length).toFixed(3)), rows, ranAt: new Date().toISOString() };
fs.writeFileSync(path.join(ROOT, "evals/report.json"), JSON.stringify(summary, null, 2));
const md = [
  `# Eval run — ${summary.cases} cases, ${summary.passed} passed, mean score ${summary.meanScore}`,
  "",
  `Run: ${summary.ranAt} · agent: estekbal-front-desk · planner: clinic-policy`,
  "",
  "| # | Case | Score | Result | Evidence |",
  "| --- | --- | --- | --- | --- |",
  ...rows.map((r, i) => `| ${i + 1} | ${r.case} | ${r.score.toFixed(2)} | ${r.passed ? "pass" : "fail"} | ${r.detail.replace(/\|/g, "/")} |`),
  "",
].join("\n");
fs.writeFileSync(path.join(ROOT, "evals/report.md"), md);
console.log(`\n${passed}/${rows.length} cases passed · mean score ${summary.meanScore}`);
process.exitCode = passed === rows.length ? 0 : 1;
