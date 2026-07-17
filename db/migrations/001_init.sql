-- 001_init.sql  (PRE-FIX baseline — intentionally missing the uniqueness guard)

CREATE TABLE flights (
  flight_id       TEXT PRIMARY KEY,          -- e.g. 'AK6023-20260801'
  flight_number   TEXT NOT NULL,             -- 'AK6023'
  airline         TEXT NOT NULL DEFAULT 'AirAsia',
  route           TEXT NOT NULL,             -- 'KUL-DPS'
  origin          TEXT NOT NULL,             -- 'KUL'
  destination     TEXT NOT NULL,             -- 'DPS'
  travel_date     DATE NOT NULL,
  departure_time  TIMESTAMPTZ NOT NULL,
  arrival_time    TIMESTAMPTZ NOT NULL,
  base_fare       NUMERIC(10,2) NOT NULL,
  currency        TEXT NOT NULL DEFAULT 'MYR',
  total_seats     INTEGER NOT NULL
);

CREATE TABLE seats (
  seat_id     TEXT PRIMARY KEY,              -- '<flight_id>-<seat_no>'
  flight_id   TEXT NOT NULL REFERENCES flights(flight_id),
  seat_no     TEXT NOT NULL,                 -- '12A'
  seat_class  TEXT NOT NULL DEFAULT 'economy', -- 'economy' | 'premium'
  status      TEXT NOT NULL DEFAULT 'available', -- 'available' | 'booked'
  price       NUMERIC(10,2) NOT NULL
);
CREATE INDEX idx_seats_flight ON seats(flight_id);

-- The CDC STAR TABLE. Datastream replicates this into BigQuery bronze.
CREATE TABLE bookings (
  booking_id       TEXT PRIMARY KEY,         -- uuid v4
  flight_id        TEXT NOT NULL,
  seat_no          TEXT NOT NULL,
  passenger_name   TEXT NOT NULL,
  passenger_email  TEXT NOT NULL,
  fare_type        TEXT NOT NULL DEFAULT 'economy',
  amount           NUMERIC(10,2) NOT NULL,
  currency         TEXT NOT NULL DEFAULT 'MYR',
  status           TEXT NOT NULL DEFAULT 'confirmed', -- 'confirmed' | 'cancelled'
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
  -- NOTE (pre-fix): NO unique constraint on (flight_id, seat_no). This is the bug surface.
);
CREATE INDEX idx_bookings_flight_seat ON bookings(flight_id, seat_no);

CREATE TABLE payments (
  payment_id  TEXT PRIMARY KEY,              -- uuid v4
  booking_id  TEXT NOT NULL,
  amount      NUMERIC(10,2) NOT NULL,
  currency    TEXT NOT NULL DEFAULT 'MYR',
  status      TEXT NOT NULL DEFAULT 'charged', -- 'charged' | 'refunded' | 'failed'
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
