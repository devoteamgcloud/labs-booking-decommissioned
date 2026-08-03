-- seed.sql — deterministic seed data for the `airasia` database.
-- Loaded against the PRE-FIX schema (001_init.sql only, 002 NOT applied).
-- Safe to run only once against a freshly-migrated (empty) database; db/reset.sh
-- always drops+recreates the schema first, so re-running is idempotent in practice.

-- ---------------------------------------------------------------------------
-- Flights (3)
-- ---------------------------------------------------------------------------

INSERT INTO flights (flight_id, flight_number, airline, route, origin, destination, travel_date, departure_time, arrival_time, base_fare, currency, total_seats)
VALUES
  ('AK6023-20260801', 'AK6023', 'AirAsia', 'KUL-DPS', 'KUL', 'DPS', '2026-08-01', '2026-08-01 08:00:00+08', '2026-08-01 11:30:00+08', 199.00, 'MYR', 30),
  ('AK6025-20260801', 'AK6025', 'AirAsia', 'KUL-SIN', 'KUL', 'SIN', '2026-08-01', '2026-08-01 09:00:00+08', '2026-08-01 10:10:00+08', 199.00, 'MYR', 30),
  ('QZ7510-20260801', 'QZ7510', 'AirAsia', 'CGK-KUL', 'CGK', 'KUL', '2026-08-01', '2026-08-01 07:00:00+07', '2026-08-01 10:15:00+08', 199.00, 'MYR', 30);

-- ---------------------------------------------------------------------------
-- Seats (~30 per flight: rows 1-10 x A/B/C = 30). Row 1 = premium (499.00),
-- rows 2-10 = economy (199.00).
-- ---------------------------------------------------------------------------

INSERT INTO seats (seat_id, flight_id, seat_no, seat_class, status, price)
SELECT
  f.flight_id || '-' || r.row_no || l.letter AS seat_id,
  f.flight_id,
  r.row_no || l.letter AS seat_no,
  CASE WHEN r.row_no = 1 THEN 'premium' ELSE 'economy' END AS seat_class,
  'available' AS status,
  CASE WHEN r.row_no = 1 THEN 499.00 ELSE 199.00 END AS price
FROM (VALUES ('AK6023-20260801'), ('AK6025-20260801'), ('QZ7510-20260801')) AS f(flight_id)
CROSS JOIN generate_series(1, 10) AS r(row_no)
CROSS JOIN (VALUES ('A'), ('B'), ('C')) AS l(letter)
ORDER BY f.flight_id, r.row_no, l.letter;

-- ---------------------------------------------------------------------------
-- RACE-ERA DUPLICATE BOOKINGS (do not clean up in seed; the data lab dedups these)
--
-- Five seats, spread across all three flights, each has TWO confirmed
-- bookings (different booking_id, same flight_id + seat_no) plus a matching
-- `charged` payments row per booking — simulating two concurrent requests
-- that both raced past the "is this seat available?" check in the pre-fix
-- booking-service. These are exactly the duplicates the silver/gold BigQuery
-- layer must dedupe; do not delete or "fix" them here.
-- ---------------------------------------------------------------------------

-- Mark the 5 affected seats as booked (the race ultimately did occupy the seat).
UPDATE seats SET status = 'booked'
WHERE (flight_id, seat_no) IN (
  ('AK6023-20260801', '2A'),
  ('AK6023-20260801', '2B'),
  ('AK6025-20260801', '2A'),
  ('AK6025-20260801', '2C'),
  ('QZ7510-20260801', '2A')
);

-- Seat AK6023-20260801 / 2A — two racing bookings
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c 
    JOIN pg_namespace n ON n.oid = c.relnamespace 
    WHERE c.relname = 'uq_bookings_seat_confirmed'
  ) THEN
    INSERT INTO bookings (booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status)
    VALUES
      ('11111111-1111-4111-8111-000000000001', 'AK6023-20260801', '2A', 'Ahmad Zulkifli', 'ahmad.zulkifli@example.com', 'economy', 199.00, 'MYR', 'confirmed'),
      ('11111111-1111-4111-8111-000000000002', 'AK6023-20260801', '2A', 'Siti Aminah',    'siti.aminah@example.com',    'economy', 199.00, 'MYR', 'confirmed');

    INSERT INTO payments (payment_id, booking_id, amount, currency, status)
    VALUES
      ('11111111-aaaa-4aaa-8aaa-000000000001', '11111111-1111-4111-8111-000000000001', 199.00, 'MYR', 'charged'),
      ('11111111-aaaa-4aaa-8aaa-000000000002', '11111111-1111-4111-8111-000000000002', 199.00, 'MYR', 'charged');

    -- Seat AK6023-20260801 / 2B — two racing bookings
    INSERT INTO bookings (booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status)
    VALUES
      ('22222222-2222-4222-8222-000000000001', 'AK6023-20260801', '2B', 'Wei Ling Tan',   'wei.ling.tan@example.com',   'economy', 199.00, 'MYR', 'confirmed'),
      ('22222222-2222-4222-8222-000000000002', 'AK6023-20260801', '2B', 'Farah Izzati',   'farah.izzati@example.com',   'economy', 199.00, 'MYR', 'confirmed');

    INSERT INTO payments (payment_id, booking_id, amount, currency, status)
    VALUES
      ('22222222-aaaa-4aaa-8aaa-000000000001', '22222222-2222-4222-8222-000000000001', 199.00, 'MYR', 'charged'),
      ('22222222-aaaa-4aaa-8aaa-000000000002', '22222222-2222-4222-8222-000000000002', 199.00, 'MYR', 'charged');

    -- Seat AK6025-20260801 / 2A — two racing bookings
    INSERT INTO bookings (booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status)
    VALUES
      ('33333333-3333-4333-8333-000000000001', 'AK6025-20260801', '2A', 'Rajesh Kumar',   'rajesh.kumar@example.com',   'economy', 199.00, 'MYR', 'confirmed'),
      ('33333333-3333-4333-8333-000000000002', 'AK6025-20260801', '2A', 'Nur Aisyah',     'nur.aisyah@example.com',     'economy', 199.00, 'MYR', 'confirmed');

    INSERT INTO payments (payment_id, booking_id, amount, currency, status)
    VALUES
      ('33333333-aaaa-4aaa-8aaa-000000000001', '33333333-3333-4333-8333-000000000001', 199.00, 'MYR', 'charged'),
      ('33333333-aaaa-4aaa-8aaa-000000000002', '33333333-3333-4333-8333-000000000002', 199.00, 'MYR', 'charged');

    -- Seat AK6025-20260801 / 2C — two racing bookings
    INSERT INTO bookings (booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status)
    VALUES
      ('44444444-4444-4444-8444-000000000001', 'AK6025-20260801', '2C', 'Chong Wei Han',  'chong.wei.han@example.com',  'economy', 199.00, 'MYR', 'confirmed'),
      ('44444444-4444-4444-8444-000000000002', 'AK6025-20260801', '2C', 'Aina Batrisyia', 'aina.batrisyia@example.com', 'economy', 199.00, 'MYR', 'confirmed');

    INSERT INTO payments (payment_id, booking_id, amount, currency, status)
    VALUES
      ('44444444-aaaa-4aaa-8aaa-000000000001', '44444444-4444-4444-8444-000000000001', 199.00, 'MYR', 'charged'),
      ('44444444-aaaa-4aaa-8aaa-000000000002', '44444444-4444-4444-8444-000000000002', 199.00, 'MYR', 'charged');

    -- Seat QZ7510-20260801 / 2A — two racing bookings
    INSERT INTO bookings (booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status)
    VALUES
      ('55555555-5555-4555-8555-000000000001', 'QZ7510-20260801', '2A', 'Budi Santoso',   'budi.santoso@example.com',   'economy', 199.00, 'MYR', 'confirmed'),
      ('55555555-5555-4555-8555-000000000002', 'QZ7510-20260801', '2A', 'Dewi Lestari',   'dewi.lestari@example.com',   'economy', 199.00, 'MYR', 'confirmed');

    INSERT INTO payments (payment_id, booking_id, amount, currency, status)
    VALUES
      ('55555555-aaaa-4aaa-8aaa-000000000001', '55555555-5555-4555-8555-000000000001', 199.00, 'MYR', 'charged'),
      ('55555555-aaaa-4aaa-8aaa-000000000002', '55555555-5555-4555-8555-000000000002', 199.00, 'MYR', 'charged');
  ELSE
    -- If uniqueness constraint exists, only insert ONE confirmed booking per seat to prevent unique constraint violation
    INSERT INTO bookings (booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status)
    VALUES
      ('11111111-1111-4111-8111-000000000001', 'AK6023-20260801', '2A', 'Ahmad Zulkifli', 'ahmad.zulkifli@example.com', 'economy', 199.00, 'MYR', 'confirmed');

    INSERT INTO payments (payment_id, booking_id, amount, currency, status)
    VALUES
      ('11111111-aaaa-4aaa-8aaa-000000000001', '11111111-1111-4111-8111-000000000001', 199.00, 'MYR', 'charged');

    INSERT INTO bookings (booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status)
    VALUES
      ('22222222-2222-4222-8222-000000000001', 'AK6023-20260801', '2B', 'Wei Ling Tan',   'wei.ling.tan@example.com',   'economy', 199.00, 'MYR', 'confirmed');

    INSERT INTO payments (payment_id, booking_id, amount, currency, status)
    VALUES
      ('22222222-aaaa-4aaa-8aaa-000000000001', '22222222-2222-4222-8222-000000000001', 199.00, 'MYR', 'charged');

    INSERT INTO bookings (booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status)
    VALUES
      ('33333333-3333-4333-8333-000000000001', 'AK6025-20260801', '2A', 'Rajesh Kumar',   'rajesh.kumar@example.com',   'economy', 199.00, 'MYR', 'confirmed');

    INSERT INTO payments (payment_id, booking_id, amount, currency, status)
    VALUES
      ('33333333-aaaa-4aaa-8aaa-000000000001', '33333333-3333-4333-8333-000000000001', 199.00, 'MYR', 'charged');

    INSERT INTO bookings (booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status)
    VALUES
      ('44444444-4444-4444-8444-000000000001', 'AK6025-20260801', '2C', 'Chong Wei Han',  'chong.wei.han@example.com',  'economy', 199.00, 'MYR', 'confirmed');

    INSERT INTO payments (payment_id, booking_id, amount, currency, status)
    VALUES
      ('44444444-aaaa-4aaa-8aaa-000000000001', '44444444-4444-4444-8444-000000000001', 199.00, 'MYR', 'charged');

    INSERT INTO bookings (booking_id, flight_id, seat_no, passenger_name, passenger_email, fare_type, amount, currency, status)
    VALUES
      ('55555555-5555-4555-8555-000000000001', 'QZ7510-20260801', '2A', 'Budi Santoso',   'budi.santoso@example.com',   'economy', 199.00, 'MYR', 'confirmed');

    INSERT INTO payments (payment_id, booking_id, amount, currency, status)
    VALUES
      ('55555555-aaaa-4aaa-8aaa-000000000001', '55555555-5555-4555-8555-000000000001', 199.00, 'MYR', 'charged');
  END IF;
END $$;
