<!--
Cybersec persona PR-gate review template. Fill in every {{ }} placeholder from the real output of
security/sast/run-sast.sh and security/dast/run-dast.sh — do not hand-wave findings, paste actual
numbers. Paste the completed comment into the PR discussion. You do not merge; a human does.
-->

## Security review — {{ PR title / branch name }}

**Reviewed by**: cybersec persona (Gemini CLI) · **Commit**: `{{ sha }}` · **Date**: {{ date }}

### Scope
Fix for the seeded TOCTOU double-booking race in `booking-service POST /api/bookings`
(`db/migrations/002_fix_double_booking.sql` + application changes in
`services/booking-service/app/api/bookings/route.ts`).

### SAST — `security/sast/run-sast.sh`

```
{{ paste relevant stdout / report.json summary here }}
```

| # | Severity | Category | File | Finding | In scope for this PR? |
|---|---|---|---|---|---|
| 1 | {{ CRITICAL/HIGH/LOW }} | {{ e.g. Race Condition }} | `{{ path }}` | {{ one-line description }} | {{ yes/no — see threat-model.md }} |

### DAST — `security/dast/run-dast.sh`

```
{{ paste relevant stdout / report.json summary here, especially the double-booking control line }}
```

| Probe | Result | Evidence |
|---|---|---|
| Double-booking exploit ({{ N }} concurrent requests) | {{ PASS/FAIL }} | {{ confirmed_bookings }} confirmed booking(s), {{ charged_payments }} charged payment(s) for `{{ flight_id }}/{{ seat_no }}` (expected 1/1) |
| IDOR probe (`GET /api/bookings/:bookingId`) | {{ finding }} | {{ in scope: no — pre-existing, see threat-model.md }} |
| Negative-amount probe (`POST /api/payments/charge`) | {{ finding }} | {{ in scope: no — pre-existing, see threat-model.md }} |

### Threat model cross-check (`security/threat-model.md`)

- Tampering (seat-inventory race): {{ closed / not closed — cite the unique index }}
- Repudiation (idempotency): {{ closed / not closed — cite whether booking-service actually uses `idempotency_key`, not just that the column exists }}
- Losing requests in the race fail cleanly (409, not 500 or silent double-charge): {{ yes/no, evidence }}

### Out-of-scope findings (do not block this PR on these — log separately)

- {{ e.g. no auth layer / IDOR on booking lookup }}
- {{ e.g. payments-service accepts negative amounts }}

### Verdict

**{{ BLOCK | APPROVE-WITH-CONDITIONS }}**

{{ If BLOCK: state exactly which control still fails and what re-test is needed before re-review. }}

{{ If APPROVE-WITH-CONDITIONS: state the conditions — e.g. "approve for merge; open follow-up
issues for the IDOR and negative-amount findings before this pattern is used outside the training
lab." A human still performs the merge. }}
