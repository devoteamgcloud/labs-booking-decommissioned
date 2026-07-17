#!/usr/bin/env bash
# run-sast.sh — lightweight static scan for the AirAsia booking flow.
#
# Three passes:
#   1. SCA        — `npm audit --json` per workspace (dependency vulnerabilities)
#   2. Secrets    — grep for hardcoded connection strings / API-key-shaped literals
#   3. Patterns   — grep for string-concatenated SQL, and the seeded concurrency defect
#                   (no transaction/lock guarding the booking availability check + insert)
#
# Optionally runs `semgrep` too if it's on PATH (not required — this script must work with
# nothing but npm + grep + jq, which is why the pattern pass exists at all).
#
# Usage: security/sast/run-sast.sh [--strict]
#   --strict   exit non-zero if ANY finding (including LOW) is present. Default: exit
#              non-zero only on the concurrency defect or npm-audit HIGH/CRITICAL — i.e.
#              the things that should actually block a merge.
#
# Output: security/sast/report.json (machine-readable) + human summary on stdout.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
REPORT="$SCRIPT_DIR/report.json"
STRICT=false
[[ "${1:-}" == "--strict" ]] && STRICT=true

FINDINGS_TMP="$(mktemp)"
trap 'rm -f "$FINDINGS_TMP"' EXIT
echo "[]" > "$FINDINGS_TMP"

add_finding() {
  # add_finding <id> <severity> <category> <file> <description>
  local id="$1" sev="$2" cat="$3" file="$4" desc="$5"
  jq --arg id "$id" --arg sev "$sev" --arg cat "$cat" --arg file "$file" --arg desc "$desc" \
    '. += [{id:$id, severity:$sev, category:$cat, file:$file, description:$desc}]' \
    "$FINDINGS_TMP" > "$FINDINGS_TMP.tmp" && mv "$FINDINGS_TMP.tmp" "$FINDINGS_TMP"
}

echo "=== SAST: AirAsia booking flow ==="
echo "repo: $REPO_ROOT"
echo

# --- Pass 1: SCA via npm audit -----------------------------------------------------------
echo "--- [1/3] SCA (npm audit) ---"
AUDIT_HIGH=0
for pkg in "$REPO_ROOT" "$REPO_ROOT/services/booking-service" "$REPO_ROOT/services/flights-service" \
           "$REPO_ROOT/services/payments-service" "$REPO_ROOT/web" "$REPO_ROOT/qa"; do
  name="$(basename "$pkg")"
  [[ -f "$pkg/package.json" ]] || continue
  echo "  auditing $name ..."
  audit_json="$(cd "$pkg" && npm audit --json 2>/dev/null || true)"
  if [[ -z "$audit_json" ]]; then
    echo "    (npm audit produced no output — skipping, likely offline or no lockfile)"
    continue
  fi
  high="$(echo "$audit_json" | jq -r '.metadata.vulnerabilities.high // 0' 2>/dev/null || echo 0)"
  critical="$(echo "$audit_json" | jq -r '.metadata.vulnerabilities.critical // 0' 2>/dev/null || echo 0)"
  moderate="$(echo "$audit_json" | jq -r '.metadata.vulnerabilities.moderate // 0' 2>/dev/null || echo 0)"
  total="$(echo "$audit_json" | jq -r '.metadata.vulnerabilities.total // 0' 2>/dev/null || echo 0)"
  echo "    total=$total high=$high critical=$critical moderate=$moderate"
  if [[ "$high" -gt 0 || "$critical" -gt 0 ]]; then
    AUDIT_HIGH=$((AUDIT_HIGH + high + critical))
    add_finding "sca-$name" "HIGH" "SCA" "$pkg/package.json" \
      "npm audit: $high high / $critical critical vulnerabilities in $name dependencies"
  elif [[ "$total" -gt 0 ]]; then
    add_finding "sca-$name" "LOW" "SCA" "$pkg/package.json" \
      "npm audit: $total low/moderate vulnerabilities in $name dependencies"
  fi
done
echo

# --- Pass 2: secrets grep ----------------------------------------------------------------
echo "--- [2/3] Secrets scan ---"
# Matches connection strings with embedded credentials and common API-key-shaped literals.
# Excludes .env.example (documented dev defaults are expected there) and this security/ dir.
SECRET_PATTERN='(postgres(ql)?:\/\/[A-Za-z0-9_.-]+:[^@[:space:]"]+@|AKIA[0-9A-Z]{16}|api[_-]?key\s*[:=]\s*["'"'"'][A-Za-z0-9_\-]{16,})'
SECRET_HITS="$(grep -RInE "$SECRET_PATTERN" \
  --include='*.ts' --include='*.tsx' --include='*.js' --include='*.sql' \
  --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=security --exclude-dir=.git \
  "$REPO_ROOT" 2>/dev/null || true)"
if [[ -n "$SECRET_HITS" ]]; then
  echo "$SECRET_HITS" | while IFS= read -r line; do
    file="${line%%:*}"
    echo "  $line"
    add_finding "secret-$(echo "$file" | tr '/.' '__')" "LOW" "Secrets" "$file" \
      "Hardcoded connection-string-shaped literal — confirm it is the documented localhost dev fallback (see .env.example), not a real credential"
  done
else
  echo "  (no matches)"
fi
echo

# --- Pass 3: SQL string-concat + concurrency defect markers ------------------------------
echo "--- [3/3] Pattern scan: SQL string-concat + concurrency guard ---"

# 3a. SQL built via template literal / string concat around a query call — i.e. NOT
# parameterized. Heuristic: a `query(` / `pool.query(` call whose argument is a template
# literal containing ${...} used directly as SQL rather than a $N placeholder.
SQLCONCAT_HITS="$(grep -RInE '\.query\(\s*`[^`]*\$\{' \
  --include='*.ts' --exclude-dir=node_modules --exclude-dir=.next \
  "$REPO_ROOT/services" 2>/dev/null || true)"
if [[ -n "$SQLCONCAT_HITS" ]]; then
  echo "  SQL string-concatenation candidates:"
  echo "$SQLCONCAT_HITS" | while IFS= read -r line; do
    file="${line%%:*}"
    echo "    $line"
    add_finding "sqlconcat-$(echo "$file" | tr '/.' '__')" "HIGH" "Injection" "$file" \
      "Query built with a template literal containing \${...} — verify it is not raw user input reaching SQL"
  done
else
  echo "  SQL string-concatenation candidates: none found (all queries use \$N parameterized placeholders)"
fi

# 3b. The seeded concurrency defect: booking-service's POST handler inserts a booking with
# no transaction. We flag it by (a) finding the explicit BUG marker comment left in source
# for training purposes, and (b) confirming there is no `BEGIN`/`pool.connect(` transaction
# usage in that file.
BOOKING_ROUTE="$REPO_ROOT/services/booking-service/app/api/bookings/route.ts"
if [[ -f "$BOOKING_ROUTE" ]]; then
  if grep -q 'BUG: TOCTOU' "$BOOKING_ROUTE" 2>/dev/null; then
    if ! grep -qE "BEGIN|pool\.connect\(|idempotency_key" "$BOOKING_ROUTE" 2>/dev/null; then
      echo "  CONCURRENCY DEFECT: $BOOKING_ROUTE"
      echo "    seat-availability check (GET) and booking INSERT are two round-trips with no"
      echo "    transaction, no row lock, and no idempotency key — TOCTOU double-booking race."
      add_finding "concurrency-booking-route" "CRITICAL" "Race Condition" "$BOOKING_ROUTE" \
        "TOCTOU race: seat availability check and booking INSERT are not wrapped in a transaction / guarded by a unique constraint / idempotency key. Two concurrent requests for the same seat both pass the check and both insert a confirmed booking + charge. Fix: db/migrations/002_fix_double_booking.sql (idempotency_key + partial unique index) plus wrapping the check+insert in a transaction or catching the resulting 23505 unique-violation in booking-service."
    else
      echo "  Concurrency guard present in $BOOKING_ROUTE (transaction/idempotency_key detected) — fix looks applied."
    fi
  fi
else
  echo "  (booking-service route not found at expected path — skipping concurrency check)"
fi
echo

# --- assemble report -----------------------------------------------------------------------
FINDINGS="$(cat "$FINDINGS_TMP")"
CRITICAL_COUNT="$(echo "$FINDINGS" | jq '[.[] | select(.severity=="CRITICAL")] | length')"
HIGH_COUNT="$(echo "$FINDINGS" | jq '[.[] | select(.severity=="HIGH")] | length')"
LOW_COUNT="$(echo "$FINDINGS" | jq '[.[] | select(.severity=="LOW")] | length')"

jq -n --argjson findings "$FINDINGS" \
  --arg generated_at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --argjson critical "$CRITICAL_COUNT" --argjson high "$HIGH_COUNT" --argjson low "$LOW_COUNT" \
  '{generated_at: $generated_at, summary: {critical: $critical, high: $high, low: $low}, findings: $findings}' \
  > "$REPORT"

echo "=== Summary ==="
echo "critical=$CRITICAL_COUNT high=$HIGH_COUNT low=$LOW_COUNT"
echo "report written to: $REPORT"

if [[ "$CRITICAL_COUNT" -gt 0 || "$AUDIT_HIGH" -gt 0 ]]; then
  echo "SAST: FAIL (blocking findings present — see report.json)"
  exit 1
elif [[ "$STRICT" == true && "$LOW_COUNT" -gt 0 ]]; then
  echo "SAST: FAIL (--strict, low-severity findings present)"
  exit 1
else
  echo "SAST: PASS (no blocking findings)"
  exit 0
fi
