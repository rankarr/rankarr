#!/bin/bash
# Builds Rankarr (type checks and unit tests are part of the build), then clicks through it in a browser: browser.mjs,
# browser-tv.mjs, browser-upto.mjs, browser-fit.mjs, browser-first.mjs and the rest at the same time, each with a made-up house of its own.
# test/all.sh OUTDIR [STORY...]   STORY: one of those seven, twice to see if it fails now and then; without: each once.
# BESIDE=1: somebody has the made-up house open (demo-up.sh): it is left alone.
# (OUTDIR: logs and screenshots; the run before stays in OUTDIR.before). Exit 0: everything passed.
set -uo pipefail
cd "$(dirname "$0")/.."
out=$(realpath "${1:?a folder for logs and screenshots}"); shift; [ $# -gt 0 ] || set -- browser.mjs browser-tv.mjs browser-upto.mjs browser-fit.mjs browser-first.mjs browser-line.mjs browser-about.mjs; pw=1.66.1
node=$(sed -n 's/^FROM .*\(node:[^ ]*\) AS build$/\1/p' Dockerfile)   # the version Renovate keeps
rm -rf "$out.before"; [ ! -e "$out" ] || mv "$out" "$out.before"; mkdir -p "$out/npm"

docker build --pull --progress plain -t rankarr:test . > "$out/build.log" 2>&1 || { tail -40 "$out/build.log"; echo "FAILED: the build (type checks and unit tests are in it)"; exit 1; }
grep -E "ℹ (tests|pass|fail) " "$out/build.log" | sed 's/^#[0-9]* [0-9.]* //' | paste -sd' '
# Playwright's own code: its image has the browsers only.
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$out/npm":/t -w /t "$node" \
  npm install --ignore-scripts --no-audit --no-fund --silent "playwright@$pw" > "$out/npm.log" 2>&1 || { tail "$out/npm.log"; echo "FAILED: fetching playwright"; exit 1; }

story() { # test file, DEMO ("", 2, 3...)
  local empty=""; [ "$1" != browser-first.mjs ] || empty=1   # that one begins with nobody in it
  local u=rankarr$2 name=${1%.mjs}$2 data; data=$(mktemp -d); chmod 777 "$data"
  # The first two in one container, as most will run it; the others in three (compose.hardened.yml).
  local split=1 work=$u-work; case $1 in browser.mjs|browser-first.mjs) split="" work=$u-web;; esac
  local all=("$u-demo" "$u-web"); [ -z "$split" ] || all+=("$u-work" "$u-adm")
  docker rm -f "$u-demo" "$u-web" "$u-work" "$u-adm" >/dev/null 2>&1
  mkdir -p "$out/$name"
  # The first start is the most ordinary one: Jellyfin passwords, plain http, nothing in front. The others go through what plays Cloudflare Access.
  local how="" at=http://localhost:8090 adm=http://localhost:8093
  if [ -n "$empty" ]; then how=jellyfin at=http://172.31.$((200 - ${2:-1})).3:8080 adm=http://172.31.$((200 - ${2:-1})).3:8081; fi
  {
    SPLIT=$split EMPTY=$empty DEMO=$2 SIGN_IN=$how ORIGIN=$at ADMIN_ORIGIN=$adm test/demo-up.sh "$data" &&
    { for _ in $(seq 60); do docker logs "$work" 2>&1 | grep -q "read:" && break; sleep 0.5; done; true; } &&
    # The other stories start with everybody's email there; browser.mjs fills them in itself, on the admin page.
    { [ "$1" = browser.mjs ] || [ -n "$empty" ] || docker exec "$work" node -e "import('/app/lib/db.ts').then(({ open, run }) => run(open('/data'), \"UPDATE people SET email = id || '@example.com' WHERE email IS NULL\"))"; } &&
    # browser-upto.mjs: a season that was asked for four days ago and never found.
    { [ "$1" != browser-upto.mjs ] || docker exec "$work" node -e "import('/app/lib/db.ts').then(({ open, run }) => run(open('/data'), \"INSERT INTO coming (title, season, why, who, at) SELECT id, 3, 'favourite', 'connie', ? FROM titles WHERE name = 'Teahouse of Small Gods'\", Date.now() - 4 * 86400000))"; } &&
    docker run --rm --ipc host --user "$(id -u):$(id -g)" -e HOME=/tmp -e "PUSH_AT=http://172.31.$((200 - ${2:-1})).2:8092" --network "container:$u-demo" \
      -v "$out/npm/node_modules":/t/node_modules:ro -v "$PWD/test/$1":/t/$1:ro -v "$out/$name":/shots -w /t \
      "mcr.microsoft.com/playwright:v$pw-noble" node "$1" $at /shots $adm
  } > "$out/$name.log" 2>&1
  local r=$?
  if [ $r -ne 0 ]; then
    for c in "${all[@]}"; do docker logs "$c" > "$out/$name-$c.log" 2>&1; done
    echo "FAILED: $1"; tail -25 "$out/$name.log"
  else echo "passed: $1, $(find "$out/$name" -name '*.png' | wc -l) screenshots"; fi
  docker rm -f "${all[@]}" >/dev/null 2>&1
  return $r
}
n=${BESIDE:+2}; jobs=(); bad=0
for t in "$@"; do story "$t" "$n" & jobs+=($!); n=$((${n:-1} + 1)); done
for j in "${jobs[@]}"; do wait "$j" || bad=1; done
exit $bad
