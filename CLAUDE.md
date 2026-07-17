# CLAUDE.md — AirAsia Booking Repo

Project-local instructions for Claude Code in this repo. Mirrors the operator's global rules — apply
these here specifically, in addition to (never instead of) whatever the global config says.

## Skills

For any skill-shaped task (planning, TDD, debugging, brainstorming, git worktrees, code review,
finishing a branch, etc.), always use the `superpowers` skills rather than improvising an equivalent
workflow from scratch.

## Parallel work

Always use `git worktree` + `tmux` when working on more than one thing in this repo at once — e.g.
running the engineer-lab fix in one worktree while the cybersec-lab review runs against a checked-out
copy of the PR branch in another. Don't run parallel work in a single working tree with stashing.

## Git conventions

- Conventional Commits (`fix:`, `feat:`, `docs:`, `chore:`, etc.), scoped where useful
  (`fix(booking): ...`). Trunk is `main`.
- Conventional branch names (`feature/...`, `hotfix/...`, `fix/...`). The engineer-lab fix branch is
  documented as `hotfix/booking-double-booking-race` in `docs/engineer-lab.md` — keep that naming if
  you're following that lab.
- Never merge your own PR as the engineer or cybersec persona — both labs are explicit that a human
  performs the merge after the cybersec sign-off. See `security/README.md`.

## Python

If any Python tooling is ever added to this repo (currently none — it's an all-TypeScript/Next.js
monorepo), always use `uv` for environment/dependency management, `ruff` for lint/format, and
`pydantic` for data validation/models.

## GCP

Always use the `gcloud` CLI for anything touching Google Cloud in this repo (Artifact Registry, Cloud
Run, Cloud SQL, Secret Manager — see `infra/deploy.md`). The default/playground GCP project for this
work is `YOUR_GCP_PROJECT_ID`, region `us-central1`. Do not invent a different project ID.

## Repo-specific guardrails

- Do not modify `services/*` or `web/*` outside of the exact scope described in
  `docs/engineer-lab.md` Module 4 (the booking-service route handler fix). Those apps are the
  intentionally-seeded, already-verified subject of the training labs.
- Do not apply `db/migrations/002_fix_double_booking.sql` by default — `npm run db:reset` /
  `npm run db:migrate` intentionally leave it out. Only apply it via `--with-fix` as part of the
  engineer lab.
- Do not run a real `gcloud builds submit` / Cloud Run deploy from this repo unless a human
  explicitly asks for it — `infra/` is deploy *documentation and config*, verified for coherence, not
  something to execute unattended.
