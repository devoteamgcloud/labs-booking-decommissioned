# Plan: Fix Seat Double-Booking Race Condition

## Objective
Address the TOCTOU (Time-of-Check to Time-of-Use) double-booking race condition in the `booking-service` by applying unique constraints in the database and updating the `POST /api/bookings` route handler to safely handle concurrent bookings and support idempotency keys.

## Key Files & Context
1. **Database Migration**: `db/migrations/002_fix_double_booking.sql`
   - Adds `idempotency_key` and `booking_version` columns to `bookings`.
   - Creates a unique index `uq_bookings_seat_confirmed` on `bookings(flight_id, seat_no) WHERE status = 'confirmed'` to ensure only one confirmed booking can exist for any given seat on a flight.
   - Creates a unique index `uq_bookings_idempotency` on `bookings(idempotency_key)`.
2. **Booking Route Handler**: `services/booking-service/app/api/bookings/route.ts`
   - The endpoint responsible for checking seat availability, creating booking, and triggering payment. Currently lacks transactional safety, row locks, or constraint-violation handling.

---

## Proposed Changes

### 1. Apply Database Migration
We will apply the fixed schema baseline by running:
```bash
npm run db:reset:fix:local
```
This drops the existing DB tables, applies both `001_init.sql` and `002_fix_double_booking.sql`, and reseeds the database with clean baseline data.

### 2. Update booking-service Route Handler
We will refactor `POST /api/bookings` in `services/booking-service/app/api/bookings/route.ts`:
- **Extract Idempotency Key**: Support extracting `idempotency_key` from either request body (`body.idempotency_key`) or request headers (`x-idempotency-key`).
- **Transaction and Connection Management**: Use `pool.connect()` to acquire a dedicated client for transaction block management (`BEGIN`, `COMMIT`, `ROLLBACK`).
- **Idempotency Pre-Check**: If an `idempotency_key` is provided, look it up first inside the transaction. If it already exists, commit the transaction, fetch its associated payment (if any), and return `200 OK` with the existing booking and payment details.
- **Surgical Insertion & Conflict Handling**:
  - Insert the booking row inside the transaction block.
  - If a Postgres `23505` (unique violation) error occurs, perform a `ROLLBACK` and handle:
    - **Seat Already Booked** (`uq_bookings_seat_confirmed`): Return a clean `409 Conflict` response with `{ error: "seat is not available" }`.
    - **Duplicate Idempotent Request** (`uq_bookings_idempotency`): Rollback, query the existing booking/payment, and return `200 OK`.
- **Payment & External Updates**: Once the insert transaction commits successfully (reserving the seat atomically in the DB), make the external API calls to `payments-service` and `flights-service` as before.

---

## Verification & Testing Plan

1. **Local E2E Concurrency Test**:
   - Start the stack with `npm run dev:all`.
   - Run the Playwright concurrency test:
     ```bash
     npm run test:e2e
     ```
   - Confirm that `qa/tests/double-booking.spec.ts` passes (asserts exactly 1 booking and 1 charge under a concurrent load of 10 requests).
2. **SAST Scan Verification**:
   - Run the SAST check:
     ```bash
     bash security/sast/run-sast.sh
     ```
   - Confirm that the `concurrency-booking-route` finding is resolved and marked as passed.
