# Engineer Lab — Fix the Double-Booking Race

You are the **engineer persona**. `booking-service` has a seeded bug: two customers who race for the
same seat can both walk away with a confirmed booking and a charged payment. Your job in this module
is to reproduce it with a real browser test, diagnose the root cause with Gemini CLI, apply the fix,
and prove — with the same test that caught it — that it's gone. When you're done you open a PR; the
**cybersec persona** (`security/README.md`) reviews it before anyone merges.

Read `db/migrations/001_init.sql` and `services/booking-service/app/api/bookings/route.ts` first —
the bug is fully commented in both places.

## Module 1 · Stand up the stack (pre-fix)

```bash
cp .env.example .env
npm install
npm run db:up               # postgres:15 via docker compose, localhost:5432
npm run db:reset            # 001_init.sql only — the buggy schema, plus seeded race-era dupes
npm run dev:all             # flights:3001 booking:3002 payments:3003 web:3000
```

Confirm the seed loaded (3 flights, ~30 seats each, and — deliberately — a handful of seats that
already show two confirmed bookings from "past" races):

```bash
gemini "Connect to postgres://airasia:airasia@localhost:5432/airasia and show me every
(flight_id, seat_no) that currently has more than one row in bookings with status='confirmed'.
Explain what that data represents."
```

## Module 2 · Reproduce the race with Playwright

`qa/tests/double-booking.spec.ts` already encodes the exploit: 10 concurrent
`POST /api/bookings` requests for one clean seat (`AK6023-20260801` / `5A`), then asserts exactly one
confirmed booking and one charged payment resulted. Run it against the current (buggy) code:

```bash
npx --workspace=qa playwright test double-booking.spec.ts
```

**Expected right now: FAIL.** The assertion failure message names the actual booking count observed
— that failure *is* the proof the race is real, not simulated. Also skim
`qa/tests/happy-path.spec.ts` and `qa/tests/ui-booking.spec.ts` to see the flow working normally
(single request, no race) so you have a mental baseline for what "correct" looks like.

## Module 3 · Diagnose with Gemini CLI

Don't just read the comments — have Gemini CLI walk the actual request interleaving:

```
gemini "Read services/booking-service/app/api/bookings/route.ts. Two requests for the same
(flight_id, seat_no) arrive within milliseconds of each other. Trace both requests step by step,
interleaved, through steps 1-4 of the POST handler, and show me exactly which lines each request
executes before the other one 'wins'. Then read db/migrations/001_init.sql — confirm there is
no database-level constraint that would prevent this."
```

Then have it evaluate fix strategies against this specific codebase (a transaction alone, a
`SELECT ... FOR UPDATE` lock, a unique constraint, an idempotency key, or some combination):

```
gemini "Given the race described in services/booking-service/app/api/bookings/route.ts, and that
this repo already ships db/migrations/002_fix_double_booking.sql (read it) as 'the fix' but does
NOT apply it by default — explain why a unique partial index alone is not sufficient without also
adding an idempotency key, and what booking-service's application code needs to do differently to
use both correctly. Be specific about the Postgres error code a losing request will hit and how
the route handler should respond to it."
```

You should arrive at: wrap the availability check + insert in a transaction (or accept the race and
let the unique index be the real guard), rely on `uq_bookings_seat_confirmed` to reject a second
confirmed booking for the same seat with a `23505` unique-violation, catch that specific error and
return a clean `409`, and add a client-supplied `idempotency_key` so a client's own retries don't
count as a second racer.

## Module 4 · Apply the fix

1. Apply the migration:
   ```bash
   npm run db:migrate:fix     # applies 001 + 002 on top of the current DB (no data loss)
   # or, for a fully clean slate:
   npm run db:reset:fix       # drop schema, reapply 001 + 002, reseed
   ```
2. Update `services/booking-service/app/api/bookings/route.ts` (this is the one part of `services/*`
   this lab expects you to change) so that:
   - `POST /api/bookings` accepts an optional `idempotency_key` in the body; if one is supplied and a
     confirmed booking already exists with that key, return the existing booking (200) instead of
     creating a new one.
   - Step 2's `INSERT` is wrapped so a `23505` unique-violation on `uq_bookings_seat_confirmed`
     (i.e. someone else's concurrent request won the race) is caught and turned into a `409 seat is
     not available` response, not a `500`.
   - The insert now also writes `idempotency_key` (nullable) into the new column.

Use Gemini CLI to draft the diff, then read every line yourself before applying it — this is the
file the cybersec persona will scrutinize hardest:

```
gemini "Rewrite the POST handler in services/booking-service/app/api/bookings/route.ts to add the
two behaviors above. Keep steps 1, 3, 4 unchanged. Show me the full new file."
```

## Module 5 · Prove the fix

```bash
npm run dev:booking     # restart booking-service to pick up your code change (or full dev:all)
npx --workspace=qa playwright test double-booking.spec.ts
```

**Expected now: PASS.** Also re-run the full suite to confirm you didn't break the happy path:

```bash
npm run test:e2e
```

## Module 6 · Open the PR

```bash
git checkout -b hotfix/booking-double-booking-race
git add db/migrations/002_fix_double_booking.sql services/booking-service/app/api/bookings/route.ts
git commit -m "fix(booking): close TOCTOU double-booking race with idempotency key + unique index"
git push -u origin hotfix/booking-double-booking-race
gh pr create --title "fix(booking): close TOCTOU double-booking race" --body "..."
```

Hand off here. The cybersec persona (`security/README.md`) takes it from the PR; you do not merge
your own fix.
