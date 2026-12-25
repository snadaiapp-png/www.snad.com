#!/usr/bin/env bash
# SNAD TEST TOOL — repo-tree guarded restore fixture (F7c/F8, owner-authorized
# consolidated remediation). Implements the db-restore.sh contract expected by
# scripts/restore-verify-run.sh. This copy lives INSIDE the repository so it is
# delivered with every evidence package; it is test tooling, separate from the
# operational runtime (runs only against the isolated local PostgreSQL with an
# explicitly authorized operation).
# Contract: $1 = dump file; env RESTORE_DATABASE_URL, optional RESTORE_SHA256,
# PG_RESTORE (binary path), PSQL (binary path). Restores into the target,
# enforces the checksum gate when RESTORE_SHA256 is provided, validates FKs.
# Independent guard (F8): provider/host/port/database/identity/whitelist and
# operation permission are verified BEFORE any connection or write; violations
# exit 3 with zero side effects.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../lib/db-url-guard.sh
source "$SCRIPT_DIR/../lib/db-url-guard.sh"
umask 077

DUMP="${1:?usage: db-restore.sh <dump-file>}"
[ -n "${RESTORE_DATABASE_URL:-}" ] || { echo "REFUSED: RESTORE_DATABASE_URL missing" >&2; exit 2; }
RESTORE_BIN="${PG_RESTORE:-pg_restore}"
PSQL_BIN="${PSQL:-psql}"
[ -f "$DUMP" ] || { echo "REFUSED: dump file not found: $DUMP" >&2; exit 2; }

# Independent guard — before any connection or write.
guard_db_url "$RESTORE_DATABASE_URL" restore-target restore || exit 3

echo "checksum gate:"
ACTUAL=$(sha256sum "$DUMP" | awk '{print $1}')
if [ -n "${RESTORE_SHA256:-}" ]; then
  if [ "$ACTUAL" != "$RESTORE_SHA256" ]; then
    echo "CHECKSUM MISMATCH — refusing restore" >&2; exit 4
  fi
  echo "checksum OK (matches expected sha256)"
else
  echo "checksum recorded (no expected value provided)"
fi
"$RESTORE_BIN" --dbname="$RESTORE_DATABASE_URL" --no-owner --exit-on-error "$DUMP"
FK=$("$PSQL_BIN" "$RESTORE_DATABASE_URL" -v ON_ERROR_STOP=1 -tA -c "SELECT count(*) FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace;")
echo "fk_constraints=$FK"
echo "RESTORE OK"
