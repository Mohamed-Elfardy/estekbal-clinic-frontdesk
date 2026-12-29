import { formatClock12, formatMoney, toArabicDigits } from "./time.mjs";

/**
 * Arabic message templates. Every value comes from the appointment's record;
 * nothing here formats a number the record does not hold.
 */
export function buildDraft({ record, kind }) {
  const { appointment, patient, clinic } = record;
  if (!patient) throw new Error("لا يمكن صياغة رسالة بدون ملف المريض");
  const name = patient.first_name;
  const time = formatClock12(appointment.time);
  const head = `أهلاً ${name}،`;

  if (kind === "confirm_plus_payment") {
    return {
      kind,
      missing_fields: [],
      text:
        `${head} بنفكّرك بميعادك في ${clinic.name} النهاردة الساعة ${time} — ${appointment.service} مع ${appointment.doctor}. ` +
        `المتبقي على الحجز ${formatMoney(appointment.outstanding_egp)}، ينفع تسدده في الاستقبال. ` +
        `لو محتاج تغيّر الميعاد ردّ علينا هنا.`,
    };
  }
  if (kind === "confirm_only") {
    const missing = appointment.fee_egp == null ? ["fee_egp"] : [];
    const feeLine = missing.length ? "" : ` المتبقي على الحجز ${formatMoney(appointment.outstanding_egp)}.`;
    return {
      kind,
      missing_fields: missing,
      text:
        `${head} بنفكّرك بميعادك في ${clinic.name} النهاردة الساعة ${time} — ${appointment.service} مع ${appointment.doctor}.` +
        `${feeLine} لو محتاج تغيّر الميعاد ردّ علينا هنا.`,
    };
  }
  if (kind === "payment_only") {
    return {
      kind,
      missing_fields: [],
      text:
        `${head} ميعادك النهاردة الساعة ${time} مؤكد مع ${appointment.doctor}. ` +
        `فاضل ${formatMoney(appointment.outstanding_egp)} من حساب ${appointment.service}. ` +
        `ينفع تسددها في الاستقبال قبل الجلسة. شكراً ليك.`,
    };
  }
  throw new Error(`نوع رسالة غير معروف: ${kind}`);
}

/** Which follow-up the record actually calls for. */
export function followupKind(record) {
  const { appointment } = record;
  const outstanding = appointment.outstanding_egp ?? 0;
  if (!appointment.confirmed && outstanding > 0) return "confirm_plus_payment";
  if (!appointment.confirmed) return "confirm_only";
  if (outstanding > 0) return "payment_only";
  return null;
}

export function flagText(code, record) {
  const name = record?.patient?.name ?? record?.appointment?.id ?? "";
  const time = record?.appointment?.time_label ?? "";
  const map = {
    phone_missing: `مفيش رقم موبايل في ملف ${name} (حجز ${record?.appointment?.id}). محتاج نكمّل الرقم قبل أي رسالة.`,
    opted_out: `${name} طلب عدم استقبال رسائل واتساب (حجز ${record?.appointment?.id} الساعة ${time}). يحتاج تليفون من الاستقبال.`,
    fee_missing: `سعر الخدمة مش مسجل في حجز ${record?.appointment?.id} (${name}). الرسالة اتبعتت من غير مبلغ.`,
    cancelled: `الحجز ${record?.appointment?.id} ملغي، مش هنبعت تذكير.`,
    record_unreadable: `ملف الحجز ${record?.appointment?.id} مش مقروء أو المريض مش موجود في السجلات. محتاج مراجعة يدوية.`,
    not_actionable: `حجز ${record?.appointment?.id} مؤكد ومسدد بالكامل، مفيش متابعة مطلوبة.`,
    approval_rejected: `الاستقبال رفض إرسال رسالة حجز ${record?.appointment?.id}، اتسجل للمراجعة اليدوية.`,
    guard_blocked: `الرسالة اترفضت من حارس السجلات في حجز ${record?.appointment?.id}، محتاجة مراجعة يدوية.`,
  };
  return map[code] ?? `متابعة يدوية مطلوبة لحجز ${record?.appointment?.id}: ${code}`;
}

export function summaryText({ sent, flagged, skipped, day }) {
  return (
    `خلصت قائمة ${toArabicDigits(day)}: ` +
    `${toArabicDigits(sent)} ${sent === 1 ? "رسالة اتبعتت" : "رسائل اتبعتت"} بعد موافقة الاستقبال، ` +
    `${toArabicDigits(flagged)} حالة محتاجة تدخل بشري، ` +
    `${toArabicDigits(skipped)} حجز مش محتاج متابعة.`
  );
}
