# Security

**Please don't open a public issue for a security problem.** Use "Report a vulnerability" on this repository's Security tab: only the maintainers can read it.

Say what somebody could do with it, and how to see it happen. Rankarr is made in spare time, so an answer can take some days.

Only the newest version gets fixes.

## How far somebody would get

The pages are the only part that people from outside should ever reach, and better only after something else has checked them (README, "Away from home"). **In one container** (`compose.example.yml`), whoever took it over could get everything that container has: the keys of Jellyfin and Seerr, and the login of the admin page.

**In three containers** (`compose.hardened.yml`) it holds no keys. Whoever took it over could still change everything in Rankarr's own database: favourites, votes, who may sign in. With `SIGN_IN=jellyfin` they could also read the Jellyfin passwords that people type from then on. Through the worker they could mark things as watched, start something on the TV and ask Seerr for titles, as far as `WRITE` allows. They shouldn't be able to get a key, delete anything in Jellyfin, or make the worker call another address. If you find a way, please report it.

## What counts

- Getting in without being signed in, or acting as somebody else.
- Getting at the keys of Jellyfin or Seerr from the web app, or making the worker do what it shouldn't.
- Reaching the admin page's functions from the web app.

Everybody in one house seeing everybody's favourites and votes is on purpose. So is that the admin page has only a password, and at home may go over plain `http`: it isn't meant for the internet.
