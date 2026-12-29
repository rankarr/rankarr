# Contributing

Bug reports, ideas and pull requests are welcome.

- **A bug:** open an issue with the form. For a security problem, see [`SECURITY.md`](SECURITY.md) instead.
- **Something bigger:** open an issue first, so that we agree on it before you put the time in.
- **Using an AI is fine:** most of Rankarr was written with one. You are responsible for what you send: read it, and run it.

What you send is licensed like the rest, under [AGPL-3.0](LICENSE).

## Trying it out

You need Docker, and nothing else: no Jellyfin, no Seerr, no Cloudflare. This starts a made-up house, with stand-ins for all of them:

    docker build -t rankarr:test .
    data=$(mktemp -d); chmod 777 "$data"
    test/demo-up.sh "$data"

- `http://localhost:8190/as/casey` signs you in as Casey, the host.
- `http://localhost:8193` is the admin page: `demo-admin`, `demo`. The others, `connie`, `alice`, `cooper` and `jude`, can sign in the same way once you give them an address there, such as `connie@example.com`.
- `SIGN_IN=jellyfin test/demo-up.sh "$data"` has the page to sign in, as most people run it. Everybody's password is `pw-` and their name: `casey`, `pw-casey`.
- `EMPTY=1 test/demo-up.sh "$data"` starts as a new installation does: only Casey.
- Stop it: `docker rm -f rankarr-demo rankarr-web`.

## The tests

- **Type checks and unit tests** are part of `docker build`: no image unless they pass. With Node installed, `npm ci --ignore-scripts` and `npm run check` do the same.
- **Browser tests** click through the made-up house as several people:

      test/all.sh /tmp/rankarr-out browser-tv.mjs browser-upto.mjs browser-fit.mjs browser-first.mjs browser-line.mjs browser-about.mjs
      test/all.sh /tmp/rankarr-out browser.mjs

  `browser.mjs` and `browser-first.mjs` run Rankarr in one container, the others in three (`compose.hardened.yml`). The big one, `browser.mjs`, goes by itself: beside the others it can run out of time. Logs and screenshots are in the folder you name.

GitHub runs all of it on every pull request.

**The pictures in the README** come from the same made-up house. If a change makes them look out of date, `test/pictures.mjs` takes them again; how is at the top of that file.

## How the code is written

- [`docs/how-it-works.md`](docs/how-it-works.md) has the rules and the map of the folders. A change to a rule changes that page too.
- Rules go in `lib/`, with a unit test. Pages only show them.
- A page reaches the server through `api()` only, never by a `fetch` of its own: that keeps the order, and sends again what got lost (`app/utils/line.ts`).
- **The web app is given no keys, and calls no other app** but Jellyfin, to have a password looked at. Whatever needs Jellyfin or Seerr is a task for the worker, which checks it again.
- Every new package is one more to trust. Try without.
- Short sentences on the screen, no jargon, and no button whose words wrap: `browser-fit.mjs` looks on fifteen sizes of screen.
- Only made-up names in tests and screenshots.
