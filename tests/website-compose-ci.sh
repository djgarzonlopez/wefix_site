#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export WEFIX_WEBSITE_ENV_FILE="$(mktemp)"
export WEFIX_IMAGE=wefix-website:ci
export WEFIX_CI_HELP_FIXTURE="$PWD/tests/fixtures/help-provider.mjs"
tag=v0.0.1
sha=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
compose=(docker compose --project-name wefix-ci --env-file "$WEFIX_WEBSITE_ENV_FILE" -f deploy/website/compose.yaml -f "$PWD/tests/fixtures/website-compose-ci.yaml")
cleanup() {
  "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  rm -f "$WEFIX_WEBSITE_ENV_FILE"
}
trap cleanup EXIT
cat > "$WEFIX_WEBSITE_ENV_FILE" <<'ENV'
BETTER_AUTH_URL=https://wefix.pics
BETTER_AUTH_TRUSTED_ORIGINS=https://wefix.pics
BETTER_AUTH_SECRET=ci-only-website-secret-never-used-outside-tests-123456789
GOOGLE_CLIENT_ID=ci.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=ci-only-not-a-real-google-client-secret
POSTGRES_PASSWORD=ci-fixture-password
DATABASE_URL=postgresql://wefix:ci-fixture-password@db:5432/wefix
MAI_LOGS_ENVIRONMENT=production
GTM_CONTAINER_ID=GTM-KP4VPD6Z
CHATWOOT_BASE_URL=https://support.rogueterrapin.io
CHATWOOT_HELP_CENTRE_PORTAL_SLUG=wefix
STRIPE_MODE=test
STRIPE_ACCOUNT_ID=acct_ciFixture
STRIPE_SECRET_KEY=sk_test_ciFixture
STRIPE_PUBLISHABLE_KEY=pk_test_ciFixture
STRIPE_WEBHOOK_SECRET=whsec_ciFixture
WEFIX_CREDIT_PACKAGES='[{"id":"small","price":"price_CiFixture","credits":10,"amount":100,"currency":"eur"}]'
ENV
"${compose[@]}" config --quiet
docker build --build-arg "RELEASE_TAG=$tag" --build-arg "RELEASE_SHA=$sha" -t "$WEFIX_IMAGE" .
"${compose[@]}" up -d --wait --wait-timeout 90 db
"${compose[@]}" run --rm --no-deps migrate
"${compose[@]}" up -d --no-deps --no-build website
base=http://127.0.0.1:8082
for i in $(seq 1 45); do
  if curl -fsS "$base/health/ready" >/dev/null; then break; fi
  sleep 1
done
curl -fsS -H 'x-request-id: wefix-ci-ready-0001' "$base/health/ready" |
  python3 -c 'import json,sys; v=json.load(sys.stdin); assert v=={"status":"ok","serviceName":"wefix-website","serviceVersion":"0.0.1","releaseTag":"v0.0.1","releaseSha":"a"*40}'
"${compose[@]}" logs --no-log-prefix website | python3 -c 'import json,sys; rows=[]; exec("for line in sys.stdin:\n try: rows.append(json.loads(line))\n except ValueError: pass"); assert len([r for r in rows if r.get("event")=="health.ready" and r.get("requestId")=="wefix-ci-ready-0001" and r.get("releaseSha")=="a"*40])==1'
"${compose[@]}" exec -T website node -e 'if(process.getuid()===0)process.exit(1);const fs=require("fs");try{fs.writeFileSync("/app/should-not-write","x");process.exit(1)}catch(e){if(!["EROFS","EACCES"].includes(e.code))process.exit(1)}'
test "$(curl -sS -o /dev/null -w '%{http_code}' "$base/")" = 200
test "$(curl -sS -o /dev/null -w '%{http_code}' "$base/help/conversations")" = 303
test "$(curl -sS -o /dev/null -w '%{http_code}' "$base/metrics")" = 404
python3 -I tests/website-http-ci.py
node tests/website-cookie-ci.mjs
# Verify the fixture actually reaches the container before testing the closed gate.
"${compose[@]}" exec -T website node -e 'if(process.env.NODE_ENV!=="production"||process.env.GTM_CONTAINER_ID!=="GTM-KP4VPD6Z")process.exit(1)'
node tests/analytics-image-ci.mjs
node tests/website-browser-ci.mjs
echo WEBSITE_PRODUCTION_IMAGE_ACCEPTANCE=PASS
