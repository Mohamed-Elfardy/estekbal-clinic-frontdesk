import { runClinicAgent } from "./agent.mjs";
import { createReviewer } from "./reviewer.mjs";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};

const dataPath = arg("data", "data/clinic.json");
const stateDir = arg("state-dir", ".state");
const outboxDir = arg("outbox-dir", "outbox");
const reportsDir = arg("reports-dir", "reports");
const reviewerMode = arg("reviewer", "auto");
const quiet = args.includes("--quiet");

const log = (event) => {
  if (quiet) return;
  if (event.step === "plan") console.log(`  ▸ ${event.thought}`);
  if (event.step === "tool") {
    const args = event.args && Object.keys(event.args).length ? `(${Object.values(event.args).map((v) => { const t = String(v); return t.length > 28 ? t.slice(0, 28) + "…" : t; }).join(", ")})` : "";
    const tail = event.error ? `ERROR ${event.error}` : event.summary;
    console.log(`  [tool] ${event.tool}${args} → ${tail}`);
  }
};

console.log(`استقبال — قائمة ${dataPath}`);
console.log(`المراجع: ${reviewerMode === "cli" ? "الاستقبال (تفاعلي)" : reviewerMode}`);
const started = Date.now();
const run = await runClinicAgent({
  dataPath,
  stateDir,
  outboxDir,
  reportsDir,
  reviewer: createReviewer({ mode: reviewerMode }),
  log: (e) => {
    log(e);
  },
  crashAfterSends: Number(arg("crash-after", 0)),
  hardCrash: args.includes("--crash-after"),
});

const s = run.state.get();
console.log("\n──────── الحصيلة ────────");
console.log(run.result.content);
console.log(`رسائل: ${Object.keys(s.sent).length} · محتاج تدخل: ${Object.keys(s.flags).length} · متخطي: ${Object.keys(s.skipped).length}`);
console.log(`تقرير: ${run.reportPath}`);
console.log(`صندوق الصادر: ${run.outboxFile}`);
console.log(`مدة التشغيل: ${((Date.now() - started) / 1000).toFixed(1)} ثانية · trace: ${run.result.traceId ?? "بدون"}`);
