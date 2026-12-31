# Security

**Please don't open a public issue for a security problem.** Use "Report a vulnerability" on this repository's Security tab: only the maintainers can read it.

Say what somebody could do with it, and how to see it happen. Rankarr is made in spare time, so an answer can take some days.

Only the newest version gets fixes.

## How far somebody would get

The pages are the only part that people from outside should ever reach, and better only after something else has checked them (README, "Away from home"). **In one container** (`compose.example.yml`), whoever took it over could get everything that container has: the keys of Jellyfin and Seerr, and the login of the admin page.

**In three containers** (`compose.hardened.yml`) it holds no keys. Whoever took it over could still change everything in Rankarr's own database: favourites, votes, who may sign in. With `SIGN_IN=jellyfin` they could also read the Jellyfin passwords that people type from then on. Through the worker they could mark things as watched, start something on the TV, turn that TV on or off, wake the computer at it and open the player there, and ask Seerr for titles, as far as `WRITE` allows. They shouldn't be able to get a key, delete anything in Jellyfin, or make the worker call another address. If you find a way, please report it.

## What counts

- Getting in without being signed in, or acting as somebody else.
- Getting at the keys of Jellyfin or Seerr from the web app, or making the worker do what it shouldn't.
- Reaching the admin page's functions from the web app.

- Seeing favourites, hate watches or ratings that somebody keeps to their groups, without being in one of those groups.

These are on purpose:

- People in a group see each other's votes and what each of them has seen. Favourites are shown to everybody until somebody changes that in Settings.
- The admin page only has a password, and at home it may go over plain `http`. It isn't meant for the internet.
