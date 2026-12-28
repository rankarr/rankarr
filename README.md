# Rankarr

> **Vibe coded, and brand new.** Nearly all of this was written by an AI (Claude), with one person saying what it should do and trying it out. It began in December 2026, and so far one household uses it.
> It has a lot of automatic tests, but **no person has reviewed the code**. It starts by only reading, so have a look at what it would do before you let it change anything.

Swipe on films, series and anime, rank your favourites, and settle what to watch together. Works with [Jellyfin](https://jellyfin.org) and [Seerr](https://github.com/seerr-team/seerr).

- **Swipe** through what is on your server, what the others want to see, and every new anime season if you like.
- **Pick** the best of three, a few times. Rankarr works out your own top 5 from that, and keeps it right when you add something.
- **Vote** with each group you watch with: everybody puts their five forward, the best meet in a final, and the winner is next.
- **Get it now**, or ahead of time: what is wanted is asked for in Seerr.
- **Play on TV** from a phone, if you like: for people on the couch, at the TV of whoever's house it is. It goes on where that group was, and marks the episode as watched for everybody who was there.
- **Not on the same couch?** Settle it here, and watch in a Jellyfin watch party (SyncPlay) or each on your own. What Jellyfin marks as watched for each of you, Rankarr knows.
- **Hate watches** have a page of their own.

Rankarr doesn't download anything itself: it asks Seerr. It can't delete anything from your server either.

It is a website that installs as an app on a phone, with notifications.

## What you need

- Docker with Compose.
- Jellyfin (built against 12.4), and Seerr signed in to it, so that each person has the same user in both.
- A domain on Cloudflare, with a [tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) and [Access](https://developers.cloudflare.com/cloudflare-one/policies/access/). **For now this is the only way to sign in**, at home too: Rankarr has no passwords for people, and trusts nothing but Cloudflare's signed answer about who somebody is.
- Only for Play on TV, which is off until you switch it on (`tv` in `WRITE`): a TV or computer with a Jellyfin app that can be controlled from outside, signed in as a Jellyfin user of its own. Skip intro also needs Jellyfin's Intro Skipper plugin.

## Installing it

1. In a new folder, save [`compose.example.yml`](compose.example.yml) as `compose.yml` and [`.env.example`](.env.example) as `.env`. Nothing else of this repository is needed. It runs in one container; [`compose.hardened.yml`](compose.hardened.yml) is a stricter one with three, see [Safety](#safety).
2. **Cloudflare:** make a tunnel, with a public hostname such as `rankarr.example.com` that goes to `http://rankarr:8080`. Make an Access application for the same hostname, with a policy that lists the email addresses of your people.
3. **Keys:** in Jellyfin, Dashboard, API Keys, make one for Rankarr. Seerr's is under Settings, General.
4. Fill in `.env`. Every setting is explained below.
5. `docker compose up -d`. The image is made for ordinary PCs and servers (amd64) and for ARM machines (arm64).
6. Let your computer trust the admin page's certificate: `docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt rankarr.crt`, then add that file to your browser's or computer's trusted authorities. Don't get used to clicking the warning away: it is what tells you when somebody else answers.
7. Open the admin page (`https://` and your `ADMIN_HOST`), and add your people and groups. A person is a Jellyfin user name and the email address they sign in with.
8. Want some things kept apart, such as anime, documentaries or what is for the children? Make categories for them, also on the admin page. Without any, everything is together.
9. Open Rankarr's own address, sign in, and swipe.

It starts by **only reading**: `WRITE` is empty, and `docker compose logs rankarr` says what it would have changed. Happy with that? Switch things on one at a time.

## Settings

"For" is the part that needs it. That only matters with `compose.hardened.yml`, where each is a container.

| Setting | For | What it is |
| --- | --- | --- |
| `OWNER` | all | Your Jellyfin user name. Needed for the first start only: you are the first person, and the owner of the house |
| `OWNER_EMAIL` | all | The address you sign in with, so that you can get in |
| `PUBLIC_ORIGIN` | web, worker | The address people type, such as `https://rankarr.example.com` |
| `TRUSTED_PROXY` | web | The address of `cloudflared`, as the container sees it. Several with commas. Everything else is refused |
| `ACCESS_ISSUER` | web | `https://<your team>.cloudflareaccess.com` |
| `ACCESS_AUD` | web | The Access application's "Application Audience (AUD) Tag" |
| `ADMIN_ORIGIN`, `ADMIN_PROXY` | admin | The address you type for the admin page, and that of the reverse proxy in front of it |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | admin | The login for the admin page |
| `ADMIN` | admin | Only with `compose.hardened.yml`: `1` makes a container the admin page and nothing else |
| `JELLYFIN_URL`, `JELLYFIN_KEY` | worker | Default address: `http://jellyfin:8096` |
| `SEERR_URL`, `SEERR_KEY` | worker | Default address: `http://seerr:5055/api/v1`; the `/api/v1` is needed |
| `WRITE` | worker | What it may change, with commas. `stars`: favourites in Seerr's watchlists. `seen`: watched marks in Jellyfin. `requests`: "Get it now". `ahead`: requests ahead of time. `tv`: Play on TV; without it there is nothing about a TV on the pages. `languages`: the sound and subtitles that people choose in Settings, in their own Jellyfin account. Empty: nothing |
| `TV_USER` | worker | The TV's own Jellyfin user. Default: `tv` |
| `TV_APP` | worker | The Jellyfin app on the TV, as Jellyfin's dashboard calls it. Default: `Jellium Desktop`, the only one tried so far |
| `TV_FULLSCREEN` | worker | `1`: when something starts, switch the app to full screen. It is a switch, so an app that is full screen already would leave it. Default: `1` for Jellium Desktop, `0` for any other |
| `HIDE_USERS` | worker | Jellyfin users the admin page shouldn't offer, such as an account only used for managing |
| `MEDIA_DIRS` | worker | Sonarr's and Radarr's folders **as Jellyfin sees them**, such as `/data/movies,/data/tv`. What is elsewhere never gets on the list of what can go. Empty: all of it may |
| `STOP_UNDER_TB`, `LOW_UNDER_TB` | worker, web | Under this much free, in TB, nothing is asked for ahead of time (default 2), and the owner is asked to clean up (default 3). `0.5` works, and `0` switches it off |
| `AHEAD_AT`, `AHEAD_PER_NIGHT` | worker | When favourites are asked for ahead of time (default `03:45`), and how many titles a night at most (default 4) |
| `REQUESTS_PER_PERSON`, `REQUESTS_PER_DAY` | worker | How often one person can press "Get it now" in a day (default 20), and how much Rankarr asks for in a day altogether (default 60) |
| `NOTIFY_HOURS`, `WEEKLY_HOURS` | worker | When notifications may come (default `9-22`), and the weekly one (default `18-21`) |
| `SYNC_SECONDS`, `STARS_SECONDS` | worker | How often Jellyfin and Seerr are read (default 900), and how often it looks for new favourites in Seerr while somebody has Rankarr open (default 15) |
| `TZ` | all | Your time zone, for every time above |
| `APP_NAME` | all | Call it something else at home |
| `SOURCE_URL` | web | Where the source is of the version you run. Change it if you changed Rankarr |

## Safety

Rankarr has three parts: the pages people open, the admin page, and a worker that talks to Jellyfin and Seerr. There are two ways to run them, with the same image, the same `.env` and the same data:

| | Containers | Whoever breaks into the pages |
| --- | --- | --- |
| [`compose.example.yml`](compose.example.yml) | one | can get at the keys of Jellyfin and Seerr too, as with most apps like this |
| [`compose.hardened.yml`](compose.hardened.yml) | three | finds no keys: only the worker has them, and nobody can reach that one |

- To change over, put the other file in place of your `compose.yml` and run `docker compose up -d --remove-orphans`. The log to read is then that of `rankarr-worker`.
- In both, the pages call no other app. They write down what somebody wants; the worker checks that and does it.
- In both, nobody gets to the pages without signing in with Cloudflare first.
- The admin page has a port of its own (8081; a container of its own in the hardened one). It is for at home: don't put it on the internet.
- All of it runs without root and without capabilities, and can't change its own program files. The only place it can write is `/data`, the volume with the database and the posters. Your films and series aren't mounted.
- Everybody in the house sees everybody's favourites and votes. That is on purpose.

Found a hole? [`SECURITY.md`](SECURITY.md).

## More

- [How it works](docs/how-it-works.md): the ranking, the votes, the TV, and why something isn't in a vote.
- [Contributing](CONTRIBUTING.md): trying it with a made-up house, and running the tests.

## Updating and backing up

`docker compose pull`, then `docker compose up -d`. What changed is under [Releases](https://github.com/rankarr/rankarr/releases).

A version is only published once all its tests have passed. Rather build it yourself? Clone this repository, put `build: .` in place of the `image:` line in `compose.yml`, and use `docker compose up -d --build`.

Everything is in one folder, `/data`: a database, `rankarr.db`, and posters. Stop Rankarr before you copy it.

## Licence and thanks

[AGPL-3.0](LICENSE). You may use, change and share it. If you let other people use a changed version, also over a network, they have to be able to get your source.

Posters and details come from TMDB, partly through Seerr. This product uses the TMDB API but is not endorsed or certified by TMDB. What is in an anime season comes from [AniList](https://anilist.co), matched with [Fribb's anime-lists](https://github.com/Fribb/anime-lists).
Rankarr isn't part of Jellyfin, Seerr, Sonarr or Radarr.
