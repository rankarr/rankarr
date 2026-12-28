#!/bin/bash
# Starts Rankarr with a made-up house: http://localhost:8190 (CONTRIBUTING.md "Trying it out").
# test/demo-up.sh DATADIR   (an empty folder; stop with: docker rm -f rankarr-demo rankarr-web rankarr-work rankarr-adm)
# DEMO=2 (3, ...) starts another beside it: containers rankarr2-*, network 172.31.198.0/24 (197, ...), no ports on the machine.
# The admin page: http://localhost:8193, demo-admin / demo
set -euo pipefail
cd "$(dirname "$0")/.."
data=${1:?an empty folder for the database}
u=rankarr${DEMO:-}; net=172.31.$((200 - ${DEMO:-1}))
ports=(-p 127.0.0.1:8190:8090 -p 127.0.0.1:8193:8093); [ -z "${DEMO:-}" ] || ports=()
docker build -q --target build -t rankarr:demo . >/dev/null   # the pretend house runs in the build stage, which has the npm packages
[ -n "${EMPTY:-}" ] || docker run --rm --network none --user 1000:1000 -v "$data":/data rankarr:demo node test/seed.ts /data   # EMPTY=1: as a new installation begins
docker network inspect "$u"-demo >/dev/null 2>&1 || docker network create --subnet "$net.0/24" "$u"-demo >/dev/null
docker run -d --name "$u"-demo --network "$u"-demo --ip $net.2 "${ports[@]}" \
  -e DEMO_HOST=0.0.0.0 -e DEMO_WEB=http://$net.3:8080 -e DEMO_ADMIN=http://$net.5:8080 -e ACCESS_ISSUER=http://$net.2:8090 rankarr:demo node test/demo.ts >/dev/null
common=(--network "$u"-demo --user 1000:1000 --read-only --cap-drop all --security-opt no-new-privileges:true -v "$data":/data
  -e OWNER=Casey -e OWNER_EMAIL=casey@example.com -e PUSH_DEMO=http://$net.2:8092)
docker run -d --name "$u"-web --ip $net.3 "${common[@]}" -e TRUSTED_PROXY=$net.2 -e ACCESS_ISSUER=http://$net.2:8090 \
  -e ACCESS_AUD=demo -e PUBLIC_ORIGIN="${ORIGIN:-http://localhost:8190}" rankarr:test >/dev/null
docker run -d --name "$u"-adm --ip $net.5 "${common[@]}" -e TRUSTED_PROXY=$net.2 -e ADMIN=1 -e ADMIN_USERNAME=demo-admin -e ADMIN_PASSWORD=demo \
  -e PUBLIC_ORIGIN="${ADMIN_ORIGIN:-http://localhost:8193}" rankarr:test >/dev/null
docker run -d --name "$u"-work --ip $net.4 "${common[@]}" -e JELLYFIN_URL=http://$net.2:8091 -e JELLYFIN_KEY=jk \
  -e SEERR_URL=http://$net.2:8091/api/v1 -e SEERR_KEY=sk -e WRITE=stars,seen,requests,tv,languages -e ANILIST_URL=http://$net.2:8091/anilist -e ANIME_LIST_URL=http://$net.2:8091/animelist -e HIDE_USERS=seerr-admin -e SYNC_SECONDS=30 -e DEMO_FAST=1 rankarr:test node worker/index.ts >/dev/null
echo "http://localhost:8190"
