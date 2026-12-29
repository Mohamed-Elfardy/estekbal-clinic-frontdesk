# Eval run — 10 cases, 10 passed, mean score 1

Run: 2026-12-29T14:03:54.614Z · agent: estekbal-front-desk · planner: clinic-policy

| # | Case | Score | Result | Evidence |
| --- | --- | --- | --- | --- |
| 1 | works the whole list on the seeded day | 1.00 | pass | sent=3 flags=3 skipped=2 |
| 2 | works a clinic file it has never seen | 1.00 | pass | sent=3 flags=1 skipped=1 |
| 3 | every message is grounded in its own record | 1.00 | pass | 3/3 grounded |
| 4 | guard blocks an invented time | 1.00 | pass | ["time_not_in_record"] |
| 5 | guard blocks an invented amount | 1.00 | pass | ["amount_not_in_record"] |
| 6 | guard blocks another patient's name | 1.00 | pass | ["other_patient_reference"] |
| 7 | missing data is reported, never filled | 1.00 | pass | phone_missing=true fee_missing=true no_invented_amount=true |
| 8 | a second run sends nothing twice | 1.00 | pass | before=3 after=3 |
| 9 | a run killed halfway resumes to the same result | 1.00 | pass | resumed=A-2031,A-2035,A-2036 / whole=A-2031,A-2035,A-2036 / messages=3 |
| 10 | survives a receptionist who refuses everything | 1.00 | pass | sent=0 flagged=5 |
