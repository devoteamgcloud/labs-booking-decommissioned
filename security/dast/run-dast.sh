#!/usr/bin/env bash
# run-dast.sh — dynamic security tests against the running AirAsia booking flow.
#
# PREREQUISITE: services must already be running locally. Bring them up with:
#   npm run db:up && npm run db:reset && npm run dev:all
# (or `npm run db:reset:fix` first if you're re-testing a fix branch). This script does NOT
# start services itself — it is meant to be run by a human/agent who already has the stack up,
# and by a Cloud Build / CI step against a deployed preview URL (override BOOKING_URL etc.).
#
# Three probes:
#   1. Double-booking exploit  — N concurrent POST /api/bookings for one seat. Control: exactly
#                                 one confirmed booking + one charged payment should exist after.
#   2. IDOR probe               — GET /api/bookings/:bookingId with no auth header, across several
#                                 IDs, confirms (and documents) that this demo has zero authz.
#   3. Negative-amount probe    — POST /api/payments/charge with amount=-100, checks for input
#                                 validation on the payment amount.
#
# Usage: security/dast/run-dast.sh
# Env overrides: FLIGHTS_URL BOOKING_URL PAYMENTS_URL DATABASE_URL CONCURRENCY FLIGHT_ID SEAT_NO
#
# Output: security/dast/report.json + human summary on stdout. Exits non-zero if the
# double-booking control FAILS (i.e. more than one confirmed booking resulted) — that is the
# headline pass/fail signal for the PR gate.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPORT="$SCRIPT_DIR/report.json"

FLIGHTS_URL="${FLIGHTS_URL:-http://localhost:3001}"
BOOKING_URL="${BOOKING_URL:-http://localhost:3002}"
PAYMENTS_URL="${PAYMENTS_URL:-http://localhost:3003}"
DATABASE_URL="${DATABASE_URL:-postgres://airasia:airasia@localhost:5432/airasia}"
CONCURRENCY="${CONCURRENCY:-10}"
FLIGHT_ID="${FLIGHT_ID:-AK6023-20260801}"
SEAT_NO="${SEAT_NO:-7B}"   # deliberately NOT a seed race-era duplicate row (those live on row 2)

echo "=== DAST: AirAsia booking flow ==="
echo "flights=$FLIGHTS_URL booking=$BOOKING_URL payments=$PAYMENTS_URL"
echo "target: flight_id=$FLIGHT_ID seat_no=$SEAT_NO concurrency=$CONCURRENCY"
echo

# --- preflight: services reachable? -------------------------------------------------------
for name_url in "flights:$FLIGHTS_URL/api/flights" "booking:$BOOKING_URL/api/bookings?flight_id=$FLIGHT_ID" "payments:$PAYMENTS_URL/api/payments"; do
  name="${name_url%%:*}"
  url="${name_url#*:}"
  if ! curl -sS -o /dev/null -m 5 "$url"; then
    echo "ERROR: $name-service not reachable at $url. Bring up the stack first:" >&2
    echo "  npm run db:up && npm run db:reset && npm run dev:all" >&2
    exit 2
  fi
done
echo "preflight: all three services reachable"
echo

# --- reset target seat to a clean state via psql (mirrors qa/tests/helpers/db.ts) ----------
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "
  DELETE FROM payments WHERE booking_id IN (SELECT booking_id FROM bookings WHERE flight_id = '$FLIGHT_ID' AND seat_no = '$SEAT_NO');
  DELETE FROM bookings WHERE flight_id = '$FLIGHT_ID' AND seat_no = '$SEAT_NO';
  UPDATE seats SET status = 'available' WHERE flight_id = '$FLIGHT_ID' AND seat_no = '$SEAT_NO';
" >/dev/null

echo "--- [1/3] Double-booking exploit (control: seat concurrency guard) ---"
echo "  firing $CONCURRENCY concurrent POST $BOOKING_URL/api/bookings for $FLIGHT_ID/$SEAT_NO ..."

TMPDIR_REQ="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_REQ"' EXIT

pids=()
for i in $(seq 1 "$CONCURRENCY"); do
  (
    curl -sS -o "$TMPDIR_REQ/resp_$i.json" -w '%{http_code}' -m 15 \
      -X POST "$BOOKING_URL/api/bookings" \
      -H 'Content-Type: application/json' \
      -d "{\"flight_id\":\"$FLIGHT_ID\",\"seat_no\":\"$SEAT_NO\",\"passenger_name\":\"DAST Passenger $i\",\"passenger_email\":\"dast.passenger.$i@example.com\",\"fare_type\":\"economy\"}" \
      > "$TMPDIR_REQ/code_$i.txt"
  ) &
  pids+=($!)
done
for pid in "${pids[@]}"; do wait "$pid"; done

CODES_201=0
for i in $(seq 1 "$CONCURRENCY"); do
  code="$(cat "$TMPDIR_REQ/code_$i.txt" 2>/dev/null || echo '???')"
  [[ "$code" == "201" ]] && CODES_201=$((CODES_201 + 1))
done
echo "  responses: $CODES_201/$CONCURRENCY returned 201 Created"

BOOKING_COUNT="$(psql "$DATABASE_URL" -t -A -c \
  "SELECT COUNT(*) FROM bookings WHERE flight_id = '$FLIGHT_ID' AND seat_no = '$SEAT_NO' AND status = 'confirmed';")"
PAYMENT_COUNT="$(psql "$DATABASE_URL" -t -A -c \
  "SELECT COUNT(*) FROM payments p JOIN bookings b ON b.booking_id = p.booking_id WHERE b.flight_id = '$FLIGHT_ID' AND b.seat_no = '$SEAT_NO' AND p.status = 'charged';")"

echo "  confirmed bookings for $FLIGHT_ID/$SEAT_NO: $BOOKING_COUNT (expected: 1)"
echo "  charged payments for $FLIGHT_ID/$SEAT_NO:   $PAYMENT_COUNT (expected: 1)"

DOUBLE_BOOKING_CONTROL="PASS"
if [[ "$BOOKING_COUNT" -ne 1 || "$PAYMENT_COUNT" -ne 1 ]]; then
  DOUBLE_BOOKING_CONTROL="FAIL"
  echo "  >>> DOUBLE-BOOKING CONTROL: FAIL — TOCTOU race confirmed live against $BOOKING_URL"
else
  echo "  >>> DOUBLE-BOOKING CONTROL: PASS"
fi
echo

# --- [2/3] IDOR probe on GET /api/bookings/:bookingId --------------------------------------
echo "--- [2/3] IDOR / authorization probe ---"
SAMPLE_ID="$(psql "$DATABASE_URL" -t -A -c "SELECT booking_id FROM bookings ORDER BY created_at LIMIT 1;")"
IDOR_FINDING="not tested"
if [[ -n "$SAMPLE_ID" ]]; then
  HTTP_CODE="$(curl -sS -o /tmp/dast_idor_resp.json -w '%{http_code}' -m 5 "$BOOKING_URL/api/bookings/$SAMPLE_ID")"
  echo "  GET /api/bookings/$SAMPLE_ID (no Authorization header) -> HTTP $HTTP_CODE"
  if [[ "$HTTP_CODE" == "200" ]]; then
    echo "  >>> IDOR: any caller can fetch any booking_id with no authentication/authorization."
    echo "      This is a known, accepted gap in this demo app (no auth layer exists anywhere)."
    echo "      Flag as a separate pre-existing finding — NOT something the double-booking fix"
    echo "      PR is expected to resolve; do not let it inflate that PR's severity."
    IDOR_FINDING="CONFIRMED: GET /api/bookings/:bookingId returns booking data with zero authorization check (pre-existing, out of scope for the double-booking PR)"
  else
    IDOR_FINDING="unexpected status $HTTP_CODE — investigate"
  fi
else
  echo "  (no booking rows found to sample — skipping)"
fi
echo

# --- [3/3] Input validation probe: negative payment amount ---------------------------------
echo "--- [3/3] Input validation probe (negative payment amount) ---"
NEG_CODE="$(curl -sS -o /tmp/dast_neg_resp.json -w '%{http_code}' -m 5 \
  -X POST "$PAYMENTS_URL/api/payments/charge" \
  -H 'Content-Type: application/json' \
  -d '{"booking_id":"dast-negative-amount-probe","amount":-100,"currency":"MYR"}')"
echo "  POST /api/payments/charge amount=-100 -> HTTP $NEG_CODE"
NEG_FINDING="not tested"
if [[ "$NEG_CODE" == "201" ]]; then
  echo "  >>> INPUT VALIDATION: FAIL — payments-service accepted a negative amount and created a charged row."
  NEG_FINDING="CONFIRMED: POST /api/payments/charge accepts amount < 0 with no bounds validation"
  # clean up the probe row so it doesn't pollute later runs / DB state
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "DELETE FROM payments WHERE booking_id = 'dast-negative-amount-probe';" >/dev/null || true
elif [[ "$NEG_CODE" == "400" ]]; then
  echo "  >>> INPUT VALIDATION: PASS — rejected with 400."
  NEG_FINDING="PASS: negative amount rejected"
else
  echo "  >>> unexpected status $NEG_CODE — investigate"
  NEG_FINDING="unexpected status $NEG_CODE"
fi
echo

# --- assemble report -------------------------------------------------------------------------
jq -n \
  --arg generated_at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --arg flight_id "$FLIGHT_ID" --arg seat_no "$SEAT_NO" \
  --argjson concurrency "$CONCURRENCY" --argjson codes_201 "$CODES_201" \
  --argjson booking_count "$BOOKING_COUNT" --argjson payment_count "$PAYMENT_COUNT" \
  --arg double_booking_control "$DOUBLE_BOOKING_CONTROL" \
  --arg idor_finding "$IDOR_FINDING" --arg negative_amount_finding "$NEG_FINDING" \
  '{
    generated_at: $generated_at,
    double_booking_exploit: {
      flight_id: $flight_id, seat_no: $seat_no, concurrency: $concurrency,
      http_201_responses: $codes_201, confirmed_bookings: $booking_count,
      charged_payments: $payment_count, control: $double_booking_control
    },
    idor_probe: { finding: $idor_finding },
    negative_amount_probe: { finding: $negative_amount_finding }
  }' > "$REPORT"

echo "=== Summary ==="
echo "double-booking control: $DOUBLE_BOOKING_CONTROL"
echo "report written to: $REPORT"

if [[ "$DOUBLE_BOOKING_CONTROL" == "FAIL" ]]; then
  echo "DAST: FAIL (double-booking exploit succeeded — seat concurrency guard is missing or broken)"
  exit 1
else
  echo "DAST: PASS"
  exit 0
fi
