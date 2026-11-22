#!/bin/bash
# Deploy JMC EDU to Vercel prod. FAIL-CLOSED: aborts before any deploy unless the
# persisted staging link is exactly the authorized edutrack project/team AND the
# Vercel API confirms that project id maps to name "edutrack" in the same team.
# Never re-links silently; run scripts/link-edutrack.sh explicitly if the link is missing.
set -euo pipefail
cd "$(dirname "$0")/.."
APK=public/JMC-EDU.apk
EXPECT=7891b182d094f9dce77ecbfb16ee651bcb16c33a9ccff2720da2e434230abbae
WANT_PROJECT=prj_jA0rfE6yBvXa1VrXInL5vBhBAVwi
WANT_TEAM=team_71XTlMdfzIGwJnjc0iIsfGUF
WANT_NAME=edutrack
[ -f "$APK" ] || { echo "PRE-DEPLOY FAIL: $APK missing"; exit 1; }
ACTUAL=$(sha256sum "$APK" | cut -d' ' -f1)
[ "$ACTUAL" = "$EXPECT" ] || { echo "PRE-DEPLOY FAIL: APK sha256 $ACTUAL != expected $EXPECT"; exit 1; }
[ -f .vercel/project.json ] || { echo "PRE-DEPLOY FAIL: repo .vercel/project.json missing - run scripts/link-edutrack.sh first"; exit 1; }
STAGE=/tmp/deploy-edutrack
rm -rf "$STAGE"; mkdir -p "$STAGE"
cp -r api public package.json vercel.json .vercel "$STAGE"/
[ -f "$STAGE/$APK" ] || { echo "PRE-DEPLOY FAIL: APK not staged"; exit 1; }
cd "$STAGE"
# Fail-closed target verification (no deploy may happen before every check passes)
[ -f .vercel/project.json ] || { echo "PRE-DEPLOY FAIL: no persisted .vercel/project.json link"; exit 1; }
LINKED_P=$(python3 -c 'import json;print(json.load(open(".vercel/project.json")).get("projectId",""))')
LINKED_T=$(python3 -c 'import json;print(json.load(open(".vercel/project.json")).get("orgId",""))')
[ "$LINKED_P" = "$WANT_PROJECT" ] || { echo "PRE-DEPLOY FAIL: linked project $LINKED_P != $WANT_PROJECT - aborting, NOT relinking"; exit 1; }
[ "$LINKED_T" = "$WANT_TEAM" ] || { echo "PRE-DEPLOY FAIL: linked team $LINKED_T != $WANT_TEAM - aborting"; exit 1; }
API_JSON=$(curl -sf -H "Authorization: Bearer $VERCEL_TOKEN" "https://api.vercel.com/v9/projects/$WANT_PROJECT") || { echo "PRE-DEPLOY FAIL: API lookup of $WANT_PROJECT failed"; exit 1; }
API_NAME=$(printf '%s' "$API_JSON" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("name",""))')
[ "$API_NAME" = "$WANT_NAME" ] || { echo "PRE-DEPLOY FAIL: API project name $API_NAME != $WANT_NAME - aborting"; exit 1; }
echo "TARGET VERIFIED: $WANT_NAME ($WANT_PROJECT) team $WANT_TEAM"
rm -f .env.local
DEPLOY_URL=$(npx vercel@latest deploy --prod --yes --token "$VERCEL_TOKEN")
printf '%s\n' "$DEPLOY_URL"
case "$DEPLOY_URL" in https://edutrack-*.vercel.app) ;; *) echo "DEPLOY FAIL: unexpected deployment URL"; exit 1;; esac
DEPLOY_JSON=$(curl -sf -H "Authorization: Bearer $VERCEL_TOKEN" "https://api.vercel.com/v13/deployments/${DEPLOY_URL#https://}")
printf '%s' "$DEPLOY_JSON" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("projectId")=="prj_jA0rfE6yBvXa1VrXInL5vBhBAVwi" and d.get("ownerId")=="team_71XTlMdfzIGwJnjc0iIsfGUF" and d.get("readyState")=="READY" and d.get("target")=="production", "Deployment target mismatch"'
# This retained canonical alias is not an automatically assigned project domain.
npx vercel@latest alias set "$DEPLOY_URL" edutrack-two-mauve.vercel.app --token "$VERCEL_TOKEN" --scope "$WANT_TEAM"
sleep 3
CODE=$(curl -s -o /tmp/apk-live-check.apk -w '%{http_code}' https://edutrack-two-mauve.vercel.app/JMC-EDU.apk)
LIVE=$(sha256sum /tmp/apk-live-check.apk | cut -d' ' -f1)
[ "$CODE" = 200 ] && [ "$LIVE" = "$EXPECT" ] || { echo "POST-DEPLOY FAIL: APK live check code=$CODE sha=$LIVE"; exit 1; }
curl -sf https://edutrack-two-mauve.vercel.app/app.js -o /tmp/edutrack-live-app.js
cmp public/app.js /tmp/edutrack-live-app.js || { echo "POST-DEPLOY FAIL: canonical app.js differs"; exit 1; }
echo "DEPLOY OK: canonical app.js and APK sha256 verified"
