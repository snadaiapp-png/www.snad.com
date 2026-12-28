#!/usr/bin/env bash
# SNAD TEST TOOL — repo-tree guarded backup fixture (F7c/F8/F6d, owner-authorized
# consolidated remediation). Implements the db-backup.sh contract expected by
# scripts/restore-verify-run.sh. This copy lives INSIDE the repository so it is
# delivered with every evidence package; it is test tooling, separate from the
# operational runtime (runs only against the isolated local PostgreSQL with an
# explicitly authorized operation).
# Contract: DATABASE_URL (source), PG_DUMP (binary path), $1 = backup dir.
# Output must contain a snad-db-*.dump filename and "sha256: <64hex>".
# Independent guard (F8): provider/host/port/database/identity/whitelist and
# operation permission are verified BEFORE any connection or write; violations
# exit 3 with zero side effects. Dump names are unique per invocation and never
# overwrite an existing file or follow a symlink (F6a/F6d).
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../lib/db-url-guard.sh
source "$SCRIPT_DIR/../lib/db-url-guard.sh"
umask 077

BACKUP_DIR="${1:?usage: db-backup.sh <backup-dir>}"
[ -n "${DATABASE_URL:-}" ] || { echo "REFUSED: DATABASE_URL missing" >&2; exit 2; }

# Independent guard — before any connection or write.
guard_db_url "$DATABASE_URL" source backup || exit 3
guard_isolated_dir "$BACKUP_DIR" || exit 3

DUMP_BIN="${PG_DUMP:-pg_dump}"
command -v "$DUMP_BIN" >/dev/null 2>&1 || { echo "REFUSED: pg_dump binary not found: $DUMP_BIN" >&2; exit 2; }
mkdir -p "$BACKUP_DIR"

# Unique per-invocation name (pid + nanosecond clock) — same-second concurrent
# invocations cannot collide (F6d). Never overwrite an existing path (F6d) and
# never follow an existing symlink (F6a): guard_output_file creates the file
# with noclobber before pg_dump writes into it.
STAMP="$(date +%Y%m%dT%H%M%S)-$$-$(date +%s%N)"
DUMP="$BACKUP_DIR/snad-db-$STAMP.dump"
guard_output_file "$DUMP" || exit 3

# partial-failure integrity (F6): a failed dump never leaves a partial or
# empty file behind, and healthy backups in the same directory are untouched
# (unique names — nothing was ever overwritten). Condition context so set -e
# does not exit before the cleanup runs.
if ! "$DUMP_BIN" "$DATABASE_URL" --format=custom --no-owner --file "$DUMP"; then
  rm -f "$DUMP"
  echo "FAIL: pg_dump failed — no dump written" >&2
  exit 1
fi
SHA=$(sha256sum "$DUMP" | awk '{print $1}')
echo "backup written: $DUMP"
echo "dump_size_bytes=$(stat -c %s "$DUMP")"
echo "sha256: $SHA"
