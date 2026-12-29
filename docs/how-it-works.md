# How Rankarr works

What it does and why, for who wants to know, or wants to change it. The code points here by the name of a section.

## Decisions

**People and lists**

- A person is a Jellyfin user. Seerr knows the same user, so a favourite here is a title on that person's watchlist there. The admin page lists everybody in Jellyfin, and only who is enabled there can use Rankarr. They are known by Jellyfin's own id, so renaming a user in Jellyfin or Seerr changes nothing here. Is that user gone, and does another one have the name now? Then somebody has to say on the admin page that it is the same person, before they can sign in: anybody in Jellyfin can take a name that is free.
- One of them is the **host**: the person whose house it is, with the disks and the TV. That is the first one to be enabled, until another is chosen on the admin page.
- A **group** is the people who watch together. It has an owner, who decides for the group: what is on, what is locked in, what is skipped. That can be undone for 30 days.
- Somebody can also have a list of their own, for watching alone: no vote, just their best five and "Watch this".
- Who sees whose favourites is up to each person and each group. See "Who sees what" below.
- Films and series can be sorted into **categories**, each ranked and voted on by itself, with a queue of its own. See "Categories" below. A group chooses which it watches, and can leave out all films or all series.

**Categories**

- A new Rankarr has none: everything is together, and no page mentions them. They are made on the admin page, with a name and rules.
- The rules go by what Seerr has from TMDB: original language, country, genre and keyword. Every row that is filled in has to fit, and of a row one is enough. A category without rules only holds what somebody puts there.
- A title goes into the first category that fits, from the top of the list, so it is only ever in one. What fits nowhere is in the last, "Other", which can be called something else.
- "Wrong category?" in a title's window puts it right for everybody, and no rule moves it after that.
- **Anime** is built in, to be switched on or off, because more hangs on it: Seasons in Swipe, and a choice to wait for the last episode of anime alone. It is what has TMDB's keyword "anime", and animation in Japanese, Chinese or Korean.
- Changing the rules moves titles, never favourites or rankings. What is in a group's queue stays where it is until it is out of it. A category can't be removed while a group has something of it in its queue.
- Everything is kept by a category's id, so another name changes nothing else. Languages, countries and genres are TMDB's codes and numbers, so it doesn't matter which language Seerr is set to.

**Films**

- The group's top 5 comes from everybody's own order. Each person says yes or no, on their own phone. The group's owner sees the result and chooses; a skipped film stays away for three days.
- The third time you say no to your own favourite, it drops below your top 5, and Pick asks whether you still want to see it.

**Series**

- A queue of three: what is on now, and two after it. When one ends, the rest move up. Tap the second or third to see how far you are with it; the group's owner can play it on the TV as well, and the order stays. While a place is free there is a **round** for it:
  1. **Your five.** Your favourites come up one at a time, best first. You put forward up to five. The one with the star is sure of a place in the final: your highest ranked, unless you give the star to another one, for that vote only.
  2. **The final** begins when everybody has handed in, or when the group's owner says so. In it are everybody's starred one and the strongest of the rest: four more titles than there are people. Everybody puts them in order. Every title then meets every other one, and what wins the most meetings wins. So what everybody has second can beat three different firsts.
- One final fills one place. The owner locks a title in, or skips to the next.
- Two groups that watch on the TV are never on the same series at the same time: the TV has one Jellyfin account, with one place in it. A group whose people each have a screen of their own can be on any series, and so can everybody where there is no TV in Rankarr.
- What everybody in the group has seen leaves the vote. What only you have seen counts as your recommendation, unless you rated it 4 or less.

**Not in a vote yet**

- **What is still airing** can be a favourite and be ranked. Whether it waits for its last episode before it comes up in a vote is chosen for each group, by its owner, and for your own list, by you: all series, only anime (how it starts), or none. AniList says when an anime is over, or else Seerr; for every other series Seerr does. In a group that doesn't wait, a series that is voted in while it airs is asked for with the episodes that are out, and the rest follow as they come.
- **What stopped halfway**, with a date for more, asks whoever waits for last episodes: "Watch now", "Wait for the rest" or "Not for me". It says what comes: a new season and its number, or the next part of the one that is on and the episode it begins with.
- **A new season** of something you had seen all of asks "Carry on", "Not now" or "Done with it".
- Vote says what is left out and why, under each category.

**Saying no, from mild to final**

| Button | What it does |
| --- | --- |
| Skip | Nothing. It goes to the back of the deck |
| Not now, on Vote | You don't put it forward in that group for 1 month, then 3, 6 and 12 |
| Not now, on something you have seen ("Fancy a rewatch?" in Pick, and Watched in Swipe) | No rewatch for as long, in any group. Browse, "Not now" lists what is put away, to bring it back sooner |
| Not for this group | You don't put it forward there again. Your other groups notice nothing |
| Done with it | For something you have seen: it doesn't come up for you again |

None of these keeps a title from the others: they can still put it forward.

**Hate watch:** so bad you want to see it. It isn't a favourite, isn't ranked and has a vote of its own, on a red page behind the devil.

**Seen part of it:** say which episode was the last one you saw, wherever that was. The group begins after what everybody in it has seen.

## Ranking

Nobody's order is stored. It is worked out from their picks every time.

- A pick shows three titles and saves two facts: the chosen one beats each of the others, for that person.
- A title is unbeaten if nothing beats it, directly or through others. When one unbeaten title is left, that is number 1. Take it out, and number 2 is found the same way. Only unbeaten titles are ever shown.
- It stops when your top 5 is settled; "Rank the next 5" goes on.
- A new favourite starts in the middle of a settled top 5, so it takes two or three picks to place.
- "Can't decide" puts that question off for a day.

How many picks that takes, simulated with somebody whose taste is steady:

| Favourites | To number 1 | To the top 5 | To rank all |
| --- | --- | --- | --- |
| 20 | 10 | 20 | 45 |
| 40 | 20 | 33 | 114 |
| 80 | 40 | 55 | 279 |

**More than 20 favourites in a category?** Then 20 are ranked, the shortlist, and the rest waits in the backlog. Once a week the lowest three change places with the first three of the backlog, but never the top 5.

**A group's order** is the average of everybody's scores: from 1 for their top title down to 0, and 0.5 for a favourite they haven't placed yet. What nobody has seen goes before what somebody has.

## Who sees what

- **In a group**, everybody always sees each other's votes, what each of them put forward, and who has seen something. That is what the group decides on.
- **Favourites**, with hate watches and ratings: each person chooses under Settings whether everybody in Rankarr sees theirs (how it starts), or only the groups that share them.
- **Each group** shares favourites or doesn't, which its owner chooses. Where it does, the people in it see each other's, whatever each of them chose for everybody else. Settings says in which groups yours are shared.
- **Friends who are in no group together** can stay strangers. What somebody keeps to their groups doesn't get into anybody else's deck, and a title that is only in Rankarr because of them isn't in Browse either. It can still turn up by itself, because it is in the library or somebody searches for it; nothing says then that somebody likes it.
- Where a page has to say why something stays, and the name isn't yours to know, it says "somebody else". The main users are known to everybody.

## Notifications

Web push, encrypted for each browser. On an iPhone they only work in the app on the home screen.

- A new round, and its final, ten minutes after it begins, to those it waits for.
- A favourite has finished airing, or a new season asks for an answer.
- New anime in a season you have swiped in, at most every three days.
- At most once a week: what is waiting to be ranked.
- "Skip the intro?", to the group's owner while something plays. This is the only one that comes at any hour. The others come between 09:00 and 22:00 (admin page, Settings), in the time zone of `TZ`, once each.

Only the push services of Google, Mozilla, Apple and Microsoft are ever called, whatever address a browser sends.

## Watching apart

A group doesn't need a TV here. Its people vote, and then watch in a Jellyfin watch party (SyncPlay), or each when it suits them. Jellyfin marks what somebody has seen on their own account, and Rankarr goes by that: a film leaves the vote once everybody has seen it. In a watch party everybody can have their own sound and subtitles. Choose them before it starts: when the sound is changed halfway, Jellyfin's web player loses the subtitles (seen in 12.4).

## Sound and subtitles

- Everybody chooses their own in Settings. Subtitles come when the sound is in another language than they are. With `languages` in `WRITE` it is set in their own Jellyfin account, once for every choice, so what they change in Jellyfin afterwards stays.
- **The TV** goes by what the host chose. Did they choose nothing: the original language, with subtitles in the language of the house (admin page) when that is another one.
- On the TV it takes the full subtitles, not the track with only signs and songs, and no commentary.

## Play on TV

For people on the couch, at the host's TV. Off until `tv` is in `WRITE`. After that it can be switched off for a group (Settings, or the admin page): then its people have no Play on TV there, and it keeps no other group from a series.

The TV is signed in to Jellyfin as a user of its own, `TV_USER`. Rankarr knows which list pressed Play, and marks for its people.

- **Play on TV** goes on in a half-watched episode, a little before where it was, or plays the next one. It refuses when the TV isn't there or plays something else. A press that couldn't be done within 20 seconds is dropped, so nothing starts by itself later.
- Watched to the end, an episode is marked for everybody in the group on their own Jellyfin user. Was somebody not there? Untick them under "Watching", also afterwards.
- Everybody in the group can pause, resume and stop. Only the group's owner gets "Skip intro".
- **Started with the TV's own remote?** Then it marks nobody, and asks the owner of the group, or the host, who watched.

## Requests

Rankarr asks Seerr, and Seerr decides.

- **Get it now** is a request in the name of whoever presses it, with their rights in Seerr: at most 20 a day each (`REQUESTS_PER_PERSON`), and for a series the first season.
- **Ahead of time** (`ahead` in `WRITE`), at 03:45, at most four titles a night (admin page, Settings): for each person who watches alone too and may request in Seerr, their five best films and the first season of their five best series. Only places that their own picks have settled count.
- A series that a group has voted in is asked for whole, and a film chosen for tonight too, at once. That needs a group whose owner may request in Seerr; for somebody who watches alone, they have to be allowed to themselves.
- Requests ahead of time are made as the user Seerr's key belongs to. What was declined in Seerr isn't asked for again. Whatever happens, no more than 60 requests a day (`REQUESTS_PER_DAY`).
- Nothing is asked for ahead of time with less room than was set on the admin page (0.2 TB, unless changed).

## Done with it

What could go from the disk. **Rankarr only makes the list; it can't remove a file.**

- On the admin page you tick who "has to be done with it", the main users. A title is on the list when each of them is, nobody else still wants to see it, and it isn't in a queue, a final, on the TV or still airing.
- Has one of them never seen it? Then Pick asks that person: "I want to watch it", "Not for me, it can go" or "Keep it here".
- Anybody can press "Keep it here", for as long as they like.
- The host picks from the list on the page Clean up. That is written down and nothing more: removing it is up to you.
- Titles outside `MEDIA_DIRS` are never on it.

## How it is built

- Vue and Nuxt for the pages and the web server, Node.js for the worker, TypeScript, and SQLite through Node's own module.
- One image with three parts: the web app, the admin page and the worker. They share one database file. `start.ts` runs them side by side in one container, each with only its own settings; `compose.hardened.yml` gives each a container.
- **The web app calls no other app**, but for one question to Jellyfin, without a key: is this password right? For everything else it writes down a task, and the worker does it within seconds, after checking it against limits of its own. The reason: a Seerr or Jellyfin key is an administrator's, and the web app is what the internet can reach.
- The worker reads Jellyfin and Seerr every 15 minutes (`SYNC_SECONDS`), and looks for new favourites every 15 seconds (`STARS_SECONDS`) while somebody has Rankarr open.

| Folder | What |
| --- | --- |
| `lib/` | The rules: `rank.ts` the ranking, `lists.ts` votes and queues, `tv.ts` the TV, `ahead.ts` requests, `going.ts` what can go, `people.ts` people and groups, `signin.ts` who may come in and who stays signed in, `categories.ts` what goes where, `db.ts` the tables |
| `worker/` | Everything that talks to Jellyfin, Seerr and AniList, and the notifications |
| `server/` | The web server: `middleware/auth.ts` lets nobody past who isn't signed in, `utils/signin.ts` asks Jellyfin, `utils/ctx.ts` reads what Cloudflare says, `utils/admin.ts` is for the admin page |
| `app/` | The pages |
| `test/` | Unit tests, and the made-up house with its browser tests |
