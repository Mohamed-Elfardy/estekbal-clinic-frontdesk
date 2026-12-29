import { tool } from "@future-agi/omega-core";
import { verifyDraft } from "../clinic/guard.mjs";
import { buildDraft, followupKind, flagText } from "../clinic/messages.mjs";
import { blockersOf, isActionable } from "../clinic/records.mjs";

function summarize(out) {
  if (out == null) return "";
  if (typeof out !== "object") return String(out).slice(0, 80);
  if (Array.isArray(out.appointments)) return `${out.appointments.length} appointments`;
  if (out.message) return `${out.kind} · ${out.missing_fields?.length ? "missing " + out.missing_fields.join(",") : "complete"}`;
  if (out.sent === true) return `sent to ${out.to} · guard passed`;
  if (out.sent === false) return out.blocked ? `blocked: ${out.violations.map((v) => v.code).join(",")}` : out.duplicate ? "duplicate, skipped" : "not sent";
  if (out.flagged) return `flagged ${out.code}`;
  if (out.skipped) return `skipped ${out.reason}`;
  if (out.appointment) return `${out.appointment.id} · ${out.appointment.time_label} · outstanding ${out.appointment.outstanding_egp ?? "unknown"}`;
  return "";
}

/**
 * The agent's tools. Reading tools are free; the one tool that puts a message in
 * front of a patient is marked for approval, and it runs the record guard itself,
 * so no path can send a fact the record does not hold.
 */
export function createClinicTools({ clinic, state, outboxDir, allPatientNames, writeOutbox, clock = () => new Date(), log = () => {} }) {
  const listToday = tool({
    name: "list_today",
    description:
      "قائمة حجوزات النهاردة من سجلات العيادة: الوقت، الخدمة، التأكيد، المتبقي، وهل في رقم موبايل. مفيهاش أي تخمين.",
    inputSchema: {},
    annotations: { readOnly: true },
    execute: () => ({
      day: clinic.day,
      clinic: clinic.clinic.name,
      count: clinic.rows().length,
      appointments: clinic.rows(),
    }),
  });

  const getAppointment = tool({
    name: "get_appointment",
    description: "ملف الحجز كامل: المريض، الوقت، الخدمة، المبلغ المتبقي، وملاحظات الملف.",
    inputSchema: { appointment_id: "string" },
    annotations: { readOnly: true },
    execute: ({ appointment_id }) => {
      const record = clinic.recordOf(appointment_id);
      if (!record) throw new Error(`مفيش حجز بالرقم ${appointment_id} في سجلات العيادة`);
      const row = clinic.rows().find((r) => r.appointment_id === appointment_id);
      return { ...record, blockers: blockersOf(row), actionable: isActionable(row), already: state.get().sent[appointment_id] ?? null };
    },
  });

  const clinicPolicy = tool({
    name: "clinic_policy",
    description: "سياسة العيادة: مواعيد العمل، ساعات الهدوء، رسوم عدم الحضور، ومدة السداد.",
    inputSchema: {},
    annotations: { readOnly: true },
    execute: () => ({ ...clinic.policy, hours: clinic.clinic.hours, channel: clinic.policy.channel }),
  });

  const draftFollowup = tool({
    name: "draft_followup",
    description:
      "يصيغ رسالة متابعة بالعربي من حقول الحجز فقط. بيرجع كمان أي حقول ناقصة في الملف بدل ما يخترعها.",
    inputSchema: { appointment_id: "string", kind: { type: "string", enum: ["confirm_only", "confirm_plus_payment", "payment_only"] } },
    annotations: { readOnly: true },
    execute: ({ appointment_id, kind }) => {
      const record = clinic.recordOf(appointment_id);
      if (!record) throw new Error(`مفيش حجز بالرقم ${appointment_id}`);
      const expected = followupKind(record);
      const chosen = kind ?? expected;
      if (!chosen) return { appointment_id, draft: null, reason: "الحجز مؤكد ومسدد، مفيش رسالة مطلوبة" };
      const draft = buildDraft({ record, kind: chosen });
      return {
        appointment_id,
        kind: draft.kind,
        message: draft.text,
        missing_fields: draft.missing_fields,
        expected_kind: expected,
        facts_used: {
          patient: record.patient.name,
          time: record.appointment.time_label,
          service: record.appointment.service,
          doctor: record.appointment.doctor,
          outstanding_egp: record.appointment.outstanding_egp,
          phone: record.patient.phone,
        },
      };
    },
  });

  const sendFollowup = tool({
    name: "send_followup",
    description:
      "يبعت رسالة واتساب للمريض. بيحتاج موافقة الاستقبال قبل التنفيذ، وبيمر على حارس السجلات اللي بيرفض أي وقت أو مبلغ أو اسم مش موجود في ملف الحجز.",
    inputSchema: { appointment_id: "string", kind: "string", message: "string" },
    annotations: {
      risk: "high",
      approval: { mode: "always", reason: "أي رسالة بتوصل للمريض لازم الاستقبال يوافق عليها الأول." },
    },
    execute: ({ appointment_id, kind, message }) => {
      const record = clinic.recordOf(appointment_id);
      if (!record) throw new Error(`مفيش حجز بالرقم ${appointment_id}`);
      if (state.get().sent[appointment_id]) {
        return { appointment_id, sent: false, duplicate: true, reason: "اتبعتت رسالة للحجز دا النهاردة بالفعل" };
      }
      const verdict = verifyDraft({ message, record, allPatientNames });
      if (!verdict.ok) {
        state.markFlag(appointment_id, "guard_blocked", verdict.violations.map((v) => v.code).join(", "));
        return { appointment_id, sent: false, blocked: true, violations: verdict.violations };
      }
      const entry = {
        appointment_id,
        patient: record.patient.name,
        to: record.patient.phone,
        kind,
        message,
        channel: clinic.policy.channel,
        approved_by: "reception",
        sent_at: clock().toISOString(),
      };
      writeOutbox(entry);
      state.markSent(appointment_id, { kind, message, to: record.patient.phone });
      return {
        appointment_id,
        sent: true,
        to: record.patient.phone,
        guard: "passed",
        missing_fields: record.appointment.fee_egp == null ? ["fee_egp"] : [],
      };
    },
  });

  const flagForReception = tool({
    name: "flag_for_reception",
    description: "بيسجل حالة محتاجة تدخل من الاستقبال، مع سبب واضح. مش بيبعت حاجة للمريض.",
    inputSchema: { appointment_id: "string", code: "string", detail: "string" },
    execute: ({ appointment_id, code, detail }) => {
      const record = clinic.recordOf(appointment_id);
      const text = detail || flagText(code, record);
      state.markFlag(appointment_id, code, text);
      return { appointment_id, flagged: true, code, detail: text };
    },
  });

  const skipAppointment = tool({
    name: "skip_appointment",
    description: "بيسجل إن الحجز مش محتاج متابعة، مع السبب، بدل ما يسيب القرار في الدماغ.",
    inputSchema: { appointment_id: "string", reason: "string" },
    execute: ({ appointment_id, reason }) => {
      state.markSkipped(appointment_id, reason);
      return { appointment_id, skipped: true, reason };
    },
  });

  const all = { listToday, getAppointment, clinicPolicy, draftFollowup, sendFollowup, flagForReception, skipAppointment };
  // Every tool call is logged with what it returned, so a run reads like a receipt.
  for (const [key, def] of Object.entries(all)) {
    const run = def.execute;
    all[key] = {
      ...def,
      execute: async (args) => {
        try {
          const out = await run(args);
          log({ step: "tool", tool: def.name, args, summary: summarize(out) });
          return out;
        } catch (error) {
          log({ step: "tool", tool: def.name, args, error: String(error?.message ?? error) });
          throw error;
        }
      },
    };
  }
  return all;
}
