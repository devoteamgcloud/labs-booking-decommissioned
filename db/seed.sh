#!/usr/bin/env bash
# Loads db/seed/seed.sql against $DATABASE_URL.
set -euo pipefail

DATABASE_URL="${DATABASE_URL:-postgres://airasia:airasia@localhost:5432/airasia}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Seeding database ..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$SCRIPT_DIR/seed/seed.sql"
echo "Seed complete."
