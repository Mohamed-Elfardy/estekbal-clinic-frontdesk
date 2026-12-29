# Two bugs the evals caught before a patient saw them

Both were found by running the suite, not by reading the code. Both were fixed, and the cases that caught them are in `evals/run-evals.mjs`.

## 1. A killed run sent one patient the same message twice

**The case:** `a run killed halfway resumes to the same result`.

The first version wrote the message to `outbox/<day>.jsonl` and *then* recorded it in `.state/<day>.json`. Kill the process between those two writes and the run resumes believing the message was never sent. The eval run showed 4 outbox lines where the whole run produces 3 — patient A-2035 would have received the same reminder twice.

**The fix:** the outbox writer now keeps a set of appointment ids it has already written for the day and refuses to write a second line for the same appointment, and the state commit happens in the same step. Sends are idempotent per appointment per day, whatever order the crash lands in.

```
before:  outbox=4  state.sent=3   (duplicate message)
after:   outbox=3  state.sent=3   (resume lands on the same result as an uninterrupted run)
```

## 2. A refused approval sent the agent into a loop

**The case:** `survives a receptionist who refuses everything`.

When a human refuses `send_followup`, the runtime refuses the call before the tool runs, so the refusal carries no `appointment_id`. The planner could not match the refusal to an appointment, flagged `undefined`, and asked to send the same message again. With `maxTurns` at 120 the run died with `OMEGA_FINAL_RESPONSE_REQUIRED` instead of finishing the list.

**The fix:** the planner resolves the appointment from the draft it just produced, records the refusal as a reception flag, and takes its "already handled" set from the persisted state (sent + flagged + skipped) rather than from the tool results alone.

```
before:  OmegaFinalResponseRequiredError at turn 121
after:   run completes · sent=0 · flagged=5 · every refusal is on the reception list
```

That second one is the case the judges' "stop it halfway" test actually probes: the run must end with a truthful summary even when a human says no.

## 3. A messy clinic file made the planner spin

**The case:** `survives a messy clinic file`.

Handed a file where one appointment points at a patient that does not exist, the planner asked for that record, got an error back, and asked again: the tool error carries no appointment id, so the agent could not tell that the record it wanted was unreadable. The run had to be killed at the turn cap.

**The fix:** the planner now counts attempts per appointment, treats an unreadable record as a reception flag (`record_unreadable`), and has a hard stop that closes the run with an honest summary instead of looping. The same file also carries a price stored as text and a 9:05 start time; both are read as they are, not "corrected".
