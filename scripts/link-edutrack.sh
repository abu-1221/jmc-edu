#!/bin/bash
# One-time explicit operator step: (re)create the persisted staging link to the
# authorized edutrack project. deploy.sh never does this implicitly.
set -euo pipefail
cd "$(dirname "$0")/.."
npx vercel@latest link --yes --project edutrack --token "$VERCEL_TOKEN"
rm -f .env.local
python3 -c 'import json;d=json.load(open(".vercel/project.json"));assert d["projectId"]=="prj_jA0rfE6yBvXa1VrXInL5vBhBAVwi",d;print("LINK OK:",d)'
