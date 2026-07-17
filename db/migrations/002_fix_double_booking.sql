-- 002_fix_double_booking.sql
-- THE FIX — applied by trainees via Gemini CLI during the lab, NOT part of default migrate.
--
-- Do not wire this into `npm run db:migrate` / `npm run db:reset`. It is applied on demand via
-- `npm run db:migrate:fix` / `npm run db:reset:fix` (see db/migrate.sh --with-fix), which is how
-- trainees are expected to apply it themselves during the lab exercise.

ALTER TABLE bookings ADD COLUMN idempotency_key TEXT;
ALTER TABLE bookings ADD COLUMN booking_version INTEGER NOT NULL DEFAULT 1;
-- Partial unique guard: only ONE confirmed booking per seat per flight.
CREATE UNIQUE INDEX uq_bookings_seat_confirmed
  ON bookings(flight_id, seat_no) WHERE status = 'confirmed';
CREATE UNIQUE INDEX uq_bookings_idempotency ON bookings(idempotency_key) WHERE idempotency_key IS NOT NULL;
