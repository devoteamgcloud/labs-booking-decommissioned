#!/usr/bin/env bash
# Applies DB migrations against $DATABASE_URL.
#
# Usage: db/migrate.sh [--with-fix]
#   (no args)    applies 001_init.sql only (the default, pre-fix baseline)
#   --with-fix   also applies 002_fix_double_booking.sql ("THE FIX")
set -euo pipefail

DATABASE_URL="${DATABASE_URL:-postgres://airasia:airasia@localhost:5432/airasia}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATIONS_DIR="$SCRIPT_DIR/migrations"

WITH_FIX=false
for arg in "$@"; do
  case "$arg" in
    --with-fix) WITH_FIX=true ;;
    *) echo "Unknown argument: $arg" >&2; exit 1 ;;
  esac
done

echo "Applying 001_init.sql ..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/001_init.sql"

if [ "$WITH_FIX" = true ]; then
  echo "Applying 002_fix_double_booking.sql (THE FIX) ..."
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/002_fix_double_booking.sql"
fi

echo "Migrations complete."
