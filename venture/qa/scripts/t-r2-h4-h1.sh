#!/usr/bin/env bash
# Round 2: H4 with the SHIPPED default proxy config, bare `next start` behaviour, and H1 (.env.example as-is).
# Run from anywhere after `npm run build` in venture/app. Uses ports 3600-3800. Contacts no external host.
set -uo pipefail
APP="$(cd "$(dirname "$0")/../../app" && pwd)"
LOGS="${QA_LOGS:-/tmp/indexsiren-qa}"; mkdir -p "$LOGS"
DB=postgres://indexsiren:indexsiren@localhost:5432/indexsiren_qa_test
pass=0; fail=0
ok() { if [ "$1" = 1 ]; then pass=$((pass+1)); echo "PASS  $2"; else fail=$((fail+1)); echo "FAIL  $2"; fi; }
waitport() { for _ in $(seq 1 60); do curl -s -o /dev/null "localhost:$1/api/health" && return 0; sleep 1; done; return 1; }
burst() { # port, n, mode(spoof|plain) -> prints statuses of n instant-check POSTs (invalid URL: no crawl, still rate-limited)
  local out=""; for i in $(seq 1 "$2"); do
    if [ "$3" = spoof ]; then h="x-forwarded-for: 198.18.$((RANDOM%250)).$i"; else h="x-qa: 1"; fi
    out="$out $(curl -s -o /dev/null -w '%{http_code}' -X POST "localhost:$1/api/instant-check" -H 'content-type: application/json' -H "$h" -d '{"url":"http://127.0.0.1/"}')"
  done; echo "$out"; }
clear_rl() { psql -q "$DB" -c "delete from rate_limits where key like 'instant:%' or key like 'login:%'"; }
cd "$APP"

# ---- H4: npm start (server.ts) with TRUSTED_PROXY_HOPS unset, and =1
for hops in unset 1; do
  clear_rl
  if [ $hops = unset ]; then (env -u TRUSTED_PROXY_HOPS APP_ENV=development DATABASE_URL=$DB APP_URL=http://localhost:3600 APP_SECRET=r2-secret-0123456789abcdef PORT=3600 npm start >"$LOGS/r2-h4-$hops.log" 2>&1 &)
  else (APP_ENV=development DATABASE_URL=$DB APP_URL=http://localhost:3600 APP_SECRET=r2-secret-0123456789abcdef TRUSTED_PROXY_HOPS=1 PORT=3600 npm start >"$LOGS/r2-h4-$hops.log" 2>&1 &); fi
  waitport 3600 || echo "server on 3600 did not start"
  s=$(burst 3600 7 spoof); echo "INFO hops=$hops spoofed-XFF statuses:$s"
  n429=$(echo "$s" | tr ' ' '\n' | grep -c 429)
  ok $([ "$(echo $s | cut -d' ' -f6)" = 429 ] && echo 1 || echo 0) "H4 npm start TRUSTED_PROXY_HOPS=$hops: spoofed X-Forwarded-For cannot bypass instant-check limit (6th -> 429; got $n429 x 429)"
  clear_rl
  # magic-link per-IP limit (20/h): 22 distinct emails, each with a fresh spoofed XFF
  codes=""; for i in $(seq 1 22); do codes="$codes $(curl -s -o /dev/null -w '%{http_code}' -X POST localhost:3600/api/auth/request -H 'content-type: application/json' -H "x-forwarded-for: 198.19.1.$i" -d "{\"email\":\"r2-h4-$hops-$i@example.com\"}")"; done
  ok $([ "$(echo $codes | cut -d' ' -f21)" = 429 ] && echo 1 || echo 0) "H4 npm start hops=$hops: magic-link per-IP limit holds with spoofed XFF (21st -> 429):$codes"
  pkill -f "PORT=3600" ; for p in $(pgrep -f "server.ts"); do tr '\0' '\n' </proc/$p/environ 2>/dev/null | grep -q '^PORT=3600$' && kill $p; done; sleep 2
done

# ---- bare `next start` (documented as unsupported for production)
clear_rl
(APP_ENV=development DATABASE_URL=$DB APP_URL=http://localhost:3650 APP_SECRET=r2-secret-0123456789abcdef npx next start -p 3650 >"$LOGS/r2-bare.log" 2>&1 &)
waitport 3650
s=$(burst 3650 7 spoof); echo "INFO bare next start spoofed statuses:$s (bypass expected: documented unsupported)"
grep -n "next start" README.md | sed 's/^/INFO README: /'
for p in $(pgrep -f "next start -p 3650"); do kill $p; done; for p in $(pgrep -f next-server); do tr '\0' '\n' </proc/$p/environ 2>/dev/null | grep -q 'localhost:3650' && kill $p; done; sleep 1
# APP_ENV=production + bare next start: does it refuse? (it should at least enforce config)
APP_ENV=production RESEND_API_KEY=re_dummy APP_SECRET=r2-secret-0123456789abcdef DATABASE_URL=$DB timeout 25 npx next start -p 3660 >"$LOGS/r2-bare-prod.log" 2>&1 &
sleep 12; code=$(curl -s -o /dev/null -w '%{http_code}' localhost:3660/api/health); echo "INFO bare next start in APP_ENV=production health=$code (no refusal => relies on docs)"; wait 2>/dev/null

# ---- H1: .env.example copied as-is
cp .env "$LOGS/env.backup" 2>/dev/null || true
cp .env.example .env
(env -i PATH="$PATH" HOME="$HOME" PORT=3700 npm start >"$LOGS/r2-h1-web.log" 2>&1 &)
sleep 15
code=$(curl -s -o /dev/null -w '%{http_code}' localhost:3700/api/health)
grep -q "Refusing to start" "$LOGS/r2-h1-web.log"; refused=$?
ok $([ $refused = 0 ] && [ "$code" != 200 ] && echo 1 || echo 0) "H1 web (npm start) refuses to boot with .env.example as-is (health=$code)"
grep -m3 -E "Refusing|RESEND|APP_SECRET" "$LOGS/r2-h1-web.log" | sed 's/^/INFO /'
(env -i PATH="$PATH" HOME="$HOME" timeout 20 npm run worker >"$LOGS/r2-h1-worker.log" 2>&1); wc=$?
grep -q "Refusing to start" "$LOGS/r2-h1-worker.log"; ok $([ $? = 0 ] && echo 1 || echo 0) "H1 worker refuses to boot with .env.example as-is (exit=$wc)"
for p in $(pgrep -f server.ts); do tr '\0' '\n' </proc/$p/environ 2>/dev/null | grep -q '^PORT=3700$' && kill $p; done
# now with the two required values supplied: boots, and dev endpoints 404
(env -i PATH="$PATH" HOME="$HOME" PORT=3700 RESEND_API_KEY=re_dummy_not_used MAIL_POSTAL_ADDRESS="QA Co, 1 Test St" APP_SECRET=r2-prod-secret-0123456789abcdef DATABASE_URL=$DB npm start >"$LOGS/r2-h1-web2.log" 2>&1 &)
waitport 3700
for p in /api/dev/emails /dev/emails "/billing/mock-checkout?session=x"; do c=$(curl -s -o /dev/null -w '%{http_code}' "localhost:3700$p"); ok $([ "$c" = 404 ] && echo 1 || echo 0) "H1 .env.example + required secrets: $p -> 404 (got $c)"; done
# boot with a placeholder secret must also refuse
for p in $(pgrep -f server.ts); do tr '\0' '\n' </proc/$p/environ 2>/dev/null | grep -q '^PORT=3700$' && kill $p; done; sleep 1
(env -i PATH="$PATH" HOME="$HOME" PORT=3710 RESEND_API_KEY=re_dummy DATABASE_URL=$DB npm start >"$LOGS/r2-h1-web3.log" 2>&1 &)
sleep 15; c=$(curl -s -o /dev/null -w '%{http_code}' localhost:3710/api/health)
ok $([ "$c" != 200 ] && echo 1 || echo 0) "H1 refuses with template APP_SECRET (change-me...) even when RESEND set (health=$c)"
for p in $(pgrep -f server.ts); do tr '\0' '\n' </proc/$p/environ 2>/dev/null | grep -q '^PORT=3710$' && kill $p; done
cp "$LOGS/env.backup" .env 2>/dev/null || true
echo; echo "$pass/$((pass+fail)) checks passed"
