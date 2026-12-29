import test from "node:test";
import assert from "node:assert/strict";
import { verifyDraft } from "../src/clinic/guard.mjs";
import { loadClinic } from "../src/clinic/records.mjs";
import { buildDraft } from "../src/clinic/messages.mjs";

const clinic = loadClinic(new URL("../data/clinic.json", import.meta.url).pathname);
const names = [...clinic.patients.values()].map((p) => p.name);
const record = clinic.recordOf("A-2031");

test("the real draft passes the guard", () => {
  const draft = buildDraft({ record, kind: "confirm_plus_payment" });
  const verdict = verifyDraft({ message: draft.text, record, allPatientNames: names });
  assert.equal(verdict.ok, true, JSON.stringify(verdict.violations));
});

test("a wrong time is refused", () => {
  const draft = buildDraft({ record, kind: "confirm_plus_payment" });
  const bad = draft.text.replace("٤:٣٠ م", "٣:٣٠ م");
  const verdict = verifyDraft({ message: bad, record, allPatientNames: names });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.violations.some((v) => v.code === "time_not_in_record"));
});

test("an invented amount is refused", () => {
  const draft = buildDraft({ record, kind: "confirm_plus_payment" });
  const bad = draft.text.replace("٩٠٠ جنيه", "١٢٠٠ جنيه");
  const verdict = verifyDraft({ message: bad, record, allPatientNames: names });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.violations.some((v) => v.code === "amount_not_in_record"));
});

test("another patient's name is refused", () => {
  const draft = buildDraft({ record, kind: "confirm_plus_payment" });
  const bad = `${draft.text} وبالمناسبة كريم عنده ميعاد كمان.`;
  const verdict = verifyDraft({ message: bad, record, allPatientNames: names });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.violations.some((v) => v.code === "other_patient_reference"));
});

test("an unknown phone number is refused", () => {
  const draft = buildDraft({ record, kind: "confirm_plus_payment" });
  const bad = `${draft.text} كلمنا على ٠١٠٠٠٠٠٠٠٠٠.`;
  const verdict = verifyDraft({ message: bad, record, allPatientNames: names });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.violations.some((v) => v.code === "phone_not_in_record"));
});

test("an unfilled placeholder is refused", () => {
  const verdict = verifyDraft({ message: "أهلاً سارة، ميعادك {time}", record, allPatientNames: names });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.violations.some((v) => v.code === "unfilled_placeholder"));
});
