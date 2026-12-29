// Time and number helpers. The clinic writes Arabic-Indic digits; the guard compares
// normalized values, so every rendering here must round-trip through normalizeDigits().
const AR_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];

export function toArabicDigits(value) {
  return String(value).replace(/\d/g, (d) => AR_DIGITS[Number(d)]);
}

export function normalizeDigits(text) {
  return String(text ?? "")
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
}

export function parseClock(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return { h, m: min, minutes: h * 60 + min };
}

/** 16:30 -> "٤:٣٠ م" */
export function formatClock12(hhmm) {
  const t = parseClock(hhmm);
  if (!t) return String(hhmm ?? "");
  const suffix = t.h < 12 ? "ص" : "م";
  const h12 = t.h % 12 === 0 ? 12 : t.h % 12;
  return `${toArabicDigits(h12)}:${toArabicDigits(String(t.m).padStart(2, "0"))} ${suffix}`;
}

export function formatMoney(amount) {
  return `${toArabicDigits(Number(amount).toLocaleString("en-US"))} جنيه`;
}

/** Every rendering of a clock time the guard should accept for a record value. */
export function clockVariants(hhmm) {
  const t = parseClock(hhmm);
  if (!t) return [];
  const h12 = t.h % 12 === 0 ? 12 : t.h % 12;
  const mm = String(t.m).padStart(2, "0");
  return [
    `${String(t.h).padStart(2, "0")}:${mm}`,
    `${t.h}:${mm}`,
    `${h12}:${mm}`,
    `${toArabicDigits(h12)}:${toArabicDigits(mm)}`,
  ];
}
