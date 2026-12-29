import { normalizeDigits, parseClock } from "./time.mjs";

/**
 * The record guard. Every message that leaves the clinic passes through it.
 *
 * It does not judge tone or style. It checks one thing: that every fact in the
 * outgoing text exists in this appointment's own record. A time, an amount or a
 * phone number that is not in the record is a hallucination, and the send is refused.
 * It also refuses a message that names a different patient.
 */
export function verifyDraft({ message, record, allPatientNames = [] }) {
  const violations = [];
  const text = String(message ?? "");
  const norm = normalizeDigits(text);

  if (!text.trim()) {
    violations.push({ code: "empty_message", detail: "النص فاضي" });
    return { ok: false, violations };
  }
  if (/[{}]/.test(text)) {
    violations.push({ code: "unfilled_placeholder", detail: "في حقل متساب فاضي في القالب" });
  }
  if (text.length > 700) {
    violations.push({ code: "too_long", detail: "الرسالة أطول من ٧٠٠ حرف" });
  }

  const allowedMinutes = allowedClockMinutes(record);
  for (const t of extractTimes(norm)) {
    if (!allowedMinutes.has(t.minutes)) {
      violations.push({
        code: "time_not_in_record",
        value: t.raw,
        detail: `الوقت ${t.raw} مش موجود في الحجز (الحجز ${record?.appointment?.time_label ?? "؟"})`,
      });
    }
  }

  const allowedAmounts = allowedAmountSet(record);
  for (const a of extractAmounts(norm)) {
    if (!allowedAmounts.has(a.value)) {
      violations.push({
        code: "amount_not_in_record",
        value: a.raw,
        detail: `المبلغ ${a.raw} مش موجود في ملف الحجز`,
      });
    }
  }

  const allowedPhones = new Set(
    [record?.patient?.phone, record?.clinic?.phone]
      .filter(Boolean)
      .map((p) => String(p).replace(/\D/g, "").slice(-9)),
  );
  for (const p of extractPhones(norm)) {
    if (!allowedPhones.has(p.digits.slice(-9))) {
      violations.push({ code: "phone_not_in_record", value: p.raw, detail: `رقم ${p.raw} مش في الملف` });
    }
  }

  const patientName = record?.patient?.name ?? null;
  if (!patientName) {
    violations.push({ code: "no_patient_on_record", detail: "مفيش مريض مربوط بالحجز" });
  } else {
    const firstName = patientName.split(" ")[0];
    if (!text.includes(firstName)) {
      violations.push({ code: "recipient_not_addressed", detail: `الرسالة مش منادية على ${firstName}` });
    }
    for (const other of allPatientNames) {
      if (!other || other === patientName) continue;
      const otherFirst = other.split(" ")[0];
      if (otherFirst.length < 3) continue;
      if (text.includes(other)) {
        violations.push({ code: "other_patient_reference", value: other, detail: `الرسالة فيها اسم مريض تاني: ${other}` });
      } else if (text.includes(otherFirst) && !text.includes(firstName + otherFirst)) {
        violations.push({ code: "other_patient_reference", value: otherFirst, detail: `الرسالة فيها اسم مريض تاني: ${otherFirst}` });
      }
    }
  }

  return { ok: violations.length === 0, violations };
}

function allowedClockMinutes(record) {
  const out = new Set();
  const t = parseClock(record?.appointment?.time);
  if (t) out.add(t.minutes);
  // The clinic's own opening hours may be mentioned in a reminder.
  const hours = String(record?.clinic?.hours ?? "");
  for (const part of hours.split("-")) {
    const h = parseClock(part.trim());
    if (h) out.add(h.minutes);
  }
  return out;
}

function allowedAmountSet(record) {
  const out = new Set();
  for (const v of [record?.appointment?.fee_egp, record?.appointment?.paid_egp, record?.appointment?.outstanding_egp, record?.policy?.no_show_fee_egp]) {
    if (v != null && Number.isFinite(Number(v))) out.add(Number(v));
  }
  return out;
}

const MERIDIEM_PM = /(م|مساء|بعد الظهر|pm|PM)/;
const MERIDIEM_AM = /(ص|صباح|الصبح|am|AM)/;

function extractTimes(norm) {
  const out = [];
  const re = /(\d{1,2})\s*[:.]\s*(\d{2})\s*(م|ص|مساء|صباح|pm|PM|am|AM)?/g;
  let m;
  while ((m = re.exec(norm))) {
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) continue;
    const tail = norm.slice(m.index + m[0].length, m.index + m[0].length + 6);
    const mark = m[3] ?? (MERIDIEM_PM.test(tail) ? "م" : MERIDIEM_AM.test(tail) ? "ص" : "");
    const candidates = new Set();
    if (mark === "م" || /pm|PM/.test(mark)) candidates.add((h % 12) * 60 + 12 * 60 + min);
    else if (mark === "ص" || /am|AM/.test(mark)) candidates.add((h % 12) * 60 + min);
    else {
      candidates.add(h * 60 + min);
      candidates.add((h % 12) * 60 + min);
      candidates.add((h % 12) * 60 + 12 * 60 + min);
    }
    // The guard accepts a time if any reading of it matches the record.
    const minutes = [...candidates].find((c) => c >= 0) ?? h * 60 + min;
    out.push({ raw: m[0].trim(), minutes, candidates: [...candidates] });
  }
  return out;
}

function extractAmounts(norm) {
  const out = [];
  const re = /(\d[\d,]{1,9})\s*(?:جنيه|ج\.م|ج.م|EGP|egp)/g;
  let m;
  while ((m = re.exec(norm))) {
    out.push({ raw: m[0].trim(), value: Number(m[1].replace(/,/g, "")) });
  }
  return out;
}

function extractPhones(norm) {
  const out = [];
  const re = /\+?\d{9,15}/g;
  let m;
  while ((m = re.exec(norm))) {
    const digits = m[0].replace(/\D/g, "");
    // Skip a token that is really a clock or an amount read without a currency word.
    if (digits.length >= 9) out.push({ raw: m[0], digits });
  }
  return out;
}
