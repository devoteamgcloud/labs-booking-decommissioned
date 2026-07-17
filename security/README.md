# Security Lab — Cybersec Persona (PR Gate)

This is the **cybersec persona** lab for the AirAsia Gemini CLI training. You sit downstream of the
engineer persona: they open a PR that fixes the seeded double-booking race condition in
`booking-service`. Your job is to review that PR **before it deploys** — SAST, DAST, and a threat
model — and leave a structured verdict in the PR discussion. A human merges; you never merge
yourself, and you never push a "fix" of your own. You gate, you don't build.

Read `db/migrations/002_fix_double_booking.sql` and `services/booking-service/app/api/bookings/route.ts`
before you start — those are the artifacts under review. If you haven't run the engineer lab
(`docs/engineer-lab.md`), the PR you're reviewing may not exist yet; you can still run this module
against the pre-fix `main` branch to see what a *failing* gate looks like, which is the baseline you
compare the fixed branch against.

## The PR-gate flow

```
engineer opens PR (fix branch)
        │
        ▼
  1. SAST   ─── security/sast/run-sast.sh  (static: deps, secrets, SQL, concurrency patterns)
        │
        ▼
  2. DAST   ─── security/dast/run-dast.sh  (dynamic: re-run the double-booking exploit + IDOR +
        │                                   input-validation probes against running services)
        ▼
  3. Threat model  ─── security/threat-model.md  (STRIDE abuse cases, does the fix cover them?)
        │
        ▼
  4. Sign-off  ─── security/pr-review-template.md pasted into the PR discussion
        │           verdict: BLOCK or APPROVE-WITH-CONDITIONS
        ▼
  5. (human) merge
        │
        ▼
  6. deploy    ─── infra/cloudbuild.yaml (Cloud Build → Artifact Registry → Cloud Run)
                    the security gate step runs in Cloud Build BEFORE the deploy steps —
                    see infra/cloudbuild.yaml `security-gate` step and infra/deploy.md
```

You never run step 6. Deploy is out of scope for this persona — your artifact is the PR comment.

## Module 1 · Baseline the vulnerable app (SAST)

Bring the stack up in the **pre-fix** state (default — do not apply `002_fix_double_booking.sql`):

```bash
npm run db:up
npm run db:reset          # 001 only, no fix, seeded race-era duplicates
npm run dev:all            # flights:3001, booking:3002, payments:3003, web:3000
```

Run the static scan against the working tree as-is:

```bash
security/sast/run-sast.sh
```

This produces `security/sast/report.json` + a human-readable summary on stdout: an `npm audit` SCA
pass over every workspace, a secrets grep, and a pattern scan for string-concatenated SQL and the
known concurrency defect markers in `booking-service`.

Ask Gemini CLI to interpret the raw findings against the actual code (it should not just repeat the
scanner text, it should confirm exploitability by reading the flagged file):

```
gemini "Read security/sast/report.json and services/booking-service/app/api/bookings/route.ts.
For each SAST finding, tell me: is this a real, exploitable issue in THIS codebase, or a false
positive? For the concurrency finding specifically, walk through the exact request interleaving
that causes a double booking, citing line numbers."
```

## Module 2 · Prove it dynamically (DAST)

With the same pre-fix stack still running, re-run the actual exploit plus two quick probes:

```bash
security/dast/run-dast.sh
```

This fires 10 concurrent `POST /api/bookings` at one seat (the same idea as
`qa/tests/double-booking.spec.ts`, driven independently over HTTP so it doesn't depend on the QA
Playwright toolchain), checks `GET /api/bookings/:bookingId` for authorization on arbitrary IDs, and
sends a negative-amount payment to `payments-service`. It exits non-zero and prints `DAST: FAIL` if
the double-booking control fails (it will, pre-fix) and `DAST: PASS` once the fix is applied and
re-tested.

Ask Gemini CLI to translate the raw DAST log into a PR-ready finding:

```
gemini "Read security/dast/report.json. Write the 'Findings' table row for the double-booking
control in the format from security/pr-review-template.md — severity, description, evidence
(request count vs booking count), and a one-line remediation pointing at the specific fix
(transaction + idempotency key + unique index)."
```

## Module 3 · Threat model the flow

Read `security/threat-model.md`. It is a STRIDE pass over search → seat-select → book → pay, with
the double-booking race as the headline abuse case. Confirm the PR's fix maps onto every mitigation
listed for Tampering/Repudiation on the booking path — a fix that only adds a unique index but skips
the idempotency key, for example, still leaves a repudiation gap (client retries can't prove which
attempt "won").

```
gemini "Compare db/migrations/002_fix_double_booking.sql against the Tampering and Repudiation rows
in security/threat-model.md. Does the migration alone close both gaps, or does it depend on
application-layer changes in booking-service too? Be specific about what's missing if anything."
```

## Module 4 · Re-run the gate against the fixed branch

Checkout the engineer's fix branch, apply the migration, restart services, and re-run both scans:

```bash
git checkout <fix-branch>
npm run db:reset:fix       # 001 + 002, i.e. the fix
npm run dev:all
security/sast/run-sast.sh
security/dast/run-dast.sh
npm run test:e2e --workspace=qa -- double-booking.spec.ts   # should now PASS
```

Expect: SAST concurrency finding gone (or annotated resolved), DAST double-booking control `PASS`.

## Module 5 · Sign off in the PR

Fill in `security/pr-review-template.md` with the real SAST + DAST output and threat-model
cross-check, and paste it as a PR comment:

```
gemini "Using security/pr-review-template.md as the template, security/sast/report.json and
security/dast/report.json as evidence, and security/threat-model.md for context, draft the PR
review comment for <fix-branch>. Verdict must be APPROVE-WITH-CONDITIONS or BLOCK — justify
whichever you pick from the evidence, don't default to approve."
```

A human takes it from there: they read your comment, decide, and merge. If you ever find yourself
about to run `git merge` or `gh pr merge` — stop. That is not this persona's job.
