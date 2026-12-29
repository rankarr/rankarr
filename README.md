# Rankarr

> **Vibe coded, and brand new.** Nearly all of this was written by an AI (Claude), with one person saying what it should do and trying it out. It began in December 2026, and so far one household uses it.
> It has a lot of automatic tests, but **no person has reviewed the code**. It starts by only reading, so have a look at what it would do before you let it change anything.

Swipe on films, series and anime, rank your favourites, and settle what to watch together. Works with [Jellyfin](https://jellyfin.org) and [Seerr](https://github.com/seerr-team/seerr).

- **Swipe** through what is on your server, what the others want to see, and every new anime season if you like. Hold a swipe for "Must watch".
- **Pick** the best of three, twenty times to begin with and a few times a week after that. Rankarr works out your own top 5 from it.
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
- Nothing else, to use it at home: people sign in with their Jellyfin user name and password. For away from home, a VPN or something that checks people before they reach it: see [Away from home](#away-from-home).
- Only for Play on TV, which is off until you switch it on (`tv` in `WRITE`): a TV or computer with a Jellyfin app that can be controlled from outside, signed in as a Jellyfin user of its own. Skip intro also needs Jellyfin's Intro Skipper plugin.

## Installing it

This is the quick way to try it: at home, signing in with Jellyfin passwords, over plain `http`. To keep it, give it [`https` with a real certificate](#https-with-a-real-certificate), or, for away from home too, [a tunnel with single sign-on](#away-from-home). You can change over later; everything is kept.

1. In a new folder, save [`compose.example.yml`](compose.example.yml) as `compose.yml` and [`.env.example`](.env.example) as `.env`. Nothing else of this repository is needed. It runs in one container.
2. **Keys:** in Jellyfin, Dashboard, API Keys, make one for Rankarr. Seerr's is under Settings, General.
3. Fill in `.env`. Every setting is explained below.
4. `docker compose up -d`. The image is made for ordinary PCs and servers (amd64) and for ARM machines (arm64).
5. Open the admin page (port 8081). It lists the users of your Jellyfin: tick who is enabled, and make groups of them. Nobody is, to begin with, so nobody gets in before you say so. The first one you enable is the **host**, the person whose house it is; you can choose another afterwards.
6. Want some things kept apart, such as anime, documentaries or what is for the children? Make categories for them, also on the admin page. Without any, everything is together.
7. Open Rankarr itself (port 8080), sign in with your Jellyfin password, and swipe.

It starts by **only reading**: `WRITE` is empty, and `docker compose logs rankarr` says what it would have changed. Happy with that? Switch things on one at a time.

## `https`, with a real certificate

**Recommended, at home too.** Over plain `http`, passwords cross your network readable: people's Jellyfin passwords, and the one of the admin page. Browsers also allow notifications only on `https`, and some phones only then install it as an app. A real certificate is trusted by every phone and computer by itself.

You need a domain of your own, and a reverse proxy at home, such as [Caddy](https://caddyserver.com), [Traefik](https://traefik.io), [Nginx Proxy Manager](https://nginxproxymanager.com) or [SWAG](https://docs.linuxserver.io/general/swag/). Going for the tunnel below? That gives the pages `https` already; then this is for the admin page only.

1. **Two names**, such as `rankarr.example.com` and `rankarr-admin.example.com`, that lead to the proxy's address at home. In your own DNS at home if you have one, otherwise with your domain's DNS provider. Do they not open? Some routers refuse a public name that leads to a home address ("DNS rebind protection"): allow your domain there.
2. **The certificate** from [Let's Encrypt](https://letsencrypt.org), which costs nothing, with the **DNS challenge**: the proxy shows through your DNS provider that the domain is yours. So no port has to be open to the internet. All four can do it; Caddy needs [the module for your provider](https://caddyserver.com/docs/automatic-https#dns-challenge).
3. **In the proxy**, send the first name to port 8080 and the second to port 8081 of the machine that runs Rankarr. In a Caddyfile, with Cloudflare for the DNS:

   ```
   {
     acme_dns cloudflare {env.CLOUDFLARE_API_TOKEN}
   }
   rankarr.example.com {
     reverse_proxy 192.168.0.10:8080
   }
   rankarr-admin.example.com {
     reverse_proxy 192.168.0.10:8081
   }
   ```
4. **In `.env`**, then `docker compose up -d`:

   ```
   PUBLIC_ORIGIN=https://rankarr.example.com
   ADMIN_ORIGIN=https://rankarr-admin.example.com
   TRUSTED_PROXY=<the proxy's address>
   ADMIN_PROXY=<the proxy's address>
   ```
   From then on only the proxy gets an answer, so the old addresses with a port stop working. Is it refused itself ("Forbidden")? Docker can show a proxy on the same machine under another address: `docker compose logs rankarr` says which one it refused. Put that one there. (If that is Docker's own, such as `172.18.0.1`, the other containers on that machine get an answer too.)

This doesn't make it safe to open to the internet: that is the next part.

## Away from home

**Don't put Rankarr straight on the internet.** It is young, nobody has reviewed its code, and in one container it holds the keys of Jellyfin and Seerr. Let something that was made for it decide who gets as far as Rankarr:

| How | What it takes |
| --- | --- |
| **A tunnel with single sign-on in front** (zero trust access), recommended | People sign in once, at home and away, before anything reaches Rankarr. No port open at home, nothing to install on their phones, and notifications work. You need a domain. Rankarr works directly with [Cloudflare Access](#with-cloudflare-access) today |
| **A VPN**, such as [Tailscale](https://tailscale.com) or [WireGuard](https://www.wireguard.com) | Nothing changes in Rankarr. Only devices you let in can see it. With a real certificate (above) people can use the same address there, if the VPN leads to your proxy. Do they open it at another one? Add that to `PUBLIC_ORIGIN`, with a comma, and if it is this machine's own address in the VPN, also as a second pair of `ports` |
| **The same with something else**, such as Authentik, Authelia or Pangolin | Works too, but for now people sign in twice: there, and with Jellyfin. Put its address in `TRUSTED_PROXY` |
| Straight on the internet | Your own risk. At the least use `https`, [`compose.hardened.yml`](compose.hardened.yml) with `SIGN_IN=jellyfin`, and good passwords in Jellyfin: whoever guesses one is in, and a user without one lets anybody in |

The admin page is for at home, or over a VPN. Never put that one on the internet.

### With Cloudflare Access

Nobody has to use Cloudflare: it is the one service of its kind that Rankarr understands so far. Would you like another, or plain OIDC? Open an issue, or see `lib/signin.ts`.

[`compose.hardened.yml`](compose.hardened.yml) has all of it: the tunnel, Rankarr in three containers, and a small Caddy that gives the admin page `https`.

1. At Cloudflare, make a [tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/), with a public hostname such as `rankarr.example.com` that goes to `http://rankarr:8080`. Make an Access application for the same hostname, with a policy that lists the email addresses of your people.
2. Save `compose.hardened.yml` as your `compose.yml`. In `.env`, fill in the part for away from home, `PUBLIC_ORIGIN=https://rankarr.example.com`, and a name for the admin page that leads to this machine at home, such as `ADMIN_ORIGIN=https://rankarr-admin.home.arpa`.
3. `docker compose up -d --remove-orphans`.
4. Let your computer trust the admin page's certificate: `docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt rankarr.crt`, then add that file to your browser's or computer's trusted authorities. Don't get used to clicking the warning away: it is what tells you when somebody else answers. Would you rather have a real certificate here too? Then use an image of Caddy that has the module for your DNS provider, and in the Caddyfile at the bottom of `compose.yml` its `tls { dns ... }` in place of `tls internal`.
5. On the admin page, give everybody the email address they sign in with.

At home people then use the same address.

## Settings

Most of what you may want different is on the admin page, under **Settings**: when notifications come, how much is asked for ahead of time and with how much room, the app on the TV, the language of the house, and what Rankarr is called. It counts at once.

These are in `.env`, because they are secret, have to be known before anybody can sign in, or limit what can go wrong. They need a restart. "For" is the part that needs it. That only matters with `compose.hardened.yml`, where each is a container.

| Setting | For | What it is |
| --- | --- | --- |
| `HOME_ADDRESS` | compose | This machine's address at home: the ports are open there, and nowhere else |
| `PUBLIC_ORIGIN` | web, worker | The address people type, such as `http://192.168.0.10:8080` or `https://rankarr.example.com`. Several with commas |
| `ADMIN_ORIGIN` | admin | The same, for the admin page |
| `SIGN_IN` | web, admin | `jellyfin`: with a Jellyfin password. `cloudflare`: whoever Cloudflare Access says it is, and no password here. Default: `jellyfin`, or `cloudflare` once `ACCESS_ISSUER` is filled in |
| `TRUSTED_PROXY`, `ADMIN_PROXY` | web, admin | Behind a reverse proxy: its address, as the container sees it. Several with commas. Everything else is refused then. It has to say who is asking in `X-Forwarded-For`, or wrong passwords count for everybody together: Caddy and `cloudflared` do, nginx with `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`. With Cloudflare Access `TRUSTED_PROXY` is needed: the address of `cloudflared` |
| `ACCESS_ISSUER` | web | Cloudflare Access: `https://<your team>.cloudflareaccess.com` |
| `ACCESS_AUD` | web | Cloudflare Access: the application's "Application Audience (AUD) Tag" |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | admin | The login for the admin page |
| `ADMIN` | admin | Only with `compose.hardened.yml`: `1` makes a container the admin page and nothing else |
| `JELLYFIN_URL`, `JELLYFIN_KEY` | worker | Default address: `http://jellyfin:8096`. The address is for web too, to have passwords looked at. Behind a proxy, take Jellyfin's own address: redirects aren't followed |
| `SEERR_URL`, `SEERR_KEY` | worker | Default address: `http://seerr:5055/api/v1`; the `/api/v1` is needed |
| `WRITE` | worker | What it may change, with commas. `stars`: favourites in Seerr's watchlists. `seen`: watched marks in Jellyfin. `requests`: "Get it now". `ahead`: requests ahead of time. `tv`: Play on TV; without it there is nothing about a TV on the pages. `languages`: the sound and subtitles that people choose in Settings, in their own Jellyfin account. Empty: nothing |
| `TV_USER` | worker | The TV's own Jellyfin user. Default: `tv` |
| `MEDIA_DIRS` | worker | Sonarr's and Radarr's folders **as Jellyfin sees them**, such as `/data/movies,/data/tv`. What is elsewhere never gets on the list of what can go. Empty: all of it may |
| `REQUESTS_PER_PERSON`, `REQUESTS_PER_DAY` | worker | How often one person can press "Get it now" in a day (default 20), and how much Rankarr asks for in a day altogether (default 60) |
| `SYNC_SECONDS`, `STARS_SECONDS` | worker | How often Jellyfin and Seerr are read (default 900), and how often it looks for new favourites in Seerr while somebody has Rankarr open (default 15) |
| `TZ` | all | Your time zone, for every time above |
| `SOURCE_URL` | web | Where the source is of the version you run. Change it if you changed Rankarr |

## Safety

Rankarr has three parts: the pages people open, the admin page, and a worker that talks to Jellyfin and Seerr. There are two ways to run them, with the same image and the same data:

| | Containers | Whoever breaks into the pages |
| --- | --- | --- |
| [`compose.example.yml`](compose.example.yml) | one | can get at the keys of Jellyfin and Seerr too, as with most apps like this |
| [`compose.hardened.yml`](compose.hardened.yml) | three | finds no keys: only the worker has them, and nobody can reach that one |

- To change over, put the other file in place of your `compose.yml` and run `docker compose up -d --remove-orphans`. In three, the log to read is that of `rankarr-worker`.
- In both, nobody gets to the pages without signing in, and only people you added can.
- **Jellyfin passwords:** Rankarr hands one to Jellyfin, to hear whether it is right, and keeps it nowhere. After that the browser has a cookie. Five wrong tries from one computer, or twenty for one name, and it waits some minutes; whoever is signed in already doesn't notice. Jellyfin counts wrong ones too, if you have it lock accounts.
- **Out again:** after 90 days without a visit, with "Sign out" in Settings, when you untick "Enabled" on the admin page, or when the user is switched off or removed in Jellyfin (at the next read, a quarter of an hour at most). A new password in Jellyfin doesn't sign anybody out here: "Sign out everywhere" does.
- **Changing from one way to sign in to the other?** Look at who is enabled on the admin page first. With Cloudflare only who has an email address there gets in; with Jellyfin everybody who is ticked.
- In both, the pages ask Jellyfin about passwords, and call no other app. For the rest they write down what somebody wants; the worker checks that and does it.
- The admin page has a port of its own (8081; a container of its own in the hardened one), and a login of its own.
- All of it runs without root and without capabilities, and can't change its own program files. The only place it can write is `/data`, the volume with the database and the posters. Your films and series aren't mounted.
- In a group, everybody sees each other's votes. Favourites are shared too, until a person or a group says otherwise.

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
