# Future AGI Hacks — submission draft (not submitted)

**Project:** استقبال / Estekbal — an Arabic-first clinic front desk agent
**Entrant:** Mohamed Elfardy (solo)
**Problem statement:** 01 · Real business problems
**Track:** 01 · Best agent for a real job (Omega)

## One line

Estekbal takes the clinic's morning follow-up list and finishes it: it confirms today's unconfirmed appointments, chases the outstanding balances, and stops at every point that needs a human — without ever writing a time, a name or an amount that is not in the clinic's own record.

## The problem

A small private clinic in Cairo runs its day on WhatsApp. Every morning the receptionist works the same list by hand: who has not confirmed, who still owes money, who must not be messaged, and which files are simply incomplete. It takes an hour or more, it is done late on busy days, and it is the first task that gets dropped. A missed confirmation is an empty chair; an un-chased balance is money that never arrives.

## What the agent does

1. Reads today's list from the clinic records (`list_today`).
2. Opens one appointment at a time and decides: confirm, chase payment, flag, or skip (`get_appointment`).
3. Drafts the Arabic message from record fields only (`draft_followup`).
4. Sends it only after the receptionist approves, and only if the record guard passes (`send_followup`).
5. Records what is missing instead of filling it (`flag_for_reception`).
6. Ends with a summary and a written report of the day.

**The track's test:** a new task live (point `--data` at a clinic file it has never seen) and a stop halfway (`--crash-after 2`). It resumes from where it died, sends nothing twice, and still finishes the list. Both are in the eval suite.

## How it avoids hallucinating (submission paragraph)

Estekbal never formats a fact it did not read. Times, amounts, names and phone numbers reach the message only through tools that read the appointment record, and every outgoing message is re-checked against that same record by a deterministic guard that runs inside the send tool, after human approval. The guard normalizes Arabic-Indic digits and 12/24-hour forms, then refuses any time that is not the appointment's time, any amount that is not the fee, the paid amount, the outstanding balance or the clinic's own no-show fee, any phone number that is not the patient's or the clinic's, and any other patient's name. A violation means the message is not sent and the appointment goes on the reception list instead. Missing data is never filled: a record with no phone produces a flag, not a message, and a record with no price produces a confirmation with no amount plus a flag for reception. The eval suite runs a deliberately tampering planner that tries to send a wrong time, an invented amount and another patient's name; all three are blocked, and the eval fails if any of them reaches the outbox.

## Stack

- Node.js 22, TypeScript-flavoured ESM JavaScript
- **Future AGI Omega** (`@future-agi/omega-core`): the agent runtime — tools, approval policy, run receipts, tracing hooks
- **Future AGI traceAI / Omega trace export**: one trace per run, one span per model turn and tool call
- **Future AGI Agent Learning Kit evals** (local checks) plus a purpose-built eval harness: 10 cases, mean score 1.00
- No model API key required; `AGENT_MODEL` swaps in any vendor model over the same tools and the same guard

## Links

- Repo: https://github.com/Mohamed-Elfardy/estekbal-clinic-frontdesk
- Demo video (2:16): https://drive.google.com/file/d/13q3nKMEpZ-VUc0vSjM1_HPsBoupL2duM/view
- Trace screenshot: _pending_
- Eval screenshot: _pending_ (`evals/report.md`)

## Tracing, honestly

Tracing is wired end to end: with `FI_API_KEY` and `FI_SECRET_KEY` set, Omega attaches the Future AGI exporter itself and each run becomes one trace with a span per model turn and tool call. On 29 December the hosted Future AGI dashboard was unreachable from both the build machine and the entrant's phone (`ERR_EMPTY_RESPONSE`), so no hosted trace screenshot exists for this entry. The run receipts in the demo carry the trace id each run produced.

## Fair play

The repository was created on 29 December 2026 for this hackathon. Nothing in it was built before 15 December. The clinic data is synthetic; the WhatsApp send is written to `outbox/<day>.jsonl`, which is the payload a WhatsApp Business API call would carry.
