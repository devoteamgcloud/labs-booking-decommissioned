#!/usr/bin/env bash
# Drops and recreates the `public` schema, then runs migrate + seed.
#
# Usage: db/reset.sh [--with-fix]
#   (no args)    reset to the pre-fix baseline (001 only) + seed
#   --with-fix   also apply 002_fix_double_booking.sql before seeding
set -euo pipefail

DATABASE_URL="${DATABASE_URL:-postgres://airasia:airasia@localhost:5432/airasia}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Dropping and recreating schema public ..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"

"$SCRIPT_DIR/migrate.sh" "$@"
"$SCRIPT_DIR/seed.sh"

echo "Reset complete."
