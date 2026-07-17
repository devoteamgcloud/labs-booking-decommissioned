# Deploy — manual gcloud walkthrough

This documents how you *would* deploy this repo to Cloud Run in `YOUR_GCP_PROJECT_ID` /
`us-central1`, and how a preview deploy is what actually lets the cybersec persona run DAST against
a real running PR branch before merge. **Nothing here has been executed as part of building this
repo** — services are already verified locally (`npm run dev:all` + `qa/tests/*.spec.ts`); this is
infra-as-documentation, ready to run, not a deploy that happened.

## Prerequisites (one-time, per project)

```bash
# Confirm you're pointed at the right project.
gcloud config set project YOUR_GCP_PROJECT_ID

# Enable the APIs this pipeline needs.
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  sqladmin.googleapis.com \
  secretmanager.googleapis.com

# Artifact Registry repo for the four images.
gcloud artifacts repositories create aa-labs \
  --repository-format=docker \
  --location=us-central1 \
  --description="AirAsia Gemini CLI labs — booking repo images"

# Cloud SQL instance (if it doesn't already exist — the training environment's instance is
# YOUR_GCP_PROJECT_ID:us-central1:aa-labs-pg, db `airasia`; skip this if it's already provisioned).
gcloud sql instances create aa-labs-pg \
  --database-version=POSTGRES_15 \
  --region=us-central1 \
  --tier=db-f1-micro
gcloud sql databases create airasia --instance=aa-labs-pg
gcloud sql users create airasia --instance=aa-labs-pg --password='<pick-a-real-password>'
```

### Create the `DATABASE_URL` secret

Cloud Run env vars are literal strings — they can't shell-expand a password at deploy time — so the
full connection string (including the password) is stored once in Secret Manager and mounted into
each service via `--set-secrets` (see `infra/cloudbuild.yaml`):

```bash
printf 'postgres://airasia:<the-password>@/airasia?host=/cloudsql/YOUR_GCP_PROJECT_ID:us-central1:aa-labs-pg' \
  | gcloud secrets create aa-labs-database-url --data-file=-

# Grant the Cloud Run runtime service account access:
gcloud secrets add-iam-policy-binding aa-labs-database-url \
  --member="serviceAccount:$(gcloud projects describe YOUR_GCP_PROJECT_ID --format='value(projectNumber)')-compute@developer.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"
```

## Submit the build

```bash
gcloud builds submit --config infra/cloudbuild.yaml \
  --substitutions=_REGION=us-central1,_AR_REPO=aa-labs,_INSTANCE_CONNECTION_NAME=YOUR_GCP_PROJECT_ID:us-central1:aa-labs-pg
```

This runs `security/sast/run-sast.sh` as the `security-gate` step, builds+pushes all four images,
then deploys `flights-service` and `payments-service` first, captures their Cloud Run URLs, deploys
`booking-service` wired to both plus Cloud SQL, captures its URL too, and finally deploys `web`
wired to all three. Every backend service also gets `--add-cloudsql-instances` for the Postgres unix
socket. See `infra/cloudbuild.yaml` for the full step-by-step.

If the `security-gate` step fails (e.g. because the double-booking defect is still present — the
`run-sast.sh` concurrency-pattern check treats it as CRITICAL), the build stops before any image is
built. That's the "gate runs in Cloud Build before deploy" story referenced in
`security/README.md` — it's a coarse, automatable safety net; the substantive review (DAST, threat
model, human sign-off) happens earlier, on the PR itself, per the next section.

## Preview/staging deploy — how the cybersec DAST-before-merge story actually works

The gate in `security/README.md` says DAST runs against **real running services** before the PR
merges. A Cloud Build step in the *default* `cloudbuild.yaml` (which only runs after merge) can't do
that — by the time it runs, the PR is already merged. In a real setup this repo would add a second,
narrower Cloud Build trigger:

1. **Trigger**: on pull_request (not on push to `main`), using a trigger like
   `gcloud builds triggers create github --repo-name=... --pull-request-pattern='^main$' --build-config=infra/cloudbuild.yaml`
   but pointed at a preview-only config (or the same file with `--substitutions=_REGION=...` and a
   `--tag=pr-${_PR_NUMBER}` on each `gcloud run deploy`, using `--no-traffic` so it doesn't affect
   the live service).
2. **Deploy**: the four images build and deploy as tagged revisions
   (`booking-service---pr-123`, etc.) receiving 0% of production traffic — Cloud Run gives every
   revision its own stable URL regardless of traffic split.
3. **DAST**: the cybersec persona (or the trigger itself, as a follow-up step) points
   `security/dast/run-dast.sh` at the preview URLs:
   ```bash
   BOOKING_URL=https://booking-service---pr-123-<hash>-uc.a.run.app \
   FLIGHTS_URL=https://flights-service---pr-123-<hash>-uc.a.run.app \
   PAYMENTS_URL=https://payments-service---pr-123-<hash>-uc.a.run.app \
   DATABASE_URL=<preview DB or a dedicated seeded schema> \
     security/dast/run-dast.sh
   ```
   (For a real preview environment you'd point this at a disposable Cloud SQL database seeded the
   same way as local dev — reusing production data for DAST probes is not appropriate.)
4. **Sign-off**: the cybersec persona pastes `security/pr-review-template.md`, filled in with this
   preview run's real output, into the PR. A human reads it and merges (or doesn't).
5. Only after merge does the *default* `cloudbuild.yaml` in this file run and promote real traffic.

This repo does not wire up the actual trigger (out of scope — GCP project/trigger provisioning is an
operational step, not something to run unattended from this training repo) but the shape above is
what "the cybersec gate runs before deploy" means concretely: a tagged, no-traffic preview revision,
not the production Cloud Run URL.

## Rollback

```bash
gcloud run services update-traffic booking-service --region=us-central1 --to-revisions=<previous-revision>=100
```

## Local Docker sanity check (no GCP calls)

```bash
docker build -f infra/Dockerfile --build-arg WORKSPACE=booking-service --build-arg PORT=3002 \
  -t booking-service:local .
docker run --rm -p 3002:3002 \
  -e DATABASE_URL=postgres://airasia:airasia@host.docker.internal:5432/airasia \
  -e FLIGHTS_URL=http://host.docker.internal:3001 \
  -e PAYMENTS_URL=http://host.docker.internal:3003 \
  booking-service:local
```
