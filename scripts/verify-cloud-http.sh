#!/usr/bin/env bash
set -euo pipefail
bt_logs=$(mktemp -d)
# Both services and probe share one cloud network namespace.
setsid env BOTSTEAM_WEB_ORIGIN=http://127.0.0.1:4300 BOTSTEAM_FIXTURE_AI_STAFF=1 npm run dev:api > "$bt_logs/api.log" 2>&1 &
bt_api_pid=$!
setsid env BOTSTEAM_WEB_ORIGIN=http://127.0.0.1:4300 API_ORIGIN=http://127.0.0.1:4100 BOTSTEAM_ENV=non-production NEXT_TELEMETRY_DISABLED=1 npm run dev --workspace=@botsteam/web -- --port 4300 --hostname 127.0.0.1 > "$bt_logs/web.log" 2>&1 &
bt_web_pid=$!
trap 'kill -TERM -- -"$bt_api_pid" -"$bt_web_pid" 2>/dev/null || true' EXIT
node --input-type=module - <<'JS'
for(const url of ['http://127.0.0.1:4100/healthz','http://127.0.0.1:4300/']){let ok=false;for(let n=0;n<60;n++){try{const r=await fetch(url);if(r.ok){ok=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}if(!ok)throw Error('Development server did not become ready');}
JS
BOTSTEAM_TEST_WEB_ORIGIN=http://127.0.0.1:4300 node scripts/smoke-cloud-ui.mjs
