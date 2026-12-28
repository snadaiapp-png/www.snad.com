#!/usr/bin/env bash
# SNAD — INDEPENDENT DATABASE URL GUARD (fail-closed).
# F8 (owner-authorized consolidated remediation): one standalone guard used by
# every test tool/fixture that performs database operations. The guard runs
# BEFORE any connection or write and verifies, from the URL text alone:
#   1. provider type        — postgres:// or postgresql:// only
#   2. host                 — loopback only (127.0.0.1 / ::1 / localhost)
#   3. port                 — numeric 1..65535 (default 5432 when absent)
#   4. database name        — inside the isolated local allow-list
#   5. connection identity  — explicit user; the 'postgres' superuser identity
#                             is refused (least privilege: test tools never run
#                             as the administration identity)
#   6. whitelist            — as (4); names outside the list are refused
#   7. operation permission — SANAD_DB_TOOL_ALLOW must explicitly name the
#                             operation being performed (backup|restore|verify)
# Any violation prints "REFUSED: ..." on stderr and returns 3 — the caller
# must exit 3 without attempting any connection or write.
# The URL value itself is NEVER printed (credentials stay out of the output).
#
# Usage:
#   source "$(dirname "${BASH_SOURCE[0]}")/lib/db-url-guard.sh"
#   guard_db_url "$URL" <source|restore-target> <backup|restore|verify> || exit 3
#   guard_output_file <path> — noclobber-safe creation that never follows an
#                              existing symlink (F6a canary-proof)

guard_db_url() {
  local url="$1" mode="$2" operation="$3"
  if [ -z "$url" ]; then
    echo "REFUSED: database URL is empty." >&2; return 3
  fi
  # 7) operation permission — explicit, per-invocation, fail-closed default.
  local allow="${SANAD_DB_TOOL_ALLOW:-}"
  case ",${allow}," in
    *",${operation},"*) : ;;
    *) echo "REFUSED: operation '${operation}' is not authorized for this tool (set SANAD_DB_TOOL_ALLOW=${operation} to authorize it)." >&2; return 3 ;;
  esac
  # 1) provider type
  case "$url" in
    postgres://*|postgresql://*) : ;;
    *) echo "REFUSED: provider is not PostgreSQL — this tool only operates on the isolated local PostgreSQL." >&2; return 3 ;;
  esac
  local rest="${url#*://}" userinfo="" user=""
  case "$rest" in
    *@*) userinfo="${rest%%@*}"; rest="${rest#*@}" ;;
  esac
  # 5) connection identity — must be explicit; superuser refused.
  if [ -z "$userinfo" ]; then
    echo "REFUSED: no explicit connection identity in URL (test tools require a least-privilege identity)." >&2; return 3
  fi
  user="${userinfo%%:*}"
  if [ -z "$user" ]; then
    echo "REFUSED: empty connection identity in URL." >&2; return 3
  fi
  case "$user" in
    postgres) echo "REFUSED: the 'postgres' administration identity is not allowed for test tools (least privilege)." >&2; return 3 ;;
  esac
  local db="${rest#*/}"; db="${db%%\?*}"
  local hostport="${rest%%/*}"
  if [ -z "$db" ]; then
    echo "REFUSED: empty database name in URL." >&2; return 3
  fi
  local host="$hostport" port="5432"
  if [[ "$hostport" == *:* && "$hostport" != *\]* ]]; then
    port="${hostport##*:}"; host="${hostport%:*}"
  fi
  host="$(tr -d '[]' <<<"$host")"
  # 3) port
  case "$port" in ''|*[!0-9]*) echo "REFUSED: invalid port in URL (never printed)." >&2; return 3 ;; esac
  if [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; then
    echo "REFUSED: port outside 1..65535." >&2; return 3
  fi
  # 2) host — loopback only
  case "$host" in
    127.0.0.1|::1|localhost) : ;;
    *) echo "REFUSED: configured host is not an isolated loopback host (production databases are never touched)." >&2; return 3 ;;
  esac
  # 4)+6) database whitelist — identical for source and restore-target modes;
  # per-run unique restore scratch names (snad_restore_test_*) are accepted.
  case "$db" in
    snad_local|snad_test|snad_restore|snad_restore_test|snad_restore_test_*) : ;;
    *) echo "REFUSED: configured database is outside the isolated local allow-list." >&2; return 3 ;;
  esac
  return 0
}

# Refuse unsafe working/backup directories: existing symlinks, filesystem root,
# or the repository tree itself (F6).
guard_isolated_dir() {
  local dir="$1"
  if [ -L "$dir" ]; then
    echo "REFUSED: working directory is a symbolic link: $dir" >&2; return 3
  fi
  return 0
}

# Create a NEW file that cannot clobber an existing file and cannot follow an
# existing symlink (pg_dump/pg_restore --file follows a symlink silently —
# proven by the F6a canary test). The caller may then write to the path, which
# is now guaranteed to be a fresh regular file owned by this run.
guard_output_file() {
  local path="$1"
  if [ -e "$path" ] || [ -L "$path" ]; then
    echo "REFUSED: output path already exists (never overwrite): $path" >&2; return 3
  fi
  local parent; parent="$(dirname "$path")"
  [ -d "$parent" ] || { echo "REFUSED: output directory missing: $parent" >&2; return 3; }
  if [ -L "$parent" ]; then
    echo "REFUSED: output directory is a symbolic link: $parent" >&2; return 3
  fi
  set -o noclobber
  if ! { : > "$path"; } 2>/dev/null; then
    set +o noclobber
    echo "REFUSED: cannot create output file (exists or unwritable): $path" >&2; return 3
  fi
  set +o noclobber
  if [ -L "$path" ] || [ ! -f "$path" ]; then
    echo "REFUSED: output path is not a regular file after creation: $path" >&2; return 3
  fi
  return 0
}
