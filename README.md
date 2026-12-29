# استقبال — Estekbal

**An Arabic-first clinic front desk agent that finishes the day's follow-up list: it confirms the appointments nobody confirmed, chases the balances nobody chased, and asks the receptionist before anything reaches a patient.**

Built for **Future AGI Hacks** — track **01 · Best agent for a real job**, problem **01 · Real business problems**.

- Stack: TypeScript on Node 22, **Future AGI Omega** (`@future-agi/omega-core`) as the agent runtime, **Future AGI traceAI** tracing, **Future AGI Agent Learning Kit** evals.
- Runs with **no model API key** (`npm run demo`), or with any vendor model (`AGENT_MODEL=openai:gpt-4o-mini`).
- The whole job is one boring list, done end to end, on the clinic's own records.

---

## 1. The job, and why it costs money

A small private clinic in Cairo runs on WhatsApp. Every morning the receptionist opens today's list and works it by hand:

- who has not confirmed today's appointment,
- who still owes money from an earlier visit,
- who must **not** be messaged (asked us to stop, or the file has no number),
- and which records are simply incomplete.

It is 60–90 minutes of copy-paste, done late, done unevenly, and it is the first thing that gets dropped on a busy day. A missed confirmation is an empty chair; an un-chased balance is money that never arrives.

The agent does that list, in order, and stops only at the points that genuinely need a person.

## 2. What it does, in one run

```
npm run demo
```

1. `list_today` — reads today's appointments from `data/clinic.json`.
2. `get_appointment` — opens one record at a time: patient, time, service, doctor, fee, paid, outstanding, and the file's own notes.
3. Decides one action per appointment, and records the decision:
   - needs confirming and/or owes money → `draft_followup`
   - record missing a phone, or the patient opted out → `flag_for_reception`
   - already confirmed and fully paid, or cancelled → `skip_appointment`
4. `draft_followup` writes the Arabic message **from record fields only**.
5. `send_followup` is approval-gated: the receptionist sees the exact words, says yes or no, and only then does it leave. The tool re-runs the record guard itself.
6. When a record is incomplete (no phone, no price), the agent says what is missing instead of filling the gap, and the gap lands in the reception list.
7. Ends with a summary and writes `reports/<day>.md`.

Everything it did is on disk (`outbox/<day>.jsonl`, `.state/<day>.json`), which is what makes the run resumable.

### The track's own test

> Judges give it a new task live, then stop it halfway. It still finishes the job.

- **New task, same agent:** point `--data` at a clinic file you have never seen. Nothing about the appointments is hard-coded; every value comes from the record it reads.
- **Stop it halfway:** `npm run demo -- --crash-after 2` kills the run after the second message. Run `npm run demo` again and it continues from the third, with **no duplicate messages** — sends are idempotent per appointment per day.

## 3. How it avoids hallucinating

Three layers, and the last one does not trust the first two:

1. **Records-only tools.** The agent cannot compute a time or an amount. It can only read them (`list_today`, `get_appointment`, `clinic_policy`) or ask a template to render them (`draft_followup`). There is no tool that takes "a message the model made up" as a fact.
2. **Templates, not prose.** Arabic messages are built by slotting record fields into a fixed template. Missing field → the sentence is left out, and the gap is reported.
3. **The record guard** (`src/clinic/guard.mjs`) runs on every send, inside the send tool, after approval:
   - every clock time in the text must match the appointment's time (Arabic-Indic digits and 12/24-hour forms are normalized first);
   - every amount followed by "جنيه" must be the fee, the paid amount, the outstanding balance, or the clinic's own no-show fee;
   - every phone number must be the patient's or the clinic's;
   - the message must address this patient, and must not contain **any other patient's name** (cross-patient leakage is blocked);
   - an unfilled `{placeholder}` is a refusal.
   A violation means the message is **not sent**; it is recorded as `guard_blocked` for reception instead.

`npm run evals` includes an adversarial case where the planner is scripted to send a wrong time and an invented amount. The guard blocks both, and the eval fails if it ever lets them through.

> One paragraph for the judges: *Estekbal never formats a fact it did not read. Times, amounts, names and numbers come from the appointment record through tools, and every outgoing message is re-checked against that same record by a deterministic guard that runs inside the send tool, after human approval — so a model that invents a 3:30 PM slot or a 1,200 EGP balance produces a refused send and a reception flag, not a message to a patient. Missing data is never filled: the agent reports the missing field instead.*

## 4. Human in the loop

- `send_followup` is annotated `approval: { mode: "always" }`, so the runtime refuses to run it without a decision.
- `--reviewer cli` shows the message in the terminal and waits for a real `y`/`N` (this is what the demo video uses).
- `--reviewer auto` approves automatically (tests, CI).
- `--reviewer reject` refuses everything, which the agent must survive: it flags the appointment for manual handling and keeps going.

## 5. Future AGI, actually used

| What | Where |
| --- | --- |
| Agent runtime (tools, approvals, run receipts, tracing hooks) | `@future-agi/omega-core` |
| Tracing of every run: agent span + one span per model turn and tool call | `FI_API_KEY` + `FI_SECRET_KEY` in `.env`; Omega attaches the exporter itself, no code |
| Evals on a small test set, run locally | `npm run evals` → `evals/report.md` (11 cases, mean score 1.00) |
| Two things fixed because an eval showed them | `docs/eval-fix.md` |

### The eval set

| # | Case | What it proves |
| --- | --- | --- |
| 1 | works the whole list on the seeded day | the job gets finished |
| 2 | works a clinic file it has never seen | nothing is hard-coded |
| 3 | survives a messy clinic file | a missing patient record, a string price and a no-show do not crash it or make it guess |
| 4 | every message is grounded in its own record | no invented facts in what actually went out |
| 5 | guard blocks an invented time | a model cannot move an appointment |
| 6 | guard blocks an invented amount | a model cannot invent a balance |
| 7 | guard blocks another patient's name | no cross-patient leakage |
| 8 | missing data is reported, never filled | the agent asks instead of guessing |
| 9 | a second run sends nothing twice | idempotent |
| 10 | a run killed halfway resumes to the same result | the track's own test |
| 11 | survives a receptionist who refuses everything | a human "no" is handled, not looped |

Cases 5–7 run a **tampering planner**: a model deliberately scripted to send a wrong time, an invented amount, and another patient's name. The eval fails if any of them reaches the outbox.

![Eval run: 11 cases, 11 passed, mean score 1.00](docs/evals.png)

Tracing is wired end to end: with both keys set, Omega attaches the Future AGI exporter itself and every run lands in the Observe view as one trace with a span per model turn and tool call. On 29 December the hosted Future AGI dashboard was unreachable from both the build machine and the user's phone (`ERR_EMPTY_RESPONSE`), so the trace screenshots in this submission come from the run receipts (`traceId` per run) rather than from the hosted view. Setting the two keys is the only step left to see the same runs in Future AGI.

Screenshots of the traces and the eval run are in `docs/`.

## 6. Quickstart

**Judges, one minute:** `npm install && npm run demo` prints the whole list being worked, then `npm run evals` prints the table above. Both need Node 22.18+ and no API key. To test it on your own data, copy `data/clinic.json`, change the appointments, and run `npm run demo -- --data your-clinic.json`.

```bash
# Node 22.18 or newer
npm install
npm run demo            # one full run, no model key needed
npm test                # unit + scenario tests
npm run evals           # the eval table, writes evals/report.md
```

Optional: real tracing in your own Future AGI workspace

```bash
cp .env.example .env    # FI_API_KEY, FI_SECRET_KEY
npm run demo
```

Optional: a language model instead of the built-in planner

```bash
AGENT_MODEL=openai:gpt-4o-mini OPENAI_API_KEY=sk-... npm run demo
```

The model gets the same tools and the same guard. Nothing it says can bypass the guard, because the guard lives in the tool, not in the prompt.

## 7. Project layout

```
src/clinic/records.mjs   the clinic's records: strict lookups, no guessing
src/clinic/guard.mjs     the record guard (times, amounts, phones, names)
src/clinic/messages.mjs  Arabic templates + flags + summary
src/clinic/state.mjs     per-day state: what was sent, flagged, skipped
src/tools/index.mjs      the seven tools, one of them approval-gated
src/planner/policy.mjs   the keyless planner (function-driven model)
src/agent.mjs            agent spec, run, report
src/run.mjs              CLI
data/clinic.json         a synthetic clinic day, with the awkward cases left in
evals/run-evals.mjs      the eval suite and its adversarial cases
tests/                   unit and scenario tests
```

## 8. What is real, what is simulated

- **Real:** the records, the decisions, the guard, the approval gate, the resume, the evals, the tracing.
- **Simulated:** the WhatsApp send. `send_followup` appends to `outbox/<day>.jsonl`, which is exactly the payload a WhatsApp Business API call would carry. No message leaves the machine in this demo, and the clinic data is synthetic.

## 9. Limits, honestly

- One job, one day, one clinic file. That is the point of the track, but it is not a product.
- The keyless planner is deterministic: it decides by record facts, not by language understanding. It is the floor, not the ceiling; `AGENT_MODEL` swaps in a model for the cases a rule cannot see.
- The guard checks facts, not tone. A message can be grammatically wrong and still pass.
- No reply handling yet: patient replies are not read back into the record.
