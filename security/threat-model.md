# Threat Model — Booking Flow (STRIDE)

Scope: `web` → `flights-service` → `booking-service` → `payments-service`, backed by the shared
`airasia` Postgres database. Assets: seat inventory (a scarce, contended resource), payment records,
passenger PII (`passenger_name`, `passenger_email`). Trust boundary: none of these services
authenticate each other or the caller — the whole system is a single trust zone in this demo, which
is itself a finding (see `sast-checklist.md` §2) but is treated here as accepted context, not
something the double-booking fix is expected to close.

## Headline abuse case: seat double-booking / double-charge

**Actor**: any client capable of sending concurrent HTTP requests (a retrying browser tab, a script,
or two independent customers racing for the same seat).

**Attack**: fire N `POST /api/bookings` requests for the same `(flight_id, seat_no)` within the race
window between booking-service's availability read (step 1) and its booking insert (step 2). Because
there is no transaction, lock, or unique constraint, every request that arrives before any of the
others completes step 4 (mark seat booked in flights-service) observes `status='available'` and
proceeds to insert a confirmed booking and charge a payment.

**Impact**: AirAsia sells one physical seat to multiple passengers (overbooking, refund/rebooking
cost, reputational damage) and charges multiple cards for one seat (chargeback risk, reconciliation
cost). This is the single most consequential defect in the codebase and the one the engineer-lab fix
PR exists to close.

This maps onto **Tampering** (an attacker/user manipulates request timing to corrupt seat-inventory
state) and secondarily **Repudiation** (once two bookings exist for one seat, there is no way to
determine which request "should have" won — no idempotency key ties a client's retry attempts
together, so the system cannot even distinguish "one confused client retried" from "two independent
attackers raced").

## STRIDE pass

### Spoofing
- **No service-to-service authentication.** `booking-service` trusts whatever `flights-service` and
  `payments-service` return with no signature/mTLS/shared secret. In this demo topology (three
  localhost Next.js apps with no reverse proxy) that's accepted risk; in a real deployment, any
  service on the same network could impersonate `flights-service` and report seats as perpetually
  `available`, or impersonate `payments-service` and report failed charges as `charged`.
- **No caller authentication anywhere.** Every endpoint is open. `passenger_email` is caller-supplied
  and never verified — anyone can create a booking claiming to be any passenger. Mitigation for a
  production system: an identity provider in front of `web`, propagated as a verified token to
  `booking-service`; out of scope for the double-booking fix itself.

### Tampering
- **Headline case above**: seat-inventory state corrupted via race condition. Mitigation (the fix
  under review): `db/migrations/002_fix_double_booking.sql`'s partial unique index
  `uq_bookings_seat_confirmed ON bookings(flight_id, seat_no) WHERE status='confirmed'` makes a second
  confirmed booking for the same seat a database-level constraint violation, not just an
  application-level race. This is the correct layer to enforce it at — a unique index survives even
  if a future code change reintroduces a check-then-act pattern in the application.
- **`amount` tampering on booking creation**: `amount` is derived server-side from `seat.price` in
  `booking-service`, not caller-supplied — good. But `payments-service POST /api/payments/charge`
  accepts an arbitrary `amount` directly with no cross-check against the booking it claims to charge
  for and no bounds validation (see sast-checklist §5). A compromised or buggy caller of
  payments-service directly (bypassing booking-service) could charge any amount, including negative
  (see DAST negative-amount probe). This is tampering with a financial transaction and should be
  fixed independently of the double-booking PR — flag it, don't block on it.

### Repudiation
- Without an `idempotency_key`, a client that legitimately retries a booking POST (e.g. after a
  timeout where the first request actually succeeded server-side) cannot prove to the system, or to a
  support agent, which of two resulting bookings was its "real" intent — both look identical from the
  system's point of view. Mitigation (the fix): the `idempotency_key` column plus
  `uq_bookings_idempotency` unique index lets `booking-service` accept a client-supplied idempotency
  key and treat a retry with the same key as a no-op / return-existing-booking rather than a new
  booking. **This only works if booking-service's application code actually generates/accepts and
  checks the key** — the migration alone is necessary but not sufficient; confirm the PR's
  `POST /api/bookings` handler participates (see Module 3 in `security/README.md`).
- No audit log of who/what triggered a booking or a refund beyond the `bookings`/`payments` row
  timestamps. Acceptable for this demo's scope; would be a gap in a real system.

### Information Disclosure
- **IDOR on `GET /api/bookings/:bookingId`**: returns full booking details (passenger name, email,
  fare, amount) for any `bookingId` guessed or enumerated, with zero authorization check. UUIDs make
  brute-force enumeration impractical, but anyone who obtains one `booking_id` (e.g. from a shared
  confirmation URL, a browser history, a referrer header) can pull it back up indefinitely. Flag as a
  pre-existing, out-of-scope finding relative to the double-booking PR — see sast-checklist §2.
- Error responses (`console.error` server-side, generic `"internal server error"` client-side) do not
  leak stack traces or query text to the client — good, no info-disclosure regression to watch for
  here.

### Denial of Service
- **Unbounded concurrent booking attempts** against one seat is itself a mild DoS vector even after
  the race is fixed: the unique-index approach means N-1 of N concurrent requests will fail with a
  23505 constraint violation and (depending on how booking-service surfaces that) potentially retry
  or hammer flights-service/payments-service unnecessarily. Confirm the fix PR returns a clean 409
  for the losing requests rather than a 500, and doesn't call payments-service before the insert
  succeeds (ordering matters: charge only after the booking is durably confirmed unique).
- No rate limiting anywhere in the stack — acceptable for a training demo; would need addressing
  before any real deployment of this pattern.

### Elevation of Privilege
- Not directly applicable — there are no privilege levels in this system (no roles, no admin
  surface). Noted as an artifact of the demo's scope, not a gap the fix PR needs to close.

## What the PR-gate reviewer should confirm

1. The double-booking control (DAST Module 2) flips from FAIL to PASS on the fix branch.
2. The fix closes Tampering AND Repudiation on the booking path — i.e. both the unique index *and*
   the idempotency-key plumbing in `booking-service`'s application code, not just the migration file.
3. Losing requests in the race fail cleanly (409/4xx), not with a 500 or a silent double-charge via
   payments-service.
4. Nothing in the fix PR touches authn/authz, information-disclosure (IDOR), or the negative-amount
   validation gap — those are real findings but belong in separate follow-up work, not scope creep
   blocking this PR.
