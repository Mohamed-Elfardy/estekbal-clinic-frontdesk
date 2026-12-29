import fs from "node:fs";
import path from "node:path";
import { runAgent, createProviderFromModel } from "@future-agi/omega-core";
import { loadClinic } from "./clinic/records.mjs";
import { openState } from "./clinic/state.mjs";
import { createClinicTools } from "./tools/index.mjs";
import { createPolicyPlanner } from "./planner/policy.mjs";
import { flagText } from "./clinic/messages.mjs";

export const TASK =
  "شغّل قائمة متابعة النهاردة: راجع كل حجز، أكّد اللي لسه مش مؤكد، طالب بالمتبقي، ولو في بيانات ناقصة في الملف قول لنا هي إيه بدل ما تخترعها. ابعتلي ملخص في الآخر.";

/**
 * One run of the front desk agent over one day's list.
 * Everything it needs is on disk, so the same call resumes a killed run.
 */
export async function runClinicAgent({
  dataPath,
  stateDir = ".state",
  outboxDir = "outbox",
  reportsDir = "reports",
  reviewer,
  log = () => {},
  crashAfterSends = 0,
  hardCrash = false,
  model = process.env.AGENT_MODEL,
  planner = null,
  task = TASK,
  writeReport = true,
}) {
  const clinic = loadClinic(dataPath);
  const state = openState(stateDir, clinic.day);
  fs.mkdirSync(outboxDir, { recursive: true });
  const outboxFile = path.join(outboxDir, `${clinic.day}.jsonl`);
  let sends = 0;

  const written = new Set();
  if (fs.existsSync(outboxFile)) {
    for (const line of fs.readFileSync(outboxFile, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        written.add(JSON.parse(line).appointment_id);
      } catch {}
    }
  }
  const writeOutbox = (entry) => {
    if (written.has(entry.appointment_id)) return; // idempotent: never two messages for one appointment
    written.add(entry.appointment_id);
    fs.appendFileSync(outboxFile, JSON.stringify(entry) + "\n");
    sends += 1;
    if (crashAfterSends && sends >= crashAfterSends) {
      // A real interruption: the process dies here, mid-list, with its state on disk.
      if (hardCrash) process.exit(9);
      throw new Error("محاكاة انقطاع: العملية اتوقفت في نص الشغل");
    }
  };

  const allPatientNames = [...clinic.patients.values()].map((p) => p.name);
  const tools = createClinicTools({ clinic, state, outboxDir, allPatientNames, writeOutbox, log });

  const provider = planner ?? (model && model !== "clinic-policy" ? createProviderFromModel(model) : createPolicyPlanner({ state, log }));

  const spec = {
    id: "estekbal-front-desk",
    name: "استقبال — مساعد الاستقبال",
    instructions: [
      "أنت مساعد استقبال عيادة في القاهرة، بتشتغل بالعربي المصري.",
      "مهمتك: تخلص قائمة متابعة النهاردة من أولها لآخرها، حجز واحد في كل خطوة.",
      "قواعد صارمة:",
      "1) كل وقت ومبلغ واسم ورقم لازم ييجي من ملف الحجز اللي في السجلات. ممنوع تخترع أو تعدّل رقم.",
      "2) لو في حقل ناقص (رقم موبايل، سعر)، سجّلها للاستقبال بحقل ناقص واضح. متخمّنش.",
      "3) مفيش رسالة بتوصل للمريض غير بعد موافقة الاستقبال.",
      "4) متبعتش أكتر من رسالة واحدة لنفس المريض في نفس اليوم.",
      "5) في الآخر رجّع ملخص قصير بالأرقام.",
    ].join("\n"),
    model: provider.id,
    tools: [tools.listToday, tools.getAppointment, tools.clinicPolicy, tools.draftFollowup, tools.sendFollowup, tools.flagForReception, tools.skipAppointment],
  };

  const result = await runAgent(spec, task, { providers: [provider], approveTool: reviewer, maxTurns: 120 });

  const reportPath = path.join(reportsDir, `${clinic.day}.md`);
  if (writeReport) writeReportFile({ clinic, state, result, reportPath, outboxFile });

  return { clinic, state, result, reportPath, outboxFile, sends };
}

function writeReportFile({ clinic, state, result, reportPath, outboxFile }) {
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  const s = state.get();
  const rows = clinic.rows().map((r) => {
    const sent = s.sent[r.appointment_id];
    const flag = s.flags[r.appointment_id];
    const skipped = s.skipped[r.appointment_id];
    const status = sent ? "اتبعتت" : flag ? "محتاج تدخل" : skipped ? "متخطي" : "لسه";
    const skipLabels = { cancelled: "ملغي", not_actionable: "مؤكد ومسدد بالكامل", no_message_needed: "مفيش رسالة مطلوبة" };
    const detail = sent ? sent.message.replace(/\n/g, " ") : flag ? flagText(flag.code, clinic.recordOf(r.appointment_id)) : skipped ? skipLabels[skipped.reason] ?? skipped.reason : "";
    return `| ${r.time_label} | ${r.patient_name ?? "—"} | ${r.service} | ${r.outstanding_egp == null ? "مش مسجل" : r.outstanding_egp} | ${status} | ${detail.replace(/\|/g, "/")} |`;
  });
  const md = [
    `# قائمة متابعة ${clinic.day} — ${clinic.clinic.name}`,
    "",
    `**ملخص الوكيل:** ${result.content}`,
    "",
    "| الوقت | المريض | الخدمة | المتبقي (ج.م) | الحالة | التفاصيل |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
    `رسائل في صندوق الصادر: \`${outboxFile}\``,
    `حالات محتاجة تدخل بشري: ${Object.keys(s.flags).length}`,
    "",
  ].join("\n");
  fs.writeFileSync(reportPath, md);
}
