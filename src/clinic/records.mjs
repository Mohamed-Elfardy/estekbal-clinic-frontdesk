import fs from "node:fs";
import { parseClock, formatClock12, formatMoney } from "./time.mjs";

/**
 * The clinic's own records are the only source of truth for this agent.
 * Nothing here guesses: a missing field stays null, and an unknown id throws.
 */
export function loadClinic(path) {
  const raw = JSON.parse(fs.readFileSync(path, "utf8"));
  return makeClinic(raw);
}

export function makeClinic(raw) {
  const clinic = raw.clinic;
  const policy = raw.policy;
  const patients = new Map(raw.patients.map((p) => [p.id, p]));
  const appointments = new Map(raw.appointments.map((a) => [a.id, a]));

  const patientOf = (apt) => patients.get(apt.patient_id) ?? null;

  function outstandingOf(apt) {
    if (apt.fee_egp == null) return null; // unknown price: never invented
    return Math.max(0, Number(apt.fee_egp) - Number(apt.paid_egp ?? 0));
  }

  /** Facts only. The planner decides what to do with them. */
  function rows() {
    return [...appointments.values()]
      .sort((a, b) => (parseClock(a.time)?.minutes ?? 0) - (parseClock(b.time)?.minutes ?? 0))
      .map((apt) => {
        const p = patientOf(apt);
        return {
          appointment_id: apt.id,
          patient_id: apt.patient_id,
          patient_name: p?.name ?? null,
          time: apt.time,
          time_label: formatClock12(apt.time),
          service: apt.service,
          doctor: apt.doctor,
          status: apt.status,
          confirmed: apt.confirmed === true,
          fee_egp: apt.fee_egp,
          paid_egp: apt.paid_egp ?? 0,
          outstanding_egp: outstandingOf(apt),
          phone_on_file: Boolean(p?.phone),
          opted_out: p?.opted_out === true,
        };
      });
  }

  /** The full record a draft may use, or null when the id is unknown. */
  function recordOf(appointmentId) {
    const apt = appointments.get(appointmentId);
    if (!apt) return null;
    const p = patientOf(apt);
    return {
      appointment: {
        id: apt.id,
        time: apt.time,
        time_label: formatClock12(apt.time),
        service: apt.service,
        doctor: apt.doctor,
        status: apt.status,
        confirmed: apt.confirmed === true,
        fee_egp: apt.fee_egp,
        paid_egp: apt.paid_egp ?? 0,
        outstanding_egp: outstandingOf(apt),
        outstanding_label: outstandingOf(apt) == null ? null : formatMoney(outstandingOf(apt)),
      },
      patient: p
        ? { id: p.id, name: p.name, first_name: p.name.split(" ")[0], phone: p.phone ?? null, channel: p.channel ?? null, opted_out: p.opted_out === true, notes: p.notes ?? "" }
        : null,
      clinic: { name: clinic.name, phone: clinic.phone, address: clinic.address, hours: clinic.hours },
      policy,
    };
  }

  function patientName(patientId) {
    return patients.get(patientId)?.name ?? null;
  }

  return { raw, clinic, policy, day: raw.day, patients, appointments, rows, recordOf, patientName, outstandingOf };
}

/** Why this appointment cannot be worked automatically, in the planner's vocabulary. */
export function blockersOf(row) {
  const out = [];
  if (row.status === "cancelled") out.push("cancelled");
  if (!row.phone_on_file) out.push("phone_missing");
  if (row.opted_out) out.push("opted_out");
  if (row.fee_egp == null) out.push("fee_missing");
  return out;
}

export function isActionable(row) {
  if (row.status !== "booked") return false;
  return !row.confirmed || (row.outstanding_egp ?? 0) > 0;
}
