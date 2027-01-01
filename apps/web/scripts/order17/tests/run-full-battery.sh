#!/bin/bash
# ORDER 17-R3 — full local evidence battery under ONE unified Run ID.
# Every phase writes its raw log + exit code into the same run directory;
# harness evidence JSONs are written into <run>/evidence from the SAME round
# (log<->evidence binding enforced by build-meta.mjs).
#
# R3 additions over the R2 battery:
#   - 02b-transition-9to10 (append-only incremental correction onto the R2 lineage)
#   - 03-prepare-share-db + 03b-quotation-share-proof (migration-10 DB-plane proof)
#   - 07b-commercial-journeys (20 journeys / 58 steps with persisted-effect proofs)
#   - 07c/07d RTM API (103/195 surface contract) + 76-page sweep
#   - 07e-lighthouse (7 pages incl. the tokenized quotation share view)
#   - the APP process gets its OWN fresh DR reference envelope (dr-reference-app)
#     — inheriting the unit envelope caused the R2-era checkout/quotation 422
#     contradictions (RESTORE_PENDING ref.hwm > db.hwm); closed at the root here.
set -u
cd "$(dirname "$0")"           # apps/web/scripts/order17/tests
WEB_DIR=$(cd ../../.. && pwd)  # apps/web
REPO_DIR=$(cd "$WEB_DIR/../.." && pwd)  # repo root
PG=/tmp/my-project/work/pg17/bin

RUN_ID="ORDER17-R3-$(date -u +%Y%m%dT%H%M%SZ)"
OUT="${SANAD_BATTERY_OUT:-$REPO_DIR/../evidence/$RUN_ID}"
EV="$OUT/evidence"
mkdir -p "$EV"
export SANAD_RUN_ID="$RUN_ID"
cd "$WEB_DIR"

echo "== RUN_ID: $RUN_ID"
echo "== OUT: $OUT"

run_phase() { # run_phase <logname> <command...>
  local log="$1"; shift
  echo "== [$log] $*"
  ( "$@" ) > "$OUT/$log" 2>&1
  echo $? > "$OUT/${log%.log}.exit"
  tail -2 "$OUT/$log" | sed 's/^/   | /'
}

# ---------------------------------------------------------------- identity --
{
  echo "run_id=$RUN_ID"
  echo "utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "commit=$(git -C "$REPO_DIR" rev-parse HEAD)"
  echo "tree=$(git -C "$REPO_DIR" rev-parse HEAD^{tree})"
  echo "branch=$(git -C "$REPO_DIR" rev-parse --abbrev-ref HEAD)"
  echo "git_version=$(git --version)"
  echo "node=$(node --version) npm=$(npm --version)"
  echo "postgres=$($PG/postgres --version | cut -d' ' -f1-2)"
  echo "pushed=false (local battery only — no push in this phase)"
} > "$OUT/00-git-identity.log" 2>&1
echo "0" > "$OUT/00-git-identity.exit"

# ------------------------------------------------------------- environment --
export SANAD_TEST_PGHOST=127.0.0.1
export SANAD_TEST_PGPORT=55432
export PAYMENTS_MODE=OFF

# DR reference database for the unit battery (dedicated, disposable)
$PG/psql -h 127.0.0.1 -p 55432 -U postgres -q -c "DROP DATABASE IF EXISTS sanad_dr_ref" -c "CREATE DATABASE sanad_dr_ref" \
  > "$OUT/03-prepare-dr-db.log" 2>&1 && echo 0 > "$OUT/03-prepare-dr-db.exit" || echo 1 > "$OUT/03-prepare-dr-db.exit"
export SANAD_DR_TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:55432/sanad_dr_ref"
export SANAD_DR_DB_ID="unit-battery-$RUN_ID"
export SANAD_DR_HMAC_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
# fresh DR reference FILE store per run — a stale envelope from a previous run
# is by design REFUSED (RESTORE_GATE_REFERENCE_FOREIGN, fail-closed); each
# battery round gets its own isolated reference directory (test-env separation)
rm -rf "$OUT/dr-reference"; mkdir -p "$OUT/dr-reference"
export SANAD_DR_REFERENCE_DIR="$OUT/dr-reference"

# --------------------------------------------------------------- 01/02/02b --
run_phase 01-order17-b8b13.log \
  node scripts/order17/tests/run-b8-b13.mjs --db sanad_order17_e2e --out "$EV"
run_phase 02-transition-2to10.log \
  node scripts/order17/tests/run-transition-proof.mjs --mode 2to10 --db sanad_order17_trans
# transition evidence is written to <repo>/download/ORDER17-EVIDENCE — bind BOTH
# transitions of THIS round into the run evidence directory
LATEST_2TO10=$(ls -t "$REPO_DIR/download/ORDER17-EVIDENCE"/migration-transition-2to10-*.json 2>/dev/null | head -1)
if [ -n "$LATEST_2TO10" ]; then cp "$LATEST_2TO10" "$EV/"; else echo "TRANSITION-EVIDENCE-MISSING (2to10)" >> "$OUT/02-transition-2to10.log"; echo 1 > "$OUT/02-transition-2to10.exit"; fi
run_phase 02b-transition-9to10.log \
  node scripts/order17/tests/run-transition-proof.mjs --mode 9to10 --db sanad_order17_trans9
LATEST_9TO10=$(ls -t "$REPO_DIR/download/ORDER17-EVIDENCE"/migration-transition-9to10-*.json 2>/dev/null | head -1)
if [ -n "$LATEST_9TO10" ]; then cp "$LATEST_9TO10" "$EV/"; else echo "TRANSITION-EVIDENCE-MISSING (9to10)" >> "$OUT/02b-transition-9to10.log"; echo 1 > "$OUT/02b-transition-9to10.exit"; fi
run_phase 03-settlement-concurrency.log \
  node scripts/order17/tests/run-settlement-concurrency.mjs --db sanad_order17_setc --out "$EV"

# dedicated disposable cluster for the Supabase-faithful migrator proof (55433)
rm -rf "$REPO_DIR/../pg-proof-data"; mkdir -p "$REPO_DIR/../pg-proof-sock"
$PG/initdb -D "$REPO_DIR/../pg-proof-data" -U postgres -A trust -E UTF8 --locale=C > "$OUT/12a-initdb-proof.log" 2>&1 && echo 0 > "$OUT/12a-initdb-proof.exit" || echo 1 > "$OUT/12a-initdb-proof.exit"
$PG/pg_ctl -D "$REPO_DIR/../pg-proof-data" -o "-k $REPO_DIR/../pg-proof-sock -p 55433 -c listen_addresses=127.0.0.1" -l "$OUT/12b-proof-cluster.log" start > /dev/null 2>&1 && echo 0 > "$OUT/12b-proof-cluster.exit" || echo 1 > "$OUT/12b-proof-cluster.exit"
$PG/pg_isready -h 127.0.0.1 -p 55433 >> "$OUT/12b-proof-cluster.log" 2>&1
run_phase 12-migrator-proof.log \
  env SUPABASE_PROOF_EVIDENCE="$EV/migration-supabase-proof.json" node scripts/order17/tests/supabase-migrator-proof.mjs
$PG/pg_ctl -D "$REPO_DIR/../pg-proof-data" stop -m fast > /dev/null 2>&1 || true
run_phase 13-migration-closure.log \
  node scripts/order17/tests/run-migration-closure.mjs --db sanad_closure

# ----------------------------------------------------------- static checks --
run_phase 10a-prisma-generate.log npx prisma generate
run_phase 10-typecheck.log npm run typecheck
run_phase 11-lint.log npm run lint

# ---------------------------------------------------------- unit database --
run_phase 03-prepare-unit-db.log node scripts/order17/prepare-unit-db.mjs --db sanad_unit
UNIT_JSON=$(sed -n '/^{/,$p' "$OUT/03-prepare-unit-db.log" | head -40)
UNIT_APP_URL=$(printf '%s' "$UNIT_JSON" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(JSON.parse(s).env.APP_DATABASE_URL||'')}catch(e){console.log('')}})")
UNIT_SEED_URL=$(printf '%s' "$UNIT_JSON" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(JSON.parse(s).env.SANAD_SEED_DATABASE_URL||'')}catch(e){console.log('')}})")
if [ -z "$UNIT_APP_URL" ]; then echo "UNIT DB PREP FAILED"; exit 1; fi
# RLS proof now that sanad_unit exists
run_phase 14-rls-proof.log node scripts/order17/tests/run-rls-proof.mjs --db sanad_unit --out "$EV"

# ------------------------------------------------------------------- unit --
( export APP_DATABASE_URL="$UNIT_APP_URL" DATABASE_URL="$UNIT_APP_URL" DIRECT_URL="$UNIT_APP_URL" \
         SANAD_SEED_DATABASE_URL="$UNIT_SEED_URL" SANAD_DB_SCOPE="slug:snad-demo" PAYMENTS_MODE=OFF \
         SANAD_DR_TEST_DATABASE_URL SANAD_DR_DB_ID SANAD_DR_HMAC_KEY \
         SANAD_TEST_PGHOST SANAD_TEST_PGPORT
  npm run test:unit ) > "$OUT/04-unit.log" 2>&1
echo $? > "$OUT/04-unit.exit"
tail -4 "$OUT/04-unit.log" | sed 's/^/   | /'

# ------------------------------------------------------ share DB + proof ----
run_phase 03-prepare-share-db.log node scripts/order17/prepare-unit-db.mjs --db sanad_r3_share
run_phase 03b-quotation-share-proof.log \
  node scripts/order17/tests/run-quotation-share-proof.mjs --db sanad_r3_share --out "$EV"

# ------------------------------------------------------------------ build --
run_phase 05-build.log npm run build

# ------------------------------------------------------- e2e app database --
run_phase 03-prepare-app-db.log node scripts/order17/prepare-unit-db.mjs --db sanad_app
APP_JSON=$(sed -n '/^{/,$p' "$OUT/03-prepare-app-db.log" | head -40)
APP_URL=$(printf '%s' "$APP_JSON" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(JSON.parse(s).env.APP_DATABASE_URL||'')}catch(e){console.log('')}})")
[ -z "$APP_URL" ] && { echo "E2E DB PREP FAILED"; exit 1; }
AUTH_URL="${APP_URL/sanad_app:sanad-ci-synthetic-app/sanad_authenticator:sanad-ci-synthetic-authenticator}"

# ------------------------------------------------------------------- e2e --
# ORDER 17-R3 restore-gate runtime posture: the APP process runs with its OWN
# fresh DR reference envelope (dr-reference-app) + its own DR db id — never
# the unit envelope (inheriting it left ref.hwm > db.hwm and the gate refused
# checkout/quotation allocations with RESTORE_PENDING → the R2-era 422s).
( export DATABASE_URL="$APP_URL" APP_DATABASE_URL="$APP_URL" DIRECT_URL="$APP_URL" \
         SANAD_AUTH_DATABASE_URL="$AUTH_URL" SANAD_DB_SCOPE="slug:snad-demo" PAYMENTS_MODE=OFF \
         SANAD_DR_TEST_DATABASE_URL SANAD_DR_HMAC_KEY \
         SANAD_DR_DB_ID="app-battery-$RUN_ID" \
         SANAD_DR_REFERENCE_DIR="$OUT/dr-reference-app"
  rm -rf "$OUT/dr-reference-app"; mkdir -p "$OUT/dr-reference-app"
  npm run start > "$OUT/06-e2e-server.log" 2>&1 & echo $! > "$OUT/06-e2e-server.pid" )
SERVER_PID=$(cat "$OUT/06-e2e-server.pid")
for i in $(seq 1 60); do
  curl -s -o /dev/null -m 2 http://127.0.0.1:3000/ && break
  sleep 1
done
curl -s -o /dev/null -w "server_http=%{http_code}\n" http://127.0.0.1:3000/ >> "$OUT/06-e2e-server.log" 2>&1
( export SNAD_E2E_EXTERNAL=1 DATABASE_URL="$APP_URL" APP_DATABASE_URL="$APP_URL" DIRECT_URL="$APP_URL" \
         SANAD_AUTH_DATABASE_URL="$AUTH_URL" SANAD_DB_SCOPE="slug:snad-demo" PAYMENTS_MODE=OFF \
         SANAD_DR_TEST_DATABASE_URL SANAD_DR_HMAC_KEY \
         SANAD_DR_DB_ID="app-battery-$RUN_ID" SANAD_DR_REFERENCE_DIR="$OUT/dr-reference-app"
  npx playwright test --retries=0 ) > "$OUT/07-e2e.log" 2>&1
echo $? > "$OUT/07-e2e.exit"

# ------------------------------------------------------------ journeys/RTM --
( export DATABASE_URL="$APP_URL" APP_DATABASE_URL="$APP_URL" DIRECT_URL="$APP_URL" \
         SANAD_AUTH_DATABASE_URL="$AUTH_URL" SANAD_DB_SCOPE="slug:snad-demo" PAYMENTS_MODE=OFF \
         SANAD_DR_TEST_DATABASE_URL SANAD_DR_HMAC_KEY \
         SANAD_DR_DB_ID="app-battery-$RUN_ID" SANAD_DR_REFERENCE_DIR="$OUT/dr-reference-app"
  node scripts/order17/tests/run-commercial-journeys.mjs --base http://127.0.0.1:3000 --out "$EV" ) > "$OUT/07b-commercial-journeys.log" 2>&1
echo $? > "$OUT/07b-commercial-journeys.exit"

( export DATABASE_URL="$APP_URL" APP_DATABASE_URL="$APP_URL" DIRECT_URL="$APP_URL" \
         SANAD_AUTH_DATABASE_URL="$AUTH_URL" SANAD_DB_SCOPE="slug:snad-demo" PAYMENTS_MODE=OFF \
         SANAD_DR_TEST_DATABASE_URL SANAD_DR_HMAC_KEY \
         SANAD_DR_DB_ID="app-battery-$RUN_ID" SANAD_DR_REFERENCE_DIR="$OUT/dr-reference-app"
  node scripts/order17/tests/run-rtm-api-tests.mjs --base http://127.0.0.1:3000 --out "$EV" ) > "$OUT/07c-rtm-api.log" 2>&1
echo $? > "$OUT/07c-rtm-api.exit"

( export DATABASE_URL="$APP_URL" APP_DATABASE_URL="$APP_URL" DIRECT_URL="$APP_URL" \
         SANAD_AUTH_DATABASE_URL="$AUTH_URL" SANAD_DB_SCOPE="slug:snad-demo" PAYMENTS_MODE=OFF \
         SANAD_DR_TEST_DATABASE_URL SANAD_DR_HMAC_KEY \
         SANAD_DR_DB_ID="app-battery-$RUN_ID" SANAD_DR_REFERENCE_DIR="$OUT/dr-reference-app"
  node scripts/order17/tests/run-rtm-page-sweep.mjs --base http://127.0.0.1:3000 --out "$EV" ) > "$OUT/07d-rtm-page-sweep.log" 2>&1
echo $? > "$OUT/07d-rtm-page-sweep.exit"

( export DATABASE_URL="$APP_URL" APP_DATABASE_URL="$APP_URL" DIRECT_URL="$APP_URL" \
         SANAD_AUTH_DATABASE_URL="$AUTH_URL" SANAD_DB_SCOPE="slug:snad-demo" PAYMENTS_MODE=OFF \
         SANAD_DR_TEST_DATABASE_URL SANAD_DR_HMAC_KEY \
         SANAD_DR_DB_ID="app-battery-$RUN_ID" SANAD_DR_REFERENCE_DIR="$OUT/dr-reference-app"
  node scripts/order17/tests/run-lighthouse-battery.mjs --base http://127.0.0.1:3000 --out "$EV" ) > "$OUT/07e-lighthouse.log" 2>&1
echo $? > "$OUT/07e-lighthouse.exit"

# server teardown (kill npm wrapper + next-server child, free :3000)
kill "$SERVER_PID" 2>/dev/null || true
pkill -f "next start" 2>/dev/null || true
pkill -f "next-server" 2>/dev/null || true
sleep 1
if command -v fuser >/dev/null 2>&1; then fuser -k 3000/tcp 2>/dev/null || true; fi
tail -3 "$OUT/07-e2e.log" | sed 's/^/   | /'

# -------------------------------------------------------------- npm audit --
run_phase 08-npm-audit.log npm audit --omit=dev || true

# ------------------------------------------------------------------- meta --
run_phase 15-meta.log node scripts/order17/tests/build-meta.mjs --out "$OUT" --run-id "$RUN_ID"

echo "== DONE: $OUT"
ls "$OUT"
