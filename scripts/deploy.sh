#!/bin/bash
# Deploy JMC EDU to Vercel prod. Fails before deploying if the APK artifact is missing or corrupted.
set -euo pipefail
cd "$(dirname "$0")/.."
APK=public/JMC-EDU.apk
EXPECT=7891b182d094f9dce77ecbfb16ee651bcb16c33a9ccff2720da2e434230abbae
[ -f "$APK" ] || { echo "PRE-DEPLOY FAIL: $APK missing"; exit 1; }
ACTUAL=$(sha256sum "$APK" | cut -d' ' -f1)
[ "$ACTUAL" = "$EXPECT" ] || { echo "PRE-DEPLOY FAIL: APK sha256 $ACTUAL != expected $EXPECT"; exit 1; }
STAGE=/tmp/deploy-edutrack
rm -rf "$STAGE"; mkdir -p "$STAGE"
cp -r api public package.json vercel.json "$STAGE"/
cp -r .vercel "$STAGE"/ 2>/dev/null || true
[ -f "$STAGE/$APK" ] || { echo "PRE-DEPLOY FAIL: APK not staged"; exit 1; }
cd "$STAGE"
npx vercel@latest deploy --prod --yes --token "$VERCEL_TOKEN"
sleep 3
CODE=$(curl -s -o /tmp/apk-live-check.apk -w '%{http_code}' https://edutrack-two-mauve.vercel.app/JMC-EDU.apk)
LIVE=$(sha256sum /tmp/apk-live-check.apk | cut -d' ' -f1)
[ "$CODE" = 200 ] && [ "$LIVE" = "$EXPECT" ] || { echo "POST-DEPLOY FAIL: APK live check code=$CODE sha=$LIVE"; exit 1; }
echo "DEPLOY OK: APK live, sha256 verified"
