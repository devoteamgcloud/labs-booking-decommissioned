# AirAsia × Gemini CLI — Facilitator Run-of-Show ✈️

One incident, three personas, one training. A **double-booking race condition** in the booking
platform is the single root cause; each persona uses **Gemini CLI** to diagnose and fix their slice,
then goes through a **PR discussion**. Humans do the merge — that's the deliberate human-in-the-loop
moment.

> Two repos (GitHub org `devoteamgcloud`):
> - **[my-aa-geminicli-labs-booking](https://github.com/devoteamgcloud/my-aa-geminicli-labs-booking)** — Engineer + Cybersec (Next.js services, web, QA, security, infra)
> - **[my-aa-geminicli-labs-dataform](https://github.com/devoteamgcloud/my-aa-geminicli-labs-dataform)** — Data (BigQuery bronze/silver/gold via Dataform)
>
> GCP playground project: `YOUR_GCP_PROJECT_ID` (region `us-central1`).

---

## The story (one root cause → three labs)

```
                       booking-service POST /api/bookings
                       (TOCTOU: check seat, then INSERT — no txn/lock/unique)
                                     │
              10 concurrent requests for one seat
                                     │
                 ┌───────────────────┼─────────────────────┐
                 ▼                   ▼                       ▼
        ENGINEER LAB          CYBERSEC LAB              DATA LAB
   duplicate confirmed     review the fix PR         duplicate rows replicate
   bookings + double       before deploy:            via Datastream CDC into
   charges. Fix the race   SAST + DAST + threat      bronze → gold double-counts.
   (txn / idempotency /    model. The fix must       Fix silver dedup. The fix's
   unique index).          hold under the exploit.   new columns (idempotency_key,
        │                        │                    booking_version) drift bronze.
        │                        │                            │
        └──── the fix adds idempotency_key + booking_version ─┘
              → Datastream propagates them → schema drift downstream
```

The engineer's fix is what *causes* the data persona's schema-drift problem — that's the thread that
ties the personas into one narrative.

---

## Architecture (what's deployed)

- **flights-service** (:3001) — seat inventory. **booking-service** (:3002) — creates bookings ⚠️ *bug lives here*. **payments-service** (:3003) — charges. **web** (:3000) — search → seat map → book → pay. `booking → flights + payments` (the buggy service depends on the other two).
- **Cloud SQL Postgres** `aa-labs-pg` (`YOUR_GCP_PROJECT_ID:us-central1:aa-labs-pg`, db `airasia`) is the OLTP store and the **CDC source**.
- **Datastream** stream `aa-labs-cdc` (RUNNING, merge mode) replicates Postgres → BigQuery **`bronze`** (`bronze.public_*`, exposed as clean views `bronze.bookings|flights|seats|payments`).
- **Dataform** builds `silver.*` and `gold.revenue_daily` / `gold.seat_utilization`, with assertions in `aa_labs_assertions`.

## GitHub issues (the trainee tickets)
- Engineer: booking **#1** — double-booking under concurrency.
- Cybersec: booking **#2** — security review required before deploy.
- Data: dataform **#1** — gold double-counts + bronze schema drift.

---

## Timeline (≈ half-day)

| # | Module | Persona | Outcome |
|---|--------|---------|---------|
| 0 | Setup & orientation | all | clone both repos, `npm install`, `npm run db:up && db:reset`, read GEMINI.md |
| 1 | Reproduce the incident | Engineer | run `npm run test:e2e` → `double-booking.spec.ts` **fails** (10 bookings for 1 seat) |
| 2 | Diagnose + fix with Gemini CLI | Engineer | fix the TOCTOU race; apply `db/migrations/002`; spec **passes** → open PR |
| 3 | Security gate on the PR | Cybersec | `security/sast` + `security/dast` on the patched build; threat model; post verdict on booking #2 |
| 4 | Merge (human) → deploy | facilitator | human merges once cybersec signs off; `infra/cloudbuild.yaml` deploys |
| 5 | Downstream fallout | Data | `dataform run` → `assert_unique_confirmed_seat` **fails**, `gold.revenue_daily`=1990 vs 995; fix silver dedup + drift; assertions **green** |
| 6 | Debrief | all | one root cause, three fixes, one PR discipline |

---

## Persona quick-starts

### 👷 Engineer — `docs/engineer-lab.md`
1. `npm run db:up && npm run db:reset && npm run dev:all`
2. `npm run test:e2e` → watch `double-booking.spec.ts` fail (observed **10 confirmed bookings / 10 charges** for one seat).
3. Gemini CLI: *"Bookings for the same seat are being created twice under load. Find the race in `services/booking-service` and fix it so only one confirmed booking per seat is possible, without breaking the happy path."*
4. Apply the transaction/idempotency fix + `db/migrations/002_fix_double_booking.sql`; re-run → green. Open PR.

### 🔒 Cybersec — `security/README.md`
1. On the engineer's fix PR: `bash security/sast/run-sast.sh` (expects the TOCTOU flagged CRITICAL pre-fix).
2. Deploy the patched build to preview, then `bash security/dast/run-dast.sh` — the concurrency exploit must now **hold** (one booking). Also runs IDOR + input-validation probes.
3. Refresh `security/threat-model.md`; post the verdict from `security/pr-review-template.md` on booking #2. **Only then** does a human merge.

### 📊 Data — dataform repo `docs/data-lab.md`
1. `dataform run` → `assert_unique_confirmed_seat` fails (5 dupe seats); `gold.revenue_daily`=**1990** vs correct **995** (2× double-count).
2. Gemini CLI: *"gold.revenue_daily double-counts because silver keeps race-era duplicate bookings, and bronze just drifted with new `idempotency_key`/`booking_version` columns. Fix `definitions/silver/bookings.sqlx` to dedup per seat and reconcile the schema."*
3. Re-run → gold back to 995, assertions green. Reference: `docs/solution/silver_bookings_fixed.sqlx`.

---

## Facilitator reset (between cohorts)
- Booking: `npm run db:reset` (reloads seed incl. the 5 race-era duplicate seats; leaves `002` unapplied).
- Data: re-run Datastream backfill or reset the Cloud SQL `bookings` table to seed; `dataform run` rebuilds silver/gold in the double-counting state.
- Keep both repos on `main` in the pre-fix (buggy) state; trainees branch with `feature/...`.

See `docs/facilitator-notes.md` (this repo) and the dataform repo's `docs/facilitator-notes.md` for the expected fix diffs and answer keys.
