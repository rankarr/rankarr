# Rankarr

> **Vibe coded, and brand new.** Nearly all of this was written by an AI (Claude), with one person saying what it should do and trying it out. It began in December 2026, and so far one household uses it.
> It has a lot of automatic tests, but **no person has reviewed the code**. It starts in read-only mode, so you can see what it would do before you let it change anything.

Swipe on films, series and anime, rank your favourites, and settle what to watch together. Works with [Jellyfin](https://jellyfin.org) and [Seerr](https://github.com/seerr-team/seerr).

| Swipe | Pick | Vote |
| :---: | :---: | :---: |
| <img src="docs/pictures/swipe.webp" width="240" alt="Swiping through films on a phone: one is added, one is left, one is held until it says Must watch, and one is marked as seen"> | <img src="docs/pictures/pick.png" width="240" alt="Three films side by side under the question Which would you watch first?, with the ranking so far below them"> | <img src="docs/pictures/vote.png" width="240" alt="The final of a group's vote: four series, two of them tapped as first and second choice"> |

The household is made up. The films are Blender Studio's [open movies](https://studio.blender.org/films/), © Blender Foundation, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). In the vote, some of them stand in for series.

- **Swipe** through the titles on your server, the ones other people want to see and, if you like, every new anime season. Hold a swipe to mark a title "Must watch".
- **Pick** the best of three, twenty times to begin with and a few times a week after that. Rankarr works out your top 5 from your picks.
- **Vote** with each group you watch with. Everybody puts five titles forward, the best of them meet in a final, and the winner is what you watch next.
- **Get it now** requests a title in Seerr. Rankarr can also request your favourites ahead of time.
- **Play on TV** (optional) starts the group's next episode on the host's TV from a phone. It resumes where that group left off, and marks the episode as watched for everybody who was there.
- **Watch apart**, too. Vote here, then watch in a Jellyfin watch party (SyncPlay) or each in your own time. Rankarr picks up what Jellyfin marks as watched for each of you.
- **Hate watches** have a page of their own.

Rankarr doesn't download anything itself: it sends requests to Seerr. It can't delete anything from your server either.

It is a website that you can install as an app on a phone, with notifications.

## What you need

- Docker with Compose.
- Jellyfin. Rankarr was built against version 12.4.
- Seerr, set up to sign in with Jellyfin, so that each person has the same user in both.

That is all you need at home, where people sign in with their Jellyfin user name and password. To use Rankarr away from home, you also need a VPN, or a service that checks who people are before they reach it: see [Away from home](#away-from-home).

Play on TV is off until you enable it (`tv` in `WRITE`). It needs a TV or computer with a Jellyfin app that can be controlled remotely, signed in as a Jellyfin user of its own. Its "Skip intro" button also needs Jellyfin's Intro Skipper plugin.

## Installing it

These steps are the quick way to try Rankarr: at home, signing in with Jellyfin passwords, over plain `http`. If you decide to keep it, add [`https` with a real certificate](#https-with-a-real-certificate), or [a tunnel with single sign-on](#away-from-home) if you also want to use it away from home. You can switch later without losing anything.

1. In a new folder, save [`compose.example.yml`](compose.example.yml) as `compose.yml` and [`.env.example`](.env.example) as `.env`. You don't need anything else from this repository. Rankarr runs in one container.
2. Get the two **API keys**. In Jellyfin, go to Dashboard, API Keys, and make one for Rankarr. Seerr's key is under Settings, General.
3. Fill in `.env`. Every setting is explained [below](#settings).
4. Run `docker compose up -d`. The image works on ordinary PCs and servers (amd64) and on ARM machines (arm64).
5. Open the admin page (port 8081). It lists all your Jellyfin users. At first none of them is enabled, so nobody can sign in. Enable the people who will use Rankarr, and put them in groups. The first person you enable becomes the **host**: the person whose house, server and TV it is. You can choose another host later.
6. If you want to keep some things apart, such as anime or documentaries, make categories for them on the admin page. Without categories, everything is ranked and voted on together.
7. Open Rankarr itself (port 8080), sign in with your Jellyfin password, and start swiping.

Rankarr starts in **read-only mode**: `WRITE` is empty, and `docker compose logs rankarr` shows what it would have changed. Once you are happy with that, enable things one at a time.

## `https`, with a real certificate

**This is recommended, even if you only use Rankarr at home.** Over plain `http`, passwords cross your network unencrypted: both people's Jellyfin passwords and the admin password. Browsers also only allow notifications over `https`, and some phones only install the app over `https`. Every phone and computer trusts a real certificate without any setup.

You need a domain of your own, and a reverse proxy at home, such as [Caddy](https://caddyserver.com), [Traefik](https://traefik.io), [Nginx Proxy Manager](https://nginxproxymanager.com) or [SWAG](https://docs.linuxserver.io/general/swag/). If you plan to use the tunnel described below, it already gives the main pages `https`, and you only need this for the admin page.

1. **Choose two names**, such as `rankarr.example.com` and `rankarr-admin.example.com`, and point both at the proxy's address on your home network. Do this in your own DNS server if you have one, otherwise at your domain's DNS provider. If the names don't open, your router may be blocking public names that point to a home address ("DNS rebind protection"). Allow your domain there.
2. **Get a certificate** from [Let's Encrypt](https://letsencrypt.org), which is free, using the **DNS challenge**. The proxy proves through your DNS provider that the domain is yours, so you don't have to open any port to the internet. All four proxies can do this. Caddy needs [the module for your provider](https://caddyserver.com/docs/automatic-https#dns-challenge).
3. **In the proxy**, send the first name to port 8080 and the second to port 8081 of the machine that runs Rankarr. This is a Caddyfile for a domain with its DNS at Cloudflare:

   ```
   {
     acme_dns cloudflare {env.CLOUDFLARE_API_TOKEN}
   }
   rankarr.example.com {
     encode
     reverse_proxy 192.168.0.10:8080
   }
   rankarr-admin.example.com {
     reverse_proxy 192.168.0.10:8081
   }
   ```
4. **In `.env`**, set these four, then run `docker compose up -d`:

   ```
   PUBLIC_ORIGIN=https://rankarr.example.com
   ADMIN_ORIGIN=https://rankarr-admin.example.com
   TRUSTED_PROXY=<the proxy's address>
   ADMIN_PROXY=<the proxy's address>
   ```

From then on Rankarr only answers the proxy, so the old addresses with a port number stop working.

If you see "Forbidden" through the proxy as well, Rankarr sees the proxy at a different address than you entered. This can happen when both run in Docker on the same machine. `docker compose logs rankarr` shows the address that was refused: use that one. If it is an address of Docker itself, such as `172.18.0.1`, other containers on that machine can reach Rankarr too.

A certificate doesn't make it safe to open Rankarr to the internet. The next section is about that.

## Away from home

**Don't put Rankarr directly on the internet.** It is new, nobody has reviewed its code, and in the one-container setup it holds the keys to Jellyfin and Seerr. Put something in front of it that was made to decide who gets in:

| How | What it means |
| --- | --- |
| **A tunnel with single sign-on** (zero trust access), recommended | People sign in once, at home and away, before anything reaches Rankarr. You don't open a port at home, people don't install anything on their phones, and notifications work. You need a domain. Rankarr currently supports [Cloudflare Access](#with-cloudflare-access) directly |
| **A VPN**, such as [Tailscale](https://tailscale.com) or [WireGuard](https://www.wireguard.com) | Only devices you allow can reach Rankarr. If you have a real certificate (above) and the VPN leads to your proxy, people use the same address as at home and nothing changes in Rankarr. If they use another address, add it to `PUBLIC_ORIGIN` after a comma. If that is this machine's own address in the VPN, also add it as a second pair of `ports` |
| **Another sign-on service**, such as Authentik, Authelia or Pangolin | This works, but for now people have to sign in twice: once there, and once with Jellyfin. Put the service's address in `TRUSTED_PROXY` |
| Directly on the internet | At your own risk. At the very least use `https`, [`compose.hardened.yml`](compose.hardened.yml) with `SIGN_IN=jellyfin`, and strong passwords in Jellyfin. Anybody who guesses a password is in, and a Jellyfin user without a password lets everybody in |

Only open the admin page at home or over a VPN. Never put it on the internet.

### With Cloudflare Access

Cloudflare is optional. It is simply the only service of its kind that Rankarr supports so far. If you would like another one, or plain OIDC, open an issue or have a look at `lib/signin.ts`.

[`compose.hardened.yml`](compose.hardened.yml) contains everything for this setup: the tunnel, Rankarr in three containers, and a small Caddy that gives the admin page `https`.

1. At Cloudflare, make a [tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) with a public hostname, such as `rankarr.example.com`, that goes to `http://rankarr:8080`. Then make an Access application for the same hostname, with a policy that lists the email addresses of the people you want to let in.
2. Save `compose.hardened.yml` as your `compose.yml`. In `.env`, fill in the part for away from home and set `PUBLIC_ORIGIN=https://rankarr.example.com`. Also choose a name for the admin page that leads to this machine at home, such as `ADMIN_ORIGIN=https://rankarr-admin.home.arpa`.
3. Run `docker compose up -d --remove-orphans`.
4. Make your computer trust the admin page's certificate. Run `docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt rankarr.crt`, then add that file to the trusted authorities of your browser or computer. Don't get used to clicking the warning away: it is how you would notice that somebody else is answering in Rankarr's place. If you would rather have a real certificate here too, use a Caddy image with the module for your DNS provider, and in the Caddyfile at the bottom of `compose.yml` replace `tls internal` with that module's `tls { dns ... }`.
5. On the admin page, fill in the email address that each person signs in with.

People then use the same address at home and away.

## Settings

Most settings are on the admin page, under **Settings**: when notifications are sent, how much is requested ahead of time and how much disk space to keep free, the app on the TV, the language of the house, and the name Rankarr goes by. Changes there take effect immediately.

The settings below are in `.env`, because they are secret, are needed before anybody can sign in, or limit how much can go wrong. After changing one, run `docker compose up -d` again. The column "For" says which part of Rankarr uses it. That only matters with `compose.hardened.yml`, where each part has its own container.

| Setting | For | What it is |
| --- | --- | --- |
| `HOME_ADDRESS` | compose | This machine's address on your home network. The ports are only opened on that address |
| `PUBLIC_ORIGIN` | web, worker | The address people type, such as `http://192.168.0.10:8080` or `https://rankarr.example.com`. Separate several with commas |
| `ADMIN_ORIGIN` | admin | The same, for the admin page |
| `SIGN_IN` | web, admin | `jellyfin`: people sign in with their Jellyfin password. `cloudflare`: Cloudflare Access says who somebody is, and Rankarr asks for no password. Default: `jellyfin`, or `cloudflare` once `ACCESS_ISSUER` is filled in |
| `TRUSTED_PROXY`, `ADMIN_PROXY` | web, admin | The address of your reverse proxy, as the container sees it. Separate several with commas. Once this is set, every other address is refused. The proxy has to pass on each visitor's address in `X-Forwarded-For`, otherwise wrong passwords are counted for everybody together. Caddy and `cloudflared` do so by themselves; nginx needs `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`. With Cloudflare Access, `TRUSTED_PROXY` is required: it is the address of `cloudflared` |
| `ACCESS_ISSUER` | web | Cloudflare Access: `https://<your team>.cloudflareaccess.com` |
| `ACCESS_AUD` | web | Cloudflare Access: the application's "Application Audience (AUD) Tag" |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | admin | The login for the admin page |
| `ADMIN` | admin | Only with `compose.hardened.yml`: `1` makes a container serve the admin page and nothing else |
| `JELLYFIN_URL`, `JELLYFIN_KEY` | worker | Jellyfin's address and API key. Default address: `http://jellyfin:8096`. The web part uses the address too, to check passwords. If Jellyfin is behind a proxy, use Jellyfin's own address, because redirects aren't followed |
| `SEERR_URL`, `SEERR_KEY` | worker | Seerr's address and API key. Default address: `http://seerr:5055/api/v1`. The `/api/v1` is required |
| `WRITE` | worker | What Rankarr may change, separated by commas. Empty means nothing. `stars`: put favourites on people's watchlists in Seerr. `seen`: mark titles as watched in Jellyfin. `requests`: "Get it now". `ahead`: requests ahead of time. `tv`: Play on TV; without it, the pages don't mention a TV at all. `languages`: set the sound and subtitles that people choose under Settings in their own Jellyfin account |
| `TV_USER` | worker | The Jellyfin user that the TV is signed in as. Default: `tv` |
| `LG_HOST`, `LG_MAC`, `LG_INPUT`, `LG_KEY` | worker | An LG TV that Play on TV may turn on and off: its address, its MAC address, the input the computer is on (such as `HDMI_3`) and its key. See "Turning the TV on" |
| `LG_WAIT` | worker | How many seconds Play on TV waits after it has turned that TV on, before it starts anything. Default: 6. Raise it, to 10 for example, if a receiver or soundbar wakes up later than the TV and misses the beginning |
| `PC_HOST`, `PC_MAC`, `PC_KEY`, `PC_PORT` | worker | The computer at the TV, if Play on TV may wake it and open the player there: its address, its MAC address, Rankarr's key and the port (default: 8770). See [The computer at the TV](docs/tv-computer.md) |
| `MEDIA_DIRS` | worker | Sonarr's and Radarr's folders **as Jellyfin sees them**, such as `/data/movies,/data/tv`. Titles outside these folders are never listed as ready to remove. If it is empty, any title can be listed |
| `REQUESTS_PER_PERSON`, `REQUESTS_PER_DAY` | worker | How many times a day one person can press "Get it now" (default 20), and how many requests Rankarr makes a day in total (default 60) |
| `SYNC_SECONDS`, `STARS_SECONDS` | worker | How often Rankarr reads Jellyfin and Seerr (default 900), and how often it looks for new favourites in Seerr while somebody has Rankarr open (default 15) |
| `TZ` | all | Your time zone. All times in Rankarr use it |
| `SOURCE_URL` | web | Where to find the source code of the version you run. Change it if you changed Rankarr |

## Turning the TV on

Optional, and only for LG TVs with webOS. Play on TV then turns the TV on and switches it to the computer before it starts, and you can turn the TV off from your phone: the host, and people who have "Plays from Browse" on the admin page.

1. On the TV, allow it to be turned on over the network. The setting is called "Mobile TV On" or "TV On With Mobile", then "Turn on via Wi-Fi". It counts for a cable too.
2. With the TV on and showing the computer, run this, with the TV's address in place of `ADDRESS`. Accept the question on the TV with the remote.

       docker compose exec rankarr-worker node worker/lg-pair.ts ADDRESS

   With `compose.example.yml` the container is called `rankarr`.
3. Put the settings it prints in `.env`, then run `docker compose up -d`. `LG_KEY` is a key to your TV: keep it to yourself. Give the TV a fixed address in your router.
4. A sleeping TV only hears a packet that is sent to everybody on your home network, and Docker's own networks don't let that out. Give the container that holds the worker a second network of the type `macvlan`, with an address on your home network. Docker explains how under [Macvlan network driver](https://docs.docker.com/engine/network/drivers/macvlan/).

If the player on a computer isn't always open, Rankarr can open that too, and the TV can go off when that computer goes to sleep: see [The computer at the TV](docs/tv-computer.md).

## Safety

Rankarr has three parts: the pages that people open, the admin page, and a worker that talks to Jellyfin and Seerr. You can run them in two ways, with the same image and the same data:

| | Containers | If somebody breaks into the pages |
| --- | --- | --- |
| [`compose.example.yml`](compose.example.yml) | one | they can also get the keys to Jellyfin and Seerr, as with most apps like this |
| [`compose.hardened.yml`](compose.hardened.yml) | three | they find no keys: only the worker has those, and it can't be reached from outside |

To switch, replace your `compose.yml` with the other file and run `docker compose up -d --remove-orphans`. With three containers, the log to read is that of `rankarr-worker`.

**Signing in**

- Only people you enabled can sign in, and nobody sees the pages without signing in.
- Rankarr passes a Jellyfin password to Jellyfin to check it, and doesn't store it. After that, the browser keeps a cookie.
- After five wrong passwords from one computer, or twenty for one user name, signing in is blocked for some minutes. People who are already signed in don't notice. If Jellyfin locks accounts after wrong passwords, these count there too.
- People are signed out after 90 days without a visit, when they press "Sign out" in Settings, when you untick "Enabled" on the admin page, or when their user is disabled or removed in Jellyfin. That last one can take a quarter of an hour to be noticed.
- Changing a password in Jellyfin doesn't sign anybody out of Rankarr. "Sign out everywhere" does.
- Before you change `SIGN_IN`, check on the admin page who is enabled. With Cloudflare, only people with an email address there can get in. With Jellyfin, everybody who is enabled can.

**What each part can do**

- The pages ask Jellyfin whether a password is right, and call no other app. Everything else that people do there is written down as a task, which the worker checks and carries out.
- The admin page has its own port (8081) and its own login. With `compose.hardened.yml` it has its own container as well.
- Everything runs without root and without capabilities, and can't change its own program files. It can only write to `/data`, the volume with the database and the posters. Your films and series aren't mounted.

**What people see of each other**

- People in a group see each other's votes. They see each other's favourites too, unless a person or a group turns that off.

If you find a security problem, see [`SECURITY.md`](SECURITY.md).

## Help

Rankarr is a hobby project, made for one household and shared in case it suits yours. If something doesn't work or isn't clear, [open an issue](https://github.com/rankarr/rankarr/issues). Answers and fixes come when there is time for them, and not every idea will fit.

## More

- [How it works](docs/how-it-works.md): the ranking, the votes, the TV, and why a title isn't in a vote.
- [Contributing](CONTRIBUTING.md): trying Rankarr with a made-up household, and running the tests.

## Updating and backing up

To update, run `docker compose pull` and then `docker compose up -d`. The changes in each version are listed under [Releases](https://github.com/rankarr/rankarr/releases). A version is only published once all its tests have passed.

If you would rather build it yourself, clone this repository, replace the `image:` line in `compose.yml` with `build: .`, and use `docker compose up -d --build`.

Everything Rankarr stores is in one folder, `/data`: a database, `rankarr.db`, and the posters. Stop Rankarr before you copy it.

## Licence and thanks

[AGPL-3.0](LICENSE). You may use, change and share Rankarr. If you let other people use a version you changed, even just over a network, you have to offer them its source code.

Posters and details come from TMDB, partly through Seerr. This product uses the TMDB API but is not endorsed or certified by TMDB. Pictures of episodes come from TMDB or [TheTVDB](https://thetvdb.com), whichever Seerr uses. The list of anime in each season and what a title's window says about an anime come from [AniList](https://anilist.co), matched with [Fribb's anime-lists](https://github.com/Fribb/anime-lists).

Rankarr isn't part of Jellyfin, Seerr, Sonarr or Radarr.
