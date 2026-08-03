# AirAsia Gemini CLI Labs — Booking Repo

Monorepo (npm workspaces: `services/*` + `web`) for the AirAsia flight-booking demo used in Gemini CLI
training: a flights-service, booking-service (contains a seeded double-booking race condition), and
payments-service, each a standalone Next.js API-route app, plus a `web` frontend, sharing one Postgres
database (`airasia`) that is also the CDC source for a downstream BigQuery/Dataform pipeline
(sibling `dataform` repo).

Three trainee personas move through this repo in sequence:

| Persona | Docs | What they do |
|---|---|---|
| Engineer | [`docs/engineer-lab.md`](docs/engineer-lab.md) | Reproduce the double-booking race with Playwright, diagnose it with Gemini CLI, apply the fix (migration + `booking-service` code), open a PR. |
| Cybersec | [`security/README.md`](security/README.md) | SAST + DAST + threat model against that PR, sign off with `security/pr-review-template.md`. Blocks or approves-with-conditions; never merges. |
| Human | — | Reads the cybersec sign-off, merges. Only then does a real deploy happen. |

See [`GEMINI.md`](GEMINI.md) for full Gemini CLI guidance (architecture, the bug, run commands, GCP
facts) and [`docs/facilitator-notes.md`](docs/facilitator-notes.md) for the answer key + how this
ripples into the data lab.

- [`security/`](security/) — the cybersec persona lab: SAST checklist + runnable scanner
  (`security/sast/`), DAST exploit re-run + IDOR/input-validation probes
  (`security/dast/`), STRIDE threat model, PR review template.
- [`infra/`](infra/) — Cloud Run + Cloud SQL deploy config (`Dockerfile`, `cloudbuild.yaml`) and
  `deploy.md` walkthrough, including how a preview deploy supports DAST-before-merge. Documented,
  not executed — services are verified locally.
- [`db/`](db/) — migrations (`001_init.sql` pre-fix baseline, `002_fix_double_booking.sql` the fix,
  not applied by default) + seed data.
- [`qa/`](qa/) — Playwright suite, including the double-booking exploit
  (`qa/tests/double-booking.spec.ts`) that both the engineer and cybersec labs reuse.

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

### No Docker? Use the local Postgres fallback

If you don't have Docker, use `db/local.mjs` instead — it runs a *real* Postgres server locally via
the `embedded-postgres` npm package (a real per-platform Postgres binary, no Docker required). This
matters because the lab depends on real Postgres semantics (concurrent connections racing on
check-then-insert, `SELECT ... FOR UPDATE`, the partial unique index in migration 002) that
SQLite/PGlite would not reproduce faithfully.

```bash
cp .env.example .env              # DATABASE_URL etc.
npm install                       # downloads a real Postgres binary for your platform (needs
                                   # internet on first install)
npm run db:up:local               # init (first run only) + start Postgres as a local daemon
npm run db:reset:local            # drop+recreate schema, apply 001_init.sql, load seed data
# or, for the fixed schema:
npm run db:reset:fix:local        # drop+recreate schema, apply 001 + 002 (the fix), load seed data

npm run dev:all                   # same as the Docker path from here on
npm run test:e2e

npm run db:down:local             # stop the local Postgres daemon when you're done
```

Everything else (`dev:all`, `test:e2e`, the persona docs) works identically once the database is up
— only the `db:*:local` scripts differ from the Docker path above. Data lives in `.pgdata/`
(gitignored) at the repo root.

## Running everything

```bash
npm install
npm run dev:all      # flights:3001 booking:3002 payments:3003 web:3000, concurrently
npm run test:e2e     # qa/ Playwright suite — double-booking.spec.ts FAILS pre-fix by design
```

Full command reference, GCP facts, and persona details live in [`GEMINI.md`](GEMINI.md).
