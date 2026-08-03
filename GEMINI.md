# GEMINI.md — AirAsia Booking Repo

Guidance for Gemini CLI working in this repo. AirAsia flight-booking demo used for Gemini CLI
training: three independent Next.js API services + a web frontend + shared Postgres, seeded with an
intentional double-booking race condition. Three trainee personas work through this repo in
sequence: **engineer** (fixes the bug), **cybersec** (reviews the fix PR), and a human (merges).

## Architecture

```
web (3000) ──┬──> flights-service (3001)  read-only flights/seats + seat-booking mutation
             ├──> booking-service (3002)  ⚠️ contains the seeded race condition
             └──> payments-service (3003) charge/refund

flights-service, booking-service, payments-service ──> Postgres `airasia` (localhost:5432)
```

Each service (`services/flights-service`, `services/booking-service`, `services/payments-service`,
`web`) is an independent npm-workspace package: its own `package.json`, `next.config.js`,
`tsconfig.json`, App Router API routes, `pg` for DB access (no ORM, all parameterized queries).
`qa/` is a Playwright workspace exercising all three services + web together.

Domain vocabulary is fixed across this repo and the sibling `dataform` repo — reuse the exact field
names already in the schema/routes (`booking_id`, `flight_id`, `seat_no`, `passenger_email`,
`amount`, `status`, etc.); do not invent alternates.

## The known bug

`services/booking-service/app/api/bookings/route.ts` `POST /api/bookings`: the seat-availability
check (read) and the booking insert (write) are two separate round-trips with no transaction, no row
lock, and no unique constraint. Concurrent requests for the same seat can all pass the check and all
insert a confirmed booking + trigger a payment charge — a TOCTOU double-booking race. It is
intentional and commented in the source (`BUG: TOCTOU race window starts here`). Fix lives at
`db/migrations/002_fix_double_booking.sql`, shipped but **not applied by default** — see
`docs/engineer-lab.md` for the trainee flow that diagnoses and applies it, and
`security/README.md` for the PR-gate review that follows.

Do not "fix" this bug outside of the `docs/engineer-lab.md` flow — it's the point of the exercise.

## Running everything

```bash
cp .env.example .env
npm install
npm run db:up            # docker compose up -d (postgres:15, localhost:5432)
npm run db:reset          # pre-fix schema (001 only) + seed data, incl. race-era duplicate bookings
npm run dev:all            # flights:3001 booking:3002 payments:3003 web:3000, concurrently
npm run test:e2e          # qa/ Playwright suite (double-booking.spec.ts is expected to FAIL pre-fix)
```

To work against the fixed state instead:

```bash
npm run db:reset:fix      # 001 + 002_fix_double_booking.sql, then reseed
```

See `db/migrate.sh`, `db/seed.sh`, `db/reset.sh` for the underlying `psql` invocations, and
`security/sast/run-sast.sh` / `security/dast/run-dast.sh` for the security scans (need the stack
running for DAST).

No Docker available? Use `npm run db:up:local && npm run db:reset:local` (or `db:reset:fix:local`)
in place of `db:up`/`db:reset*` — `db/local.mjs` runs a real Postgres via the `embedded-postgres`
npm package (real binary, no Docker), preserving the same race/lock/constraint semantics the lab
depends on; see the README's "No Docker? Use the local Postgres fallback" section for details.

## GCP facts

- Project: `YOUR_GCP_PROJECT_ID`. Region: `us-central1`.
- Cloud SQL instance connection name: `YOUR_GCP_PROJECT_ID:us-central1:aa-labs-pg`, database
  `airasia` (same schema as local dev).
- Artifact Registry: `us-central1-docker.pkg.dev/YOUR_GCP_PROJECT_ID/aa-labs/<service>`.
- Cloud Run: one service per app (`flights-service`, `booking-service`, `payments-service`, `web`),
  us-central1, wired to Cloud SQL via `--add-cloudsql-instances` + unix-socket `DATABASE_URL`.
  Deploy config lives in `infra/` — see `infra/deploy.md`. Not actually deployed by default; the repo
  stays local-verified.
- Datastream replicates this Postgres database into BigQuery dataset `bronze` for the sibling
  `dataform` repo. Applying `002_fix_double_booking.sql` changes `bookings`' column shape and is a
  deliberate schema-drift teaching moment there — see `docs/facilitator-notes.md`.

## Persona flow

1. **Engineer** (`docs/engineer-lab.md`): reproduce the race with `qa/tests/double-booking.spec.ts`,
   diagnose with Gemini CLI, apply the fix (migration + application code), prove the spec passes,
   open a PR. Does not merge.
2. **Cybersec** (`security/README.md`): SAST (`security/sast/`) → DAST (`security/dast/`) → threat
   model (`security/threat-model.md`) → structured sign-off
   (`security/pr-review-template.md`) pasted into the PR. Does not merge, does not write fixes.
3. **Human**: reads the cybersec sign-off, merges (or sends it back). Only after merge does
   `infra/cloudbuild.yaml` apply to a real deploy.

When asked to work on this repo, identify which persona's lab you're being asked to run and stay
inside that lab's module boundaries — the value of the exercise is in each persona doing only their
part.
