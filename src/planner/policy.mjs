import { functionModel, toolOutputs } from "@future-agi/omega-core/testing";
import { summaryText } from "../clinic/messages.mjs";

/**
 * The planner that runs with no model key.
 *
 * It is a real planner, not a recording: it reads the clinic's records through the
 * tools, decides one action at a time, and recovers its own place from the tool
 * results already in the run, so a stopped run picks up where it left off.
 * Setting AGENT_MODEL + a provider key swaps in a language model over the same
 * tools and the same guard (see README, "Running with a model").
 */
export function createPolicyPlanner({ state, log = () => {} }) {
  const attempts = new Map();
  const bump = (id) => {
    const n = (attempts.get(id) ?? 0) + 1;
    attempts.set(id, n);
    return n;
  };
  return functionModel({
    id: "clinic-policy",
    respond(request) {
      const outs = toolOutputs(request);
      if (process.env.PLANNER_DEBUG) {
        console.error("TURN", JSON.stringify(outs.map((o) => [o.name, o.output?.appointment_id ?? o.output?.appointment?.id ?? (o.output?.sent === undefined ? undefined : "sent=" + o.output.sent)])));
      }
      const named = (n) => outs.filter((o) => o.name === n);
      const lastOf = (n) => named(n).at(-1);

      const list = lastOf("list_today")?.output;
      if (!list) {
        log({ step: "plan", thought: "أبدأ بقائمة حجوزات النهاردة من السجلات." });
        return call("list_today", {});
      }

      const rows = list.appointments ?? [];
      const lastSend = lastOf("send_followup");
      const sendOut = lastSend?.output ?? null;

      // A send that went out but left a gap in the record (no price on file):
      // record the gap for reception before moving on.
      if (sendOut?.sent && (sendOut.missing_fields ?? []).includes("fee_egp")) {
        const id = sendOut.appointment_id;
        if (state.get().flags[id]?.code !== "fee_missing") {
          log({ step: "plan", thought: `${id}: السعر مش مسجل، هسجّلها للاستقبال بدل ما أخترع مبلغ.` });
          return call("flag_for_reception", { appointment_id: id, code: "fee_missing", detail: "" });
        }
      }

      // A send that a human refused, or that the guard blocked: hand it to reception.
      if (sendOut && !sendOut.sent && !sendOut.duplicate) {
        const id =
          sendOut.appointment_id ??
          named("draft_followup").at(-1)?.output?.appointment_id ??
          named("get_appointment").at(-1)?.output?.appointment?.id;
        const code = sendOut.blocked ? "guard_blocked" : "approval_rejected";
        const detail = sendOut.blocked
          ? sendOut.violations.map((v) => v.detail).join(" | ")
          : "الاستقبال رفض الرسالة، محتاجة مراجعة يدوية";
        if (state.get().flags[id]?.code !== code) {
          log({ step: "plan", thought: `${id}: الرسالة مرفوضة (${code})، هسجّلها للاستقبال.` });
          return call("flag_for_reception", { appointment_id: id, code, detail });
        }
      }

      const persisted = state.get();
      const done = new Set([
        ...Object.keys(persisted.sent ?? {}),
        ...Object.keys(persisted.flags ?? {}),
        ...Object.keys(persisted.skipped ?? {}),
        ...named("send_followup").filter((o) => o.output?.sent || o.output?.duplicate).map((o) => o.output.appointment_id),
        ...named("flag_for_reception").map((o) => o.output?.appointment_id).filter(Boolean),
        ...named("skip_appointment").map((o) => o.output?.appointment_id).filter(Boolean),
      ]);

      const current = rows.find((r) => !done.has(r.appointment_id));
      if (!current) {
        const s = state.get();
        const answer = summaryText({
          day: state.day ?? list.day,
          sent: Object.keys(s.sent).length,
          flagged: Object.keys(s.flags).length,
          skipped: Object.keys(s.skipped).length,
        });
        log({ step: "plan", thought: answer });
        return answer;
      }

      // A runaway guard: the planner must never spin on one appointment.
      if (outs.length > 80) {
        const s0 = state.get();
        log({ step: "plan", thought: "وصلت لحد المحاولات، هقفل وأسيب الباقي للاستقبال." });
        return summaryText({ day: state.day ?? list.day, sent: Object.keys(s0.sent).length, flagged: Object.keys(s0.flags).length, skipped: Object.keys(s0.skipped).length });
      }

      const id = current.appointment_id;
      const rec = lastOf("get_appointment")?.output;
      if (!rec || rec.appointment?.id !== id) {
        if (bump(id) > 2) {
          log({ step: "plan", thought: `${id}: الملف مش مقروء، هسجّله للاستقبال بدل ما أكرر.` });
          return call("flag_for_reception", { appointment_id: id, code: "record_unreadable", detail: "" });
        }
        log({ step: "plan", thought: `${id}: أفتح ملف الحجز قبل أي قرار.` });
        return call("get_appointment", { appointment_id: id });
      }

      if (rec.appointment.status === "cancelled") {
        log({ step: "plan", thought: `${id}: الحجز ملغي، مش هبعت تذكير.` });
        return call("skip_appointment", { appointment_id: id, reason: "cancelled" });
      }
      if (!rec.patient) {
        log({ step: "plan", thought: `${id}: المريض مش موجود في السجلات، مش هخمّن مين هو.` });
        return call("flag_for_reception", { appointment_id: id, code: "record_unreadable", detail: "" });
      }
      if (!rec.patient.phone) {
        log({ step: "plan", thought: `${id}: مفيش رقم موبايل في الملف، محتاج تدخل الاستقبال.` });
        return call("flag_for_reception", { appointment_id: id, code: "phone_missing", detail: "" });
      }
      if (rec.patient.opted_out) {
        log({ step: "plan", thought: `${id}: المريض طالب عدم المراسلة، محتاج تليفون بشري.` });
        return call("flag_for_reception", { appointment_id: id, code: "opted_out", detail: "" });
      }
      if (rec.actionable === false) {
        log({ step: "plan", thought: `${id}: مؤكد ومسدد، مش محتاج متابعة.` });
        return call("skip_appointment", { appointment_id: id, reason: "not_actionable" });
      }

      const draft = named("draft_followup").map((o) => o.output).filter((o) => o?.appointment_id === id).at(-1);
      if (!draft) {
        const outstanding = rec.appointment.outstanding_egp ?? 0;
        const kind = !rec.appointment.confirmed
          ? outstanding > 0
            ? "confirm_plus_payment"
            : "confirm_only"
          : "payment_only";
        log({ step: "plan", thought: `${id}: هصيغ رسالة (${kind}) من حقول الحجز بس.` });
        return call("draft_followup", { appointment_id: id, kind });
      }
      if (!draft.message) {
        log({ step: "plan", thought: `${id}: مفيش رسالة مطلوبة.` });
        return call("skip_appointment", { appointment_id: id, reason: "no_message_needed" });
      }

      log({ step: "plan", thought: `${id}: الرسالة جاهزة، هستنى موافقة الاستقبال قبل الإرسال.` });
      return call("send_followup", { appointment_id: id, kind: draft.kind, message: draft.message });
    },
  });
}

function call(name, args) {
  return { toolCalls: [{ id: `c-${name}-${Math.random().toString(36).slice(2, 8)}`, name, arguments: args }] };
}
