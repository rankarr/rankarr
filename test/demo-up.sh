#!/bin/bash
# Starts Rankarr with a made-up house: http://localhost:8190 (CONTRIBUTING.md "Trying it out").
# test/demo-up.sh DATADIR   (an empty folder; stop with: docker rm -f rankarr-demo rankarr-web)
# DEMO=2 (3, ...) starts another beside it: containers rankarr2-*, network 172.31.198.0/24 (197, ...), no ports on the machine.
# The admin page: http://localhost:8193, demo-admin / demo
# SIGN_IN=jellyfin: without anything in front of it, as most people run it at home. Everybody's password is "pw-" and their name.
# SPLIT=1: in three containers (compose.hardened.yml) instead of one: rankarr-web, rankarr-adm, rankarr-work
set -euo pipefail
cd "$(dirname "$0")/.."
data=${1:?an empty folder for the database}
u=rankarr${DEMO:-}; net=172.31.$((200 - ${DEMO:-1}))
adm=http://$net.3:8081; [ -z "${SPLIT:-}" ] || adm=http://$net.5:8080
ports=(-p 127.0.0.1:8190:8090 -p 127.0.0.1:8193:8093); [ -z "${DEMO:-}" ] || ports=()
jf=; [ "${SIGN_IN:-}" != jellyfin ] || jf=1
front=("${ports[@]}"); [ -z "$jf" ] || front=()
docker build -q --target build -t rankarr:demo . >/dev/null   # the pretend house runs in the build stage, which has the npm packages
[ -n "${EMPTY:-}" ] || docker run --rm --network none --user 1000:1000 -v "$data":/data rankarr:demo node test/seed.ts /data   # EMPTY=1: as a new installation begins
docker network inspect "$u"-demo >/dev/null 2>&1 || docker network create --subnet "$net.0/24" "$u"-demo >/dev/null
docker run -d --name "$u"-demo --network "$u"-demo --ip $net.2 "${front[@]}" \
  -e DEMO_HOST=0.0.0.0 -e DEMO_WEB=http://$net.3:8080 -e DEMO_ADMIN=$adm -e ACCESS_ISSUER=http://$net.2:8090 rankarr:demo node test/demo.ts >/dev/null
common=(--network "$u"-demo --user 1000:1000 --read-only --cap-drop all --security-opt no-new-privileges:true -v "$data":/data
  -e SIGN_IN=${SIGN_IN:-} -e OWNER=Casey -e OWNER_EMAIL=casey@example.com -e PUSH_DEMO=http://$net.2:8092)
web=(-e TRUSTED_PROXY=$net.2 -e ACCESS_ISSUER=http://$net.2:8090 -e ACCESS_AUD=demo -e PUBLIC_ORIGIN="${ORIGIN:-http://localhost:8190}")
admin=(-e ADMIN_PROXY=$net.2 -e ADMIN_USERNAME=demo-admin -e ADMIN_PASSWORD=demo -e ADMIN_ORIGIN="${ADMIN_ORIGIN:-http://localhost:8193}")
work=(-e JELLYFIN_URL=http://$net.2:8091 -e JELLYFIN_KEY=jk -e SEERR_URL=http://$net.2:8091/api/v1 -e SEERR_KEY=sk -e WRITE=stars,seen,requests,tv,languages
  -e ANILIST_URL=http://$net.2:8091/anilist -e ANIME_LIST_URL=http://$net.2:8091/animelist -e SYNC_SECONDS=30 -e DEMO_FAST=1)
if [ -n "$jf" ]; then
  ports=(-p 127.0.0.1:8190:8080 -p 127.0.0.1:8193:8081); [ -z "${DEMO:-}" ] || ports=()
  web=(-e JELLYFIN_URL=http://$net.2:8091 -e PUBLIC_ORIGIN="${ORIGIN:-http://localhost:8190}"); admin=(-e ADMIN_USERNAME=demo-admin -e ADMIN_PASSWORD=demo -e ADMIN_ORIGIN="${ADMIN_ORIGIN:-http://localhost:8193}")
else ports=(); fi
[ -z "${SPLIT:-}" ] || common+=(-e SIGN_IN=${SIGN_IN:-cloudflare})   # as compose.hardened.yml has it; in one container it is worked out
if [ -z "${SPLIT:-}" ]; then docker run -d --name "$u"-web --ip $net.3 "${ports[@]}" "${common[@]}" "${web[@]}" "${admin[@]}" "${work[@]}" rankarr:test >/dev/null
else
  docker run -d --name "$u"-web --ip $net.3 "${common[@]}" "${web[@]}" rankarr:test node .output/server/index.mjs >/dev/null
  docker run -d --name "$u"-adm --ip $net.5 "${common[@]}" -e ADMIN=1 "${admin[@]}" rankarr:test node .output/server/index.mjs >/dev/null
  docker run -d --name "$u"-work --ip $net.4 "${common[@]}" "${work[@]}" rankarr:test node worker/index.ts >/dev/null
fi
echo "http://localhost:8190"
