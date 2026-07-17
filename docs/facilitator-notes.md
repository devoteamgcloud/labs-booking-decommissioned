# Facilitator Notes — Booking Repo

Internal notes for whoever runs this training. Not part of the trainee-facing docs
(`docs/engineer-lab.md`, `security/README.md`) — this is the answer key plus the cross-repo
ripple effects trainees won't see unless you point them at the `dataform` repo too.

## What's actually wrong

`services/booking-service/app/api/bookings/route.ts` `POST /api/bookings` does:

1. `GET` seat status from flights-service.
2. If `available`, `INSERT INTO bookings ... status='confirmed'` — **no transaction, no row lock, no
   unique constraint**.
3. Charge via payments-service.
4. Mark the seat booked in flights-service (best-effort, errors swallowed).

Steps 1→2 are a classic TOCTOU (time-of-check-to-time-of-use) race: `db/migrations/001_init.sql`
intentionally omits any uniqueness guard on `bookings(flight_id, seat_no)`. N concurrent requests for
one seat all read `available` before any of them inserts, so all N insert a confirmed booking and all
N get charged. This is deliberate, commented in the source (`BUG: TOCTOU race window starts here`),
and exercised by `qa/tests/double-booking.spec.ts` (10 concurrent requests, asserts exactly 1
confirmed booking + 1 charge afterward — currently fails by design).

`db/seed/seed.sql` also seeds 5 "race-era" seats that already have two confirmed bookings each,
clearly marked `-- RACE-ERA DUPLICATE BOOKINGS (do not clean up in seed; the data lab dedups these)`.
Do not let a trainee "fix" the seed data — those duplicates are load-bearing for the data lab.

## Expected fix

`db/migrations/002_fix_double_booking.sql` (shipped, NOT applied by default):

```sql
ALTER TABLE bookings ADD COLUMN idempotency_key TEXT;
ALTER TABLE bookings ADD COLUMN booking_version INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX uq_bookings_seat_confirmed
  ON bookings(flight_id, seat_no) WHERE status = 'confirmed';
CREATE UNIQUE INDEX uq_bookings_idempotency ON bookings(idempotency_key) WHERE idempotency_key IS NOT NULL;
```

Applied via `npm run db:migrate:fix` / `npm run db:reset:fix` (see `db/migrate.sh --with-fix`). The
migration alone is **not sufficient** — a correct submission also touches
`services/booking-service/app/api/bookings/route.ts` to:
- accept an optional `idempotency_key` and short-circuit to the existing booking on retry,
- catch the Postgres `23505` unique-violation from a losing racer and return `409` instead of `500`,
- persist the (possibly null) `idempotency_key` on insert.

A trainee who applies only the SQL migration and doesn't touch the route handler will still see the
constraint do its job (only one booking survives), but the losing requests will 500 instead of 409,
and there's no idempotency story for legitimate client retries. Both `docs/engineer-lab.md` Module 4
and `security/threat-model.md`'s Repudiation section call this out — use it as a common
"looks fixed but isn't fully fixed" teaching moment.

## How this ripples into the data lab (dataform repo)

`bookings` is the CDC source table (Datastream → BigQuery `bronze.bookings`, per the shared
contract). Two independent effects once a trainee applies the fix here:

1. **Schema drift**: `bronze.bookings` gains `idempotency_key` and `booking_version` columns the
   moment `002_fix_double_booking.sql` is applied and Datastream replicates the DDL change. Any
   Dataform model in the sibling repo that does `SELECT *` or hardcodes a column list without those
   two columns either silently drops them or breaks, depending on how the model is written. This is
   the intended "schema drift" teaching moment for the data-lab trainee — they need to notice the
   drift and adapt `silver.bookings`, not just re-run a broken pipeline.
2. **Duplicate semantics stop growing, but don't retroactively disappear**: the fix stops *new*
   double-bookings; it does nothing to the 5 seed-time race-era duplicate pairs already in
   `bookings`. `gold.revenue_daily` / `gold.seat_utilization` still double-count those specific rows
   until the data lab's own dedup logic (latest-version-per-row in `silver.bookings`) handles them.
   Facilitator talking point: infra fixes (this repo) and data-quality fixes (the dataform repo) are
   separate concerns that happen to share a root cause — a booking-service trainee "fixing the bug"
   does not, by itself, fix the BigQuery gold tables.

## How this gates the cybersec review

The double-booking fix PR is the **only** artifact the cybersec persona (`security/README.md`)
reviews in this training arc. Facilitator checkpoints while observing that lab:
- SAST (`security/sast/run-sast.sh`) should flag the concurrency defect as CRITICAL on `main`
  (pre-fix) and clear on the fix branch. If a trainee's fix still leaves the `BUG: TOCTOU` comment
  marker in place without adding transaction/idempotency handling, the script's heuristic will still
  flag it — a useful forcing function to make trainees actually remove/update the stale comment as
  part of a real fix, not just bolt a migration on top of unchanged application code.
- DAST (`security/dast/run-dast.sh`) is the ground truth: it doesn't care about code, only about
  whether 10 concurrent requests against the running app produce 1 booking or more than 1. This
  should FAIL against `main` and PASS against a correctly fixed branch. If it still fails on a branch
  where the trainee believes they've fixed the bug, that's a real signal to send them back — it means
  the migration wasn't applied, `dev:booking` wasn't restarted, or the route handler wasn't actually
  updated.
- The IDOR and negative-amount findings in both the SAST checklist and DAST script are **intentional
  pre-existing gaps**, not part of this bug. Watch for trainees (in either persona) trying to "fix"
  them as part of this PR — redirect that energy to a follow-up issue instead; scope creep here
  muddies the specific lesson about TOCTOU races and PR-gate discipline.
