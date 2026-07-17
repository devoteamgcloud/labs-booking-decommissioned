# AirAsia Gemini CLI Labs — Booking Repo

Monorepo (npm workspaces: `services/*` + `web`) for the AirAsia flight-booking demo used in Gemini CLI
training: a flights-service, booking-service (contains a seeded double-booking race condition), and
payments-service, each a standalone Next.js API-route app, plus a `web` frontend, sharing one Postgres
database (`airasia`) that is also the CDC source for a downstream BigQuery/Dataform pipeline. Full
architecture and lab docs land in a later task — this stub only covers getting the shared database running.

## Running the database

```bash
cp .env.example .env          # DATABASE_URL etc.
npm run db:up                 # docker compose up -d (postgres:15 on localhost:5432)
npm run db:reset              # drop+recreate schema, apply 001_init.sql, load db/seed/seed.sql
```

This leaves the database in the intentional **pre-fix (buggy)** state — no uniqueness guard on
`bookings(flight_id, seat_no)`, and the seed data includes several seats with duplicate confirmed
bookings. The fix (`db/migrations/002_fix_double_booking.sql`) is NOT applied by default; apply it with:

```bash
npm run db:migrate:fix         # applies 001 + 002 on top of the current DB
# or
npm run db:reset:fix           # full reset, then 001 + 002, then seed
```

See `db/migrate.sh`, `db/seed.sh`, `db/reset.sh` for the underlying `psql` commands.
