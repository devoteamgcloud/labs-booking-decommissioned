# SAST Checklist — booking flow

Manual checklist to work through alongside `run-sast.sh`'s automated output. Scope: `services/booking-service`,
`services/flights-service`, `services/payments-service`, and their shared surface (`web` only where it
calls into booking). Each row lists what "pass" looks like in THIS codebase, not a generic OWASP blurb.

## 1. Injection

| Check | Pass condition | Status on pre-fix `main` |
|---|---|---|
| SQL built via string concatenation / template literals with interpolated user input | No matches for `` `...${...}` `` or `+` string-building around `pool.query` | **PASS** — every `pool.query` call in all three services uses `$1, $2, ...` parameterized queries. `run-sast.sh`'s grep pattern exists to *catch regressions*, not because one is currently present. |
| Dynamic `WHERE` clause construction (`flight_id`, `seat_no` filters) | Column list / conditions built from a fixed allow-list, values always parameterized | **PASS** — `booking-service GET /api/bookings` and `flights-service GET /api/flights` build `WHERE` clause fragments dynamically but only ever interpolate `$N` placeholders, never raw values. |
| Command injection (`child_process.exec`, shell-outs) | No `exec`/`execSync` with interpolated input | **PASS** — no shell-out calls found in any service. |

## 2. AuthN / AuthZ / IDOR

| Check | Pass condition | Status on pre-fix `main` |
|---|---|---|
| `GET /api/bookings/:bookingId` requires the caller to prove ownership of the booking | Route checks a session/token against `passenger_email` or similar before returning | **FAIL (by design — demo has no auth layer at all).** `services/booking-service/app/api/bookings/[bookingId]/route.ts` returns any booking for any `bookingId`, no auth header, no session. Flag as an accepted-risk / out-of-scope item for this training repo, not something the double-booking fix PR is expected to resolve — but call it out in the PR review as a **pre-existing, separate** finding so it isn't silently normalized. |
| Service-to-service calls (booking → flights, booking → payments) are authenticated | mTLS, shared secret, or signed service token on internal calls | **FAIL** — `fetch()` calls between services carry no auth of any kind. Same accepted-risk note as above; this is a demo topology (three localhost Next.js apps), not a target for the double-booking PR. |
| Mass-assignment on booking creation | `POST /api/bookings` only accepts the documented fields | **PASS** — handler destructures exactly `flight_id, seat_no, passenger_name, passenger_email, fare_type`; extra body fields are ignored, not persisted. |

## 3. Secrets

| Check | Pass condition | Status on pre-fix `main` |
|---|---|---|
| Hardcoded DB credentials / API keys in source | No literal `postgres://user:pass@` outside `.env.example`/docs/fallback defaults | **CONDITIONAL PASS** — `services/*/lib/db.ts` has a **hardcoded fallback** connection string `postgres://airasia:airasia@localhost:5432/airasia` used only when `DATABASE_URL` is unset. Low severity: matches the documented local-dev seed creds in `.env.example`, never points at anything but localhost, and only activates when the real env var is absent. `run-sast.sh` still flags it — confirm on read that it's the localhost dev fallback, not a leaked prod secret, before treating it as a finding worth blocking on. |
| `.env` committed | No `.env` tracked by git | **PASS** — `.gitignore` excludes `.env*` (except `.env.example`). |
| Secrets in `next.config.js` / build output | No literal secrets baked into `next.config.js` | **PASS** — configs only set `reactStrictMode`. |

## 4. Race / concurrency (headline defect)

| Check | Pass condition | Status on pre-fix `main` |
|---|---|---|
| Read-then-write on a shared resource (seat availability) is atomic | Availability check + booking insert happen inside one transaction, or are guarded by a unique constraint / row lock | **FAIL — THE SEEDED BUG.** `services/booking-service/app/api/bookings/route.ts`: step 1 (`GET` seat status from flights-service) and step 2 (`INSERT INTO bookings`) are two independent round-trips with **no transaction, no `SELECT ... FOR UPDATE`, no unique index** on `(flight_id, seat_no)` for confirmed bookings. `db/migrations/001_init.sql` confirms no such constraint exists. This is a textbook TOCTOU (time-of-check-to-time-of-use) race. `run-sast.sh` greps for the `BUG:` marker comment left in the source and for the absence of `BEGIN`/transaction usage in that file. |
| Idempotency on a payment-triggering endpoint | Retries of the same logical request don't double-charge | **FAIL** — no idempotency key anywhere in `booking-service` or `payments-service`. Two racing requests each get a distinct `booking_id` and each trigger a distinct `POST /api/payments/charge`, so the race produces a double *charge*, not just a double *booking*. |
| Fix verification (run this checklist again post-fix) | `002_fix_double_booking.sql` unique partial index + `idempotency_key` present, and `booking-service` uses them | Only relevant once the engineer's PR lands — re-run this row against the fix branch. A migration alone is not sufficient: confirm `booking-service`'s `POST /api/bookings` actually passes/generates an `idempotency_key` and handles the unique-violation error path (23505) gracefully, not just that the SQL file exists. |

## 5. Input validation

| Check | Pass condition | Status on pre-fix `main` |
|---|---|---|
| Required fields validated before use | 400 on missing fields | **PASS** — `POST /api/bookings` 400s if `flight_id`/`seat_no`/`passenger_name`/`passenger_email` are missing. |
| Numeric fields (`amount`) bounds-checked | Negative/zero/non-numeric `amount` rejected | **FAIL** — `payments-service POST /api/payments/charge` accepts any `amount` (including negative, zero, non-integer-cents, or absurdly large values) with only a presence check (`amount === undefined`). No `amount > 0` guard. Confirmed dynamically in `security/dast/run-dast.sh`'s negative-amount probe. |
| `seat_no` / `flight_id` format validated | Rejects obviously malformed IDs early rather than round-tripping to Postgres | **INFO** — not validated, but parameterized queries mean malformed input just yields "not found", not an injection. Low priority. |

## How to use this file

1. Run `run-sast.sh` first — it automates the SCA + secret + SQL-concat + concurrency-marker checks.
2. Walk this table, confirming each automated finding against the actual source (cite file + line in
   the PR comment — this checklist gives you the file paths).
3. Anything marked FAIL that is **in scope for the double-booking PR** (row 4, "Race / concurrency")
   is a blocking finding until the fix branch closes it. Rows marked FAIL but noted as **pre-existing
   / out-of-scope** (row 2's missing auth layer) should be logged as a separate finding, not used to
   block this specific PR — say so explicitly so the human reviewer isn't misled into thinking the
   fix PR should have solved authn too.
