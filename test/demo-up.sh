#!/bin/bash
# Starts Up Next with a made-up house on this machine: http://localhost:8190 (README "Trying it out").
# test/demo-up.sh DATADIR   (an empty folder; stop with: docker rm -f upnext-demo upnext-web upnext-work)
set -euo pipefail
cd "$(dirname "$0")/.."
data=${1:?an empty folder for the database}
docker network inspect upnext-demo >/dev/null 2>&1 || docker network create --subnet 172.31.99.0/24 upnext-demo >/dev/null
docker run -d --name upnext-demo --network upnext-demo --ip 172.31.99.2 -p 127.0.0.1:8190:8090 -v "$PWD":/app:ro -w /app \
  -e DEMO_HOST=0.0.0.0 -e DEMO_WEB=http://172.31.99.3:8080 -e ACCESS_ISSUER=http://172.31.99.2:8090 node:26.15.1-alpine node test/demo.ts >/dev/null
common=(--network upnext-demo --user 99:100 --read-only --cap-drop all --security-opt no-new-privileges:true -v "$data":/data
  -e OWNER_EMAIL=casey@example.com -e PUSH_DEMO=http://172.31.99.2:8092)
docker run -d --name upnext-web --ip 172.31.99.3 "${common[@]}" -e TRUSTED_PROXY=172.31.99.2 -e ACCESS_ISSUER=http://172.31.99.2:8090 \
  -e ACCESS_AUD=demo -e PUBLIC_ORIGIN="${ORIGIN:-http://localhost:8190}" upnext:test >/dev/null
docker run -d --name upnext-work --ip 172.31.99.4 "${common[@]}" -e JELLYFIN_URL=http://172.31.99.2:8091 -e JELLYFIN_KEY=jk \
  -e SEERR_URL=http://172.31.99.2:8091/api/v1 -e SEERR_KEY=sk -e WRITE=stars,seen -e SYNC_SECONDS=30 upnext:test node worker/index.ts >/dev/null
echo "http://localhost:8190"
