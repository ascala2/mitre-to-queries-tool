#!/usr/bin/env bash
# Round 3, R2-L1: bare `next start` must refuse to serve in production; `npm start` (server.ts) must serve.
APP="$(cd "$(dirname "$0")/../../app" && pwd)"; cd "$APP"
LOGS="${QA_LOGS:-/tmp/indexsiren-qa}"; mkdir -p "$LOGS"
DB=postgres://indexsiren:indexsiren@localhost:5432/indexsiren_qa_test
P="APP_ENV=production RESEND_API_KEY=re_dummy_not_used APP_SECRET=r3-prod-secret-0123456789abcdef DATABASE_URL=$DB"
pass=0; fail=0; ok() { if [ "$1" = 1 ]; then pass=$((pass+1)); echo "PASS  $2"; else fail=$((fail+1)); echo "FAIL  $2"; fi; }
env $P timeout 40 npx next start -p 3810 >"$LOGS/r3-bare.log" 2>&1 & bp=$!
for _ in $(seq 1 30); do sleep 1; kill -0 $bp 2>/dev/null || break; done
code=$(curl -s -o /dev/null -w '%{http_code}' localhost:3810/api/health); wait $bp; ec=$?
ok $([ "$code" != 200 ] && grep -q "Refusing to serve" "$LOGS/r3-bare.log" && echo 1 || echo 0) "bare next start + APP_ENV=production refuses (health=$code exit=$ec)"
grep -m1 "Refusing" "$LOGS/r3-bare.log" | cut -c1-200 | sed 's/^/INFO /'
(env $P PORT=3811 npm start >"$LOGS/r3-npmstart.log" 2>&1 &)
for _ in $(seq 1 40); do sleep 1; curl -s -o /dev/null localhost:3811/api/health && break; done
code=$(curl -s -o /dev/null -w '%{http_code}' localhost:3811/api/health)
ok $([ "$code" = 200 ] && echo 1 || echo 0) "npm start + APP_ENV=production serves (health=$code)"
for p in $(pgrep -f server.ts); do tr '\0' '\n' </proc/$p/environ 2>/dev/null | grep -q '^PORT=3811$' && kill $p; done
env APP_ENV=development DATABASE_URL=$DB timeout 40 npx next start -p 3812 >"$LOGS/r3-bare-dev.log" 2>&1 & dp=$!
for _ in $(seq 1 30); do sleep 1; curl -s -o /dev/null localhost:3812/api/health && break; done
code=$(curl -s -o /dev/null -w '%{http_code}' localhost:3812/api/health); kill $dp 2>/dev/null; for p in $(pgrep -f next-server); do tr '\0' '\n' </proc/$p/environ 2>/dev/null | grep -q 'APP_ENV=development' && tr '\0' ' ' </proc/$p/cmdline | grep -q 3812 && kill $p; done
echo "INFO bare next start in development serves: $code (allowed for local work)"
echo; echo "$pass/$((pass+fail)) checks passed"
