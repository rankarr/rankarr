# How Rankarr works

This page explains what Rankarr does and why, for people who are curious or want to change it. Comments in the code refer to its sections by name.

## Decisions

**People and lists**

- Each person in Rankarr is a Jellyfin user, and has the same user in Seerr. A favourite here is a title on that person's watchlist in Seerr.
- The admin page lists everybody in Jellyfin. Only the people who are enabled there can use Rankarr.
- Rankarr recognises people by their Jellyfin id, so renaming a user in Jellyfin or Seerr changes nothing here. If a user is removed and a new one gets the same name, the new user can't sign in until somebody confirms on the admin page that it is the same person. Otherwise anybody in Jellyfin could take a name that has become free.
- One person is the **host**: the person whose house it is, with the server and the TV. The first person to be enabled becomes the host, until another is chosen on the admin page.
- A **group** is a set of people who watch together. Each group has an owner, who makes its decisions: what is on now, which title is locked in, and what is skipped. These can be undone for 30 days.
- People can also have a list of their own, for watching alone. It has no vote, just their best five and a "Watch this" button.
- Each person and each group decides who can see their favourites. See "Who sees what" below.
- Films and series can be sorted into **categories**. Each category is ranked and voted on separately, and has its own queue. A group chooses which categories it watches, and can leave out all films or all series. See "Categories" below.

**Categories**

- A new Rankarr has no categories. Everything is ranked together, and the pages don't mention categories. You make them on the admin page, with a name and rules.
- The rules use what Seerr knows from TMDB: original language, country, genre and keyword. A title has to match every row you fill in, but only one of the values in that row. A category without rules only contains the titles that people put there by hand.
- A title goes into the first category that matches, from the top of the list, so it is never in two. Titles that match none go into the last category, "Other", which you can rename.
- If a title is in the wrong place, "Wrong category?" in its window moves it for everybody. The rules won't move it again after that.
- **Anime** is a built-in category that you can turn on or off. It is built in because other features depend on it: Seasons in Swipe, and the option to wait for the last episode of anime only. It contains titles with TMDB's keyword "anime", and animation in Japanese, Chinese or Korean.
- Changing the rules moves titles between categories, but never changes favourites or rankings. A title in a group's queue stays where it is until it leaves the queue. You can't remove a category while a group has a title from it in its queue.
- Rankarr stores a category by its id, so renaming it changes nothing else. Languages, countries and genres are stored as TMDB's codes and numbers, so the language Seerr is set to doesn't matter.

**Films**

- A group's top 5 is worked out from everybody's own ranking. Each person says yes or no to those films on their own phone. The group's owner sees the result and chooses the film. A film that is skipped stays away for three days.
- If you say no to one of your own favourites for the third time, it drops below your top 5, and Pick asks whether you still want to see it. Until you answer, Pick doesn't use it in other questions.

**Series**

- Each group has a queue of three series: the one it is watching now, and the next two. When the group finishes one, the others move up. Tap the second or third to see how far the group is with it. The group's owner can also play that one on the TV, without changing the order.
- While there is a free place in the queue, the group holds a **round** to fill it:
  1. **Your five.** Rankarr shows you your favourites one at a time, best first, and you put forward up to five. The one with the star is guaranteed a place in the final. That is your highest ranked, unless you give the star to another one, which only counts for this vote.
  2. **The final** begins when everybody has handed in their five, or when the group's owner starts it. It contains everybody's starred title and the strongest of the rest, up to four more titles than there are people. Everybody puts these in order. Rankarr then compares every title with every other title, and the one that wins the most comparisons wins the final. This means that a title everybody has second can beat three different first choices.
- Each final fills one place. The owner locks in the winner, or skips to the next title.
- If the series you are on needs a season that isn't here, the queue says so. When that isn't downloading either, the owner can let the next series in the queue go first ("Watch ... first"); the other one comes right after it. This can be undone.
- Two groups that watch on the TV can't watch the same series at the same time, because the TV has one Jellyfin account, which remembers only one place in each series. This doesn't apply to groups whose people each watch on their own screen, or when Play on TV is off for everybody.
- A series that everybody in the group has seen leaves the vote. If only you have seen it, your favourite counts as a recommendation to the others, unless you rated it 4 or less.

**Not in a vote yet**

- **A series that is still airing** can be a favourite and can be ranked. Some groups would rather wait for its last episode before they vote on it. Each group's owner chooses whether to wait for all series, only for anime (the default), or for none. You choose the same for your own list.
- **A film or series that was asked for and not found** after three days leaves the vote until it is here. For a series, what counts is the season your group needs next: that earlier seasons are here is no help if you have seen them. It then says "needs season 3 next" under "Left out for now". For other groups, who still have to see the first season, nothing changes. A title nobody has asked for yet stays in the vote, because being voted in is what makes Rankarr ask for it.
- Seerr says when a series has finished. For anime, Rankarr asks AniList first. If a group doesn't wait, and votes in a series that is still airing, the episodes that are out are requested straight away and the rest follow as they air.
- **A series that has paused halfway**, with a date for its return, gives people who wait for last episodes a choice: "Watch now", "Wait for the rest" or "Not for me". The card says what is coming: a new season and its number, or the next part of the current season and the episode it starts with.
- **A new season** of a series you had completely seen gives you the choice "Carry on", "Not now" or "Done with it".
- Under each category, Vote shows which titles are left out and why.

**On top of the deck in Swipe**

Two kinds of card don't wait for their turn. They lie on top of Everything, films or series, whichever category is chosen:

| Card | Why it is on top | Left, up, right |
| --- | --- | --- |
| **New season** | A series you had completely seen has a new season. If one of your lists waits for last episodes, the card comes when the season has finished airing | Done with it, Not now, Carry on |
| **On a break** | One of your favourites has stopped airing, with a date for more, and one of your lists waits for last episodes | Not for me, Wait for the rest, Watch now |

They are questions, not titles to like or dislike. That is why they have an outline, the reason in the corner, and other colours for their answers. If more of the new season is still to come, the card says "New season" and offers "Wait for the rest" and "Watch now". Questions don't count for the ten, and a skipped one comes back the next day. A question isn't asked while the series is in the queue of one of your groups.

**Saying no, from mild to final**

| Button | What it does |
| --- | --- |
| Skip | Nothing, except that the title goes to the back of the deck |
| Not now, on Vote | You don't put the title forward in that group for 1 month. If you press it again later, that becomes 3, 6 and then 12 months |
| Not now, on something you have seen ("Fancy a rewatch?" in Pick, and Watched in Swipe) | Rankarr doesn't suggest a rewatch for the same periods, in any group. "Not now" in Browse lists these titles, so you can bring one back sooner |
| Not for this group | You don't put the title forward in that group again. Your other groups aren't affected |
| Done with it | For something you have seen: Rankarr doesn't show it to you again |

These buttons only affect you. Other people can still put the title forward.

**Hate watch:** a title so bad that you want to see it. It isn't a favourite and isn't ranked. Hate watches have their own vote, on a red page behind the devil icon.

**Seen part of it:** if you have seen part of a series, wherever that was, you can tell Rankarr which episode you saw last. A group starts after the last episode that everybody in it has seen.

## Ranking

For each person, every favourite has a score, and a measure of how uncertain that score is. People don't see either of them, and they aren't stored: Rankarr works them out from the person's picks each time (`lib/rank.ts`). Online games rate their players in the same way.

- **A pick** shows up to three titles. The one you choose goes up and the others go down. They move further when the result is a surprise, and when their scores were still uncertain.
- **Rankarr asks the questions it can learn the most from**: first about the titles around the edge of your top 5, then about those around number 1. It doesn't ask you to compare the same two titles again within 60 days, unless you chose to rank one of them again.
- **It stops asking when it is sure enough**, not when every place is proven. Two favourites that you like almost equally may swap places.
- **Between two neighbours, your own pick decides.** If two titles end up next to each other, the one you picked the last time you saw them together is placed higher, whatever their scores are.
- **You get twenty picks to begin with** in each category, and at most four a week after that. "5 more picks" gives you more if you want them.
- **Old picks count for less.** Scores slowly become more uncertain again, so your ranking follows your taste as it changes.
- **"Can't decide"** puts a question off for a day.

There are three ways to tell Rankarr more than a pick does:

| | What it does |
| --- | --- |
| **Must watch:** swipe right and hold until the card catches fire, hold the button below the card, or hold the heart in Browse | Adds a favourite that starts with a higher score. Picks can still move it down. Press the heart or the button again to make it an ordinary favourite |
| **Pin** | Makes a title your number 1, whatever its score, until you have seen it or remove the pin. You can pin one title in each category, and Rankarr asks before it moves the pin from another one. A pin also counts as one pick over the two titles that were at the top |
| **Rank it again** | Resets the title's score, and makes the next question about it |

**More about a title** is in its window: tap a poster anywhere, or the top card in Swipe. What you do there counts for the card too. The worker fetches it when somebody opens the window: the trailer (YouTube, which hears nothing before you press play), a picture of each of the first four episodes and, for anime, AniList's description, tags and studio. AniList has every season apart, so Rankarr takes the first: a later one tells how the one before it ended. It is kept for a week at most, as AniList doesn't want to be copied.

**When you have seen a title**, Rankarr keeps its score, its place and the date, to compare with your rating later. If you marked it as watched by mistake, undo "Watched" and it returns to its old place. If you carry on with a new season, the series starts with the score it had, but with more uncertainty. Rankarr also keeps every rating you ever gave, and uses the last one.

This table shows how many picks a ranking takes, and how many of the top five are right by then. It comes from a simulation of a person whose taste doesn't change, without the weekly limit.

| Favourites | Picks | Right |
| --- | --- | --- |
| 5 | 5 | (all five are in it) |
| 20 | 20 | 94% |
| 40 | 35 | 92% |
| 80 | 59 | 93% |

**A group's order** is the average of everybody's scores. For each person, their top title counts as 1, and each one below it a little less. From about the twentieth place down, a title adds almost nothing, so a long list doesn't count for more than a short one. A favourite that Rankarr knows nothing about yet counts as 0.5, or 0.25 if that person has more than 20 favourites. A pinned title counts slightly more than a number 1. Titles that somebody in the group still wants to see for the first time come first. Titles that are only recommended by people who have already seen them come after those.

## Who sees what

- **In a group**, people always see each other's votes, the titles each person put forward, and who has seen a title. The group needs these to decide.
- **Favourites**, hate watches and ratings can be kept more private. Under Settings, each person chooses whether everybody in Rankarr can see theirs (the default), or only the groups that share favourites.
- **Each group's owner** chooses whether the group shares favourites. If it does, its members see each other's favourites, even those of people who don't show theirs to everybody. Settings shows you which groups share yours.
- **People who have no group in common** can stay strangers to each other. If you only show your favourites to your groups, they don't appear in anybody else's deck. A title that is only in Rankarr because of you isn't in their Browse either. They may still come across it, because it is in the library or because they search for it, but nothing tells them that somebody likes it.
- Sometimes a page has to explain why a title is being kept. If you aren't allowed to know whose favourite it is, it says "somebody else". The names of the main users are shown to everybody.

## Notifications

Rankarr uses web push, encrypted for each browser. On an iPhone, notifications only work in the app on the home screen.

It sends a notification when:

- a round or its final has begun. It is sent ten minutes later, to the people it is waiting for;
- one of your favourites has finished airing, or a new season needs an answer from you;
- there are new anime in a season you have swiped in, at most every three days;
- you have new favourites to rank, at most once a week, and only if you have ranked some before;
- an intro can be skipped ("Skip the intro?"). This goes to the group's owner while something plays.

"Skip the intro?" can come at any hour. The others are sent once each, between 09:00 and 22:00 in the time zone of `TZ`. You can change those hours on the admin page, under Settings.

Rankarr only sends notifications through the push services of Google, Mozilla, Apple and Microsoft. It ignores any other address a browser gives it.

## Watching apart

A group doesn't need a TV that Rankarr controls. Its members can vote here, and then watch in a Jellyfin watch party (SyncPlay) or each in their own time. Jellyfin marks what each person has seen on their own account, and Rankarr uses that: a film leaves the vote once everybody has seen it.

In a watch party, each person can have their own sound and subtitles. Choose them before the party starts: if somebody changes the sound halfway, Jellyfin's web player loses the subtitles (seen in version 12.4).

## Sound and subtitles

- Each person chooses their own sound and subtitles in Settings. Subtitles are shown when the sound is in a different language from the subtitles. With `languages` in `WRITE`, Rankarr sets this in the person's Jellyfin account. It does so once each time they choose, so later changes in Jellyfin are kept.
- **The TV** uses what the host chose. If the host chose nothing, it plays the original language, with subtitles in the language of the house (set on the admin page) if that is a different one. A film's original language is sometimes only that of the country that paid for it. If TMDB says that it isn't spoken in the film, Rankarr takes a language that is.
- On the TV, Rankarr picks the full subtitles rather than a track with only signs and songs, and avoids commentary tracks.
- If somebody changes the sound to another language on the TV itself, or turns subtitles on or off there, Rankarr remembers it for that series or film, for the group that is watching: also in the next episodes, and when it goes on another day. So an anime can be in English from the first episode to the last. This works for what was started from Rankarr. Subtitles that Jellyfin remembers by itself don't count.

## Play on TV

This is for people on the couch, at the host's TV. It is off until `tv` is in `WRITE`. After that, you can turn it off for a single group, in Settings or on the admin page. That group then has no Play on TV, and doesn't stop other groups from watching the same series.

The TV is signed in to Jellyfin as a user of its own, `TV_USER`. Rankarr remembers which list pressed Play, and marks episodes as watched for the people on that list.

- **Play on TV** resumes a half-watched episode, a little before where it stopped, or plays the next one. It refuses if the TV isn't available or is playing something else. If Rankarr can't start playing within 20 seconds, it drops the request, so nothing starts by itself later. The exception is a computer that has to start first ([The computer at the TV](tv-computer.md)): that gets three minutes, the page says so, and there is a Cancel button.
- When an episode has been watched to the end, Rankarr marks it as watched for everybody in the group, each on their own Jellyfin user. If somebody wasn't there, untick them under "Watching". You can also do that afterwards.
- Everybody in the group can pause, resume and stop, and cancel while it is still starting. If the player on the TV is closed before it begins, Rankarr gives up after a few seconds. Only the group's owner gets "Skip intro".
- **An LG TV can be turned on and off too**, if you set that up (README, "Turning the TV on"). Play on TV then turns it on and switches it to the computer first. If the TV is on and shows something else, such as a game console, Rankarr leaves it alone and says so. "Turn off the TV" is on the Vote page and in Browse, for the host and for people who have "Plays from Browse" on the admin page, while the TV is on, shows the computer and nothing plays.
- **The computer at the TV can be woken too**, and the player on it started and brought to the front, with a small program there (`docs/tv-computer.md`). If something else is playing or full screen on it, Rankarr leaves it alone and says so.
- If the TV was turned off while a video was paused, Resume starts the video again from the same place. A player that was left open keeps sending its sound to the TV that went away, and would stay silent.
- **If somebody starts an episode with the TV's own remote**, Rankarr marks nobody. It asks the group's owner, or the host, who watched.

## Requests

Rankarr sends requests to Seerr, and Seerr decides what happens with them.

- **Get it now** makes a request in the name of the person who presses it, with the rights they have in Seerr. For a series, it requests the first season. Each person can do this at most 20 times a day (`REQUESTS_PER_PERSON`).
- **Ahead of time** (`ahead` in `WRITE`), Rankarr requests titles at 03:45, at most four a night (you can change this on the admin page, under Settings). It does this for each person who has a list of their own and may make requests in Seerr. It requests their five best films, and the first season of their five best series. Only titles that they pinned, or whose place is certain enough from their own picks, are included.
- With `ahead`, Rankarr doesn't wait for the night once something is decided. When a group votes in a series, or you start one on your own list, it requests the whole series within about ten minutes. It does the same for a film chosen for tonight. This only works if the group's owner may make requests in Seerr. For a list of your own, you need that permission yourself.
- Requests ahead of time are made as the Seerr user that the API key belongs to. Rankarr doesn't request a title again if it was declined in Seerr.
- Rankarr never makes more than 60 requests a day in total (`REQUESTS_PER_DAY`).
- None of these automatic requests are made if there is less free disk space than the minimum on the admin page (0.2 TB unless you change it).

## Done with it

This is a list of titles that could be removed from the disk. **Rankarr only makes the list. It can't remove any files.**

- On the admin page, under "has to be done with it", you tick the main users. A title is listed when all of them are done with it, nobody else still wants to see it, and it isn't in a queue, in a final, on the TV or still airing.
- If one of the main users has never seen a title, Pick asks them: "I want to watch it", "Not for me, it can go" or "Keep it here".
- Anybody can press "Keep it here", which keeps a title off the list for as long as they like.
- The host chooses from the list on the page Clean up. Rankarr only records that choice; removing the files is up to you.
- Titles outside `MEDIA_DIRS` are never listed.

## How it is built

- The pages and the web server use Vue and Nuxt, and the worker uses Node.js. Everything is written in TypeScript. The database is SQLite, through Node's own module.
- One image contains three parts: the web app, the admin page and the worker. They share one database file. `start.ts` runs them side by side in one container and gives each only its own settings. `compose.hardened.yml` gives each its own container.
- **The web app makes no calls to other apps**, with one exception: it asks Jellyfin, without a key, whether a password is right. For everything else it writes down a task. The worker checks the task against its own limits and carries it out within seconds. The reason is that the keys to Seerr and Jellyfin give administrator rights, and the web app is the part that can be reached from the internet.
- The worker reads Jellyfin and Seerr every 15 minutes (`SYNC_SECONDS`). While somebody has Rankarr open, it also looks for new favourites every 15 seconds (`STARS_SECONDS`).

**A slow or broken connection only costs time.** Everything a page sends goes through `app/utils/line.ts`, which works like this:

- Your actions are sent in the order you did them.
- When a page asks for data, that waits until your earlier actions have been sent. If you do something in the meantime, the page asks again.
- If an action gets no answer, it is sent again until it does. Each action has a key, which tells the server whether it has already carried it out (`server/utils/once.ts`).
- On a good connection, nothing has to wait. After two failed tries, the page says "No connection. Trying again…".
- Actions that are waiting to be sent only exist on the open page. If you close the app before the connection is back, they are lost.
- "Play on TV" and the other TV buttons give up after half a minute, or a minute and a half if the TV has to be turned on first, so nothing starts by itself later.

| Folder | What is in it |
| --- | --- |
| `lib/` | The rules: `rank.ts` the ranking, `lists.ts` votes and queues, `tv.ts` the TV, `ahead.ts` requests, `going.ts` titles that could be removed, `people.ts` people and groups, `signin.ts` who can sign in and who stays signed in, `categories.ts` sorting titles into categories, `db.ts` the tables |
| `worker/` | Everything that talks to Jellyfin, Seerr and AniList, and the notifications |
| `server/` | The web server: `middleware/auth.ts` stops anybody who isn't signed in, `utils/signin.ts` checks passwords with Jellyfin, `utils/ctx.ts` reads the sign-in from Cloudflare, `utils/admin.ts` is for the admin page, `utils/once.ts` makes sure that an action sent twice is carried out once |
| `app/` | The pages. `utils/line.ts` handles everything they send to the server |
| `test/` | Unit tests, and a made-up household with its browser tests |
