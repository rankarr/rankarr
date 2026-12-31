// The one SQLite file the pages, the admin page and the worker share. Node's own SQLite: nothing to compile.
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

export type DB = DatabaseSync
export const TV_USER = (process.env.TV_USER || 'tv').trim().toLowerCase()   // the TV's own Jellyfin user: nobody's marks, and nobody to add

// One queue per list and style (a category's id, lib/categories.ts): each has its own current series, vote and turns.
const QUEUES = `
CREATE TABLE IF NOT EXISTS queue (  -- 0 current, 1 next, 2 third
  list TEXT NOT NULL, style TEXT NOT NULL, slot INTEGER NOT NULL CHECK (slot IN (0, 1, 2)), title INTEGER NOT NULL,
  at INTEGER NOT NULL, PRIMARY KEY (list, style, slot)
);
CREATE TABLE IF NOT EXISTS rounds (  -- open while a queue has a free place: first everybody proposes, then the final (when it began)
  list TEXT NOT NULL, style TEXT NOT NULL, at INTEGER NOT NULL, final INTEGER, PRIMARY KEY (list, style)
);
CREATE TABLE IF NOT EXISTS proposals (  -- what each person puts forward, their best first; what doesn't win stays for the next round
  list TEXT NOT NULL, style TEXT NOT NULL, person TEXT NOT NULL, title INTEGER NOT NULL, place INTEGER NOT NULL,
  star INTEGER NOT NULL DEFAULT 0,   -- 1: picked by hand as their first, for this round; else that is their highest ranked
  PRIMARY KEY (list, style, person, title)
);
CREATE TABLE IF NOT EXISTS entered (  -- who has handed theirs in
  list TEXT NOT NULL, style TEXT NOT NULL, person TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (list, style, person)
);
CREATE TABLE IF NOT EXISTS finalists (
  list TEXT NOT NULL, style TEXT NOT NULL, title INTEGER NOT NULL, place INTEGER NOT NULL, PRIMARY KEY (list, style, title)
);
CREATE TABLE IF NOT EXISTS ballots (  -- the final: each person's order; no place is a strong no
  list TEXT NOT NULL, style TEXT NOT NULL, person TEXT NOT NULL, title INTEGER NOT NULL, place INTEGER, at INTEGER NOT NULL,
  PRIMARY KEY (list, style, person, title)
);
CREATE TABLE IF NOT EXISTS wins (
  list TEXT NOT NULL, style TEXT NOT NULL, person TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (list, style, person)
);
`
const SCHEMA = `
CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,            -- made from the Jellyfin user name they had when they were enabled; it stays this when that changes
  jellyfin TEXT,                  -- Jellyfin's own id for that user: what everything there and in Seerr goes by (worker/accounts.ts)
  name TEXT NOT NULL,
  email TEXT UNIQUE,
  admin INTEGER NOT NULL DEFAULT 0,   -- 1: the host, whose house it is. There is one as soon as there is anybody (lib/people.ts)
  sort INTEGER NOT NULL DEFAULT 0,
  direct INTEGER NOT NULL DEFAULT 0,  -- 1: may play anything on the TV from Browse (admin page)
  sound TEXT, words TEXT,             -- the languages they like (lib/languages.ts); empty: not chosen
  given TEXT,                         -- which of those their Jellyfin account has been given
  main INTEGER NOT NULL DEFAULT 0,    -- 1: nothing goes from the disks before they are done with it (admin page)
  shut INTEGER NOT NULL DEFAULT 0,    -- 1: not enabled any more, so can't sign in (admin page)
  open INTEGER NOT NULL DEFAULT 1     -- 1: everybody here sees their favourites; 0: only the groups that share them (lib/sharing.ts)
);
CREATE TABLE IF NOT EXISTS sessions (  -- who is signed in with Jellyfin, on which browser (lib/signin.ts)
  id TEXT PRIMARY KEY,            -- not what the browser has, but what that comes to
  person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE, seen INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS lists (  -- the groups, and the lists of people who also watch alone
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  icon TEXT,                       -- in its circle on the Vote page; empty: the first letter of its name
  owner TEXT,                      -- decides for the group and changes who is in it and what it votes on
  open INTEGER NOT NULL DEFAULT 1, -- 1: its people see each other's favourites, whatever they chose for everybody else
  wait TEXT NOT NULL DEFAULT 'anime', -- which series wait for their last episode before they come up here: all, anime, none
  tv INTEGER NOT NULL DEFAULT 1    -- 1: they watch together on the host's TV; 0: each on a screen of their own
);
CREATE TABLE IF NOT EXISTS members (
  list TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  PRIMARY KEY (list, person)
);
CREATE TABLE IF NOT EXISTS categories (  -- what films and series are sorted into (lib/categories.ts)
  id TEXT PRIMARY KEY,            -- everything else holds this one: it never changes and is never used again
  name TEXT NOT NULL,             -- only what people see
  rules TEXT NOT NULL DEFAULT '{}', sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS titles (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('film', 'series')),
  tmdb INTEGER, tvdb INTEGER, anidb INTEGER,
  jellyfin TEXT,                  -- comma-separated item ids; never used to recognise a title
  name TEXT NOT NULL, year INTEGER, overview TEXT, genres TEXT NOT NULL DEFAULT '[]',
  rating REAL, minutes INTEGER, episodes INTEGER,
  on_disk INTEGER NOT NULL DEFAULT 0,
  added TEXT,
  style TEXT,                     -- the category it is in; empty until the worker has asked Seerr
  traits TEXT,                    -- what Seerr says that the rules of the categories go by: {language, countries, genres, keywords}
  placed INTEGER NOT NULL DEFAULT 0,  -- 1: somebody chose its category ("Wrong category?"), so no rule moves it
  airing INTEGER,                 -- series: 1 while episodes still come out; empty until the worker has asked Seerr
  air_next TEXT, air_at INTEGER,  -- the date of the next episode, if one is known; when Seerr was last asked
  air_season INTEGER, air_episode INTEGER, newest INTEGER,  -- which one that next episode is, and the season of the last one out, counted by the seasons themselves (worker/apps.ts, placed)
  season INTEGER, aired TEXT,     -- series: the newest season with an episode out, and the date of the last one, as TMDB counts
  ours INTEGER,                   -- on disk: 1 when all of it is in Sonarr's and Radarr's folders, MEDIA_DIRS (docs/how-it-works.md "Done with it")
  seasons TEXT,                   -- series: [season, episodes out] for each, once somebody asked for "Seen part of it"
  bytes INTEGER,                  -- how big it is on disk; only for what is on the Going list
  found INTEGER                   -- when a search or a season's list brought it here; it isn't part of Rankarr until somebody wants it (LIVE)
);
CREATE UNIQUE INDEX IF NOT EXISTS titles_tmdb ON titles(kind, tmdb) WHERE tmdb IS NOT NULL;
CREATE TABLE IF NOT EXISTS takes (  -- what a list watches, so what it votes on; no rows for a kind: everything; one without a style: nothing
  list TEXT NOT NULL, kind TEXT NOT NULL, style TEXT NOT NULL, PRIMARY KEY (list, kind, style)
);
CREATE TABLE IF NOT EXISTS stars (
  person TEXT NOT NULL, title INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS seen (   -- watched counts episodes for a series, 1 of 1 for a film
  person TEXT NOT NULL, title INTEGER NOT NULL, watched INTEGER NOT NULL, total INTEGER NOT NULL,
  at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE INDEX IF NOT EXISTS stars_title ON stars(title); CREATE INDEX IF NOT EXISTS seen_title ON seen(title);
CREATE TABLE IF NOT EXISTS facts (
  id INTEGER PRIMARY KEY, person TEXT NOT NULL, winner INTEGER NOT NULL, loser INTEGER NOT NULL, at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS facts_person ON facts(person);
CREATE TABLE IF NOT EXISTS deck (   -- what a swipe decided: keep, leave, done, rewatch, hate (a hate watch)
  person TEXT NOT NULL, title INTEGER NOT NULL, choice TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE INDEX IF NOT EXISTS deck_title ON deck(title);
CREATE TABLE IF NOT EXISTS hate_votes (  -- yes or no to a group's hate watch; whoever marked it says yes by that
  list TEXT NOT NULL, title INTEGER NOT NULL, person TEXT NOT NULL, yes INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (list, title, person)
);
CREATE TABLE IF NOT EXISTS hate_no (  -- "Not this one": no longer suggested to this person as a hate watch
  person TEXT NOT NULL, title INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS passes (  -- skipped in a deck: it comes back after all the others there, the first one skipped first
  person TEXT NOT NULL, title INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS ratings (
  person TEXT NOT NULL, title INTEGER NOT NULL, score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 10),
  at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS votes (  -- yes or no to a film on a list's top 5
  list TEXT NOT NULL, title INTEGER NOT NULL, person TEXT NOT NULL, yes INTEGER NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (list, title, person)
);
CREATE TABLE IF NOT EXISTS noes (   -- how often someone turned down their own favourite; the third time it drops
  person TEXT NOT NULL, title INTEGER NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS reviews (  -- favourites that dropped that way: does this person still want to watch it?
  person TEXT NOT NULL, title INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS laters (   -- "can't decide right now": this pair isn't asked about until then (a < b)
  person TEXT NOT NULL, a INTEGER NOT NULL, b INTEGER NOT NULL, until INTEGER NOT NULL, PRIMARY KEY (person, a, b)
);
CREATE TABLE IF NOT EXISTS hots (   -- "Must watch": a favourite whose score begins higher
  person TEXT NOT NULL, title INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS agains (   -- to be ranked again since then. keep: from the score it had, with more doubt; otherwise from nothing. low: turned down three times, from that score
  person TEXT NOT NULL, title INTEGER NOT NULL, at INTEGER NOT NULL, keep INTEGER NOT NULL, low REAL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS finishes (   -- where a favourite stood when this person had seen it, to set beside their rating later
  person TEXT NOT NULL, title INTEGER NOT NULL, at INTEGER NOT NULL, score REAL NOT NULL, doubt REAL NOT NULL, place INTEGER NOT NULL, places INTEGER NOT NULL,
  hot INTEGER NOT NULL, pinned INTEGER NOT NULL,
  guess INTEGER NOT NULL,              -- 1: seen before this was kept, so worked out afterwards
  ended INTEGER NOT NULL DEFAULT 0,    -- 1: they went on with a new season since, which gets a row of its own
  PRIMARY KEY (person, title, at)
);
CREATE TABLE IF NOT EXISTS rated (   -- every rating ever given; the one that counts is in ratings
  id INTEGER PRIMARY KEY, person TEXT NOT NULL, title INTEGER NOT NULL, score INTEGER NOT NULL, at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wants (   -- Pinned: number 1, one in each category, until they have seen it or take it off
  person TEXT NOT NULL, title INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS finished (   -- a favourite that has finished airing: its place is asked again, first of all, until its first pick
  person TEXT NOT NULL, title INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS sequels (   -- a new season of something this person had seen all of (had: that many episodes): not seen until they have seen that too
  person TEXT NOT NULL, title INTEGER NOT NULL, had INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS upto (   -- "Seen part of it": the last episode this person has seen, here or elsewhere. had: how many that is; before: how "seen" and "sequels" were without it
  person TEXT NOT NULL, title INTEGER NOT NULL, season INTEGER NOT NULL, episode INTEGER NOT NULL, had INTEGER NOT NULL, before TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS upto_marks (   -- what of it has been marked in Jellyfin, each once. made: Rankarr did that, so it can take it back, with the place there was
  person TEXT NOT NULL, title INTEGER NOT NULL, item TEXT NOT NULL, made INTEGER NOT NULL, ticks INTEGER NOT NULL, PRIMARY KEY (person, item)
);
CREATE TABLE IF NOT EXISTS returns (   -- of those, the ones this person hasn't said "Carry on" to yet: until then it counts as seen, as it was. done: they said no
  person TEXT NOT NULL, title INTEGER NOT NULL, at INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS stops (   -- an anime stopped with a date for more: watch what is out now, or wait. Good for the break after that episode (aired) only
  person TEXT NOT NULL, title INTEGER NOT NULL, answer TEXT NOT NULL CHECK (answer IN ('now', 'wait')), aired TEXT, at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS not_here (   -- "Not for this group": this person doesn't put it forward there; their own ranking stays as it is
  person TEXT NOT NULL, list TEXT NOT NULL, title INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, list, title)
);
CREATE TABLE IF NOT EXISTS goals (   -- "5 more picks": how many (want) somebody asked for on top of the week's, a day before "until"
  person TEXT NOT NULL, kind TEXT NOT NULL, part TEXT NOT NULL, want INTEGER NOT NULL, until INTEGER NOT NULL, PRIMARY KEY (person, kind, part)
);
CREATE TABLE IF NOT EXISTS not_now (   -- "Not now" said on Vote: this person doesn't put it forward in that group for a while. Kept when it is over, to count on
  person TEXT NOT NULL, list TEXT NOT NULL, title INTEGER NOT NULL, until INTEGER NOT NULL, times INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (person, list, title)
);
CREATE TABLE IF NOT EXISTS rests (   -- "Not now" said anywhere else, for all their groups: each time (times) it stays away longer; kept when it is over, to count on
  person TEXT NOT NULL, title INTEGER NOT NULL, until INTEGER NOT NULL, times INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS phones (  -- where each person's notifications go: one row per browser that turned them on
  endpoint TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
  hello INTEGER NOT NULL DEFAULT 1,  -- 1: send "Notifications are on" first
  error TEXT, failed INTEGER,        -- the last message didn't arrive, and when
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS told (    -- what each person has been told, so nothing is said twice
  person TEXT NOT NULL, what TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, what)
);
CREATE TABLE IF NOT EXISTS skips (
  list TEXT NOT NULL, title INTEGER NOT NULL, until INTEGER NOT NULL, PRIMARY KEY (list, title)
);
CREATE TABLE IF NOT EXISTS tonight (list TEXT PRIMARY KEY, title INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS history (  -- whose pick it was, who starred it, who voted what
  id INTEGER PRIMARY KEY, list TEXT NOT NULL, title INTEGER NOT NULL, what TEXT NOT NULL, detail TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS undo (
  id INTEGER PRIMARY KEY, person TEXT NOT NULL, label TEXT NOT NULL, ops TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS redo (  -- what was undone, until this person does something new
  id INTEGER PRIMARY KEY, person TEXT NOT NULL, label TEXT NOT NULL, ops TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (  -- what the web app asks of the worker
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, person TEXT NOT NULL, title INTEGER NOT NULL, ref INTEGER,
  state TEXT NOT NULL DEFAULT 'waiting',   -- waiting, done, dry (writing is off), failed
  tries INTEGER NOT NULL DEFAULT 0, result TEXT, at INTEGER NOT NULL, finished INTEGER
);
CREATE INDEX IF NOT EXISTS tasks_state ON tasks(state);
CREATE TABLE IF NOT EXISTS coming (  -- asked for in Seerr by Rankarr: ahead of time, or with "Get it now"
  title INTEGER NOT NULL, season INTEGER NOT NULL,   -- season 0: a film
  why TEXT NOT NULL, who TEXT NOT NULL,              -- favourite, voted, tonight, started, button; the person, or the list
  loading INTEGER NOT NULL DEFAULT 0,                -- 1: it is downloading
  at INTEGER NOT NULL, got INTEGER,                  -- got: it has been here. Never asked for twice by itself, unless it had been
  part INTEGER NOT NULL DEFAULT 0,                   -- 1: some of the season's episodes are here, so there is something to watch
  PRIMARY KEY (title, season)
);
CREATE TABLE IF NOT EXISTS lets (  -- "Done with it" (docs/how-it-works.md): go: "Not for me, it can go", from somebody who hasn't seen it; keep: "Keep it here", from anybody
  person TEXT NOT NULL, title INTEGER NOT NULL, answer TEXT NOT NULL CHECK (answer IN ('go', 'keep')), at INTEGER NOT NULL, PRIMARY KEY (person, title)
);
CREATE TABLE IF NOT EXISTS removals (title INTEGER PRIMARY KEY, person TEXT NOT NULL, at INTEGER NOT NULL);   -- picked on the Clean up page, by whom and when; off it when something keeps the title after all
CREATE TABLE IF NOT EXISTS plays (  -- every video that began on the TV (docs/how-it-works.md "Play on TV")
  id INTEGER PRIMARY KEY, item TEXT NOT NULL,   -- Jellyfin's id of the film or episode
  title INTEGER NOT NULL, name TEXT NOT NULL,   -- 0: Rankarr doesn't know it; 'S1 E4', empty for a film
  list TEXT, person TEXT,                       -- who it is for and who pressed Play; empty: nobody did, or they said it was not a group's
  people TEXT NOT NULL DEFAULT '[]', away TEXT NOT NULL DEFAULT '[]',   -- who gets it marked as watched, and which of them are not there
  was TEXT NOT NULL,                            -- the TV's own mark before: {played, ticks}
  state TEXT NOT NULL,                          -- starting, on, done (watched to the end), part, failed (never began)
  start INTEGER NOT NULL DEFAULT 0, ticks INTEGER NOT NULL DEFAULT 0, paused INTEGER NOT NULL DEFAULT 0,
  paused_by TEXT,                               -- who pressed Pause in Rankarr; empty: the TV's own remote or keyboard
  intro INTEGER NOT NULL DEFAULT 0,             -- 1: the intro is still to come, or on
  clock TEXT NOT NULL DEFAULT '',               -- then where it is and where the video was when, for the countdown: {from, to, pos, at, still}, in ms
  asked INTEGER NOT NULL DEFAULT 0,             -- 1: not started from Rankarr, somebody has to say who watched it
  back INTEGER NOT NULL DEFAULT 0,              -- 1: put the TV's own mark back as it was; 2: done
  at INTEGER NOT NULL, ended INTEGER
);
CREATE INDEX IF NOT EXISTS plays_item ON plays(item); CREATE INDEX IF NOT EXISTS plays_state ON plays(state);
CREATE TABLE IF NOT EXISTS tv_runs (  -- whose place in a series the TV's own marks are: one list at a time
  title INTEGER PRIMARY KEY, list TEXT NOT NULL, run TEXT NOT NULL,   -- run: the decision it began with
  saved TEXT,                          -- no longer watched there: the marks that were taken off, for when that is undone
  next TEXT, at INTEGER NOT NULL,
  start TEXT NOT NULL DEFAULT ''       -- how far everybody there had seen it, when the marks were last made to match (worker/tv.ts)
);
CREATE TABLE IF NOT EXISTS tv_tracks (  -- sound and subtitles somebody chose on the TV, for the whole series or film: one choice for each list
  list TEXT NOT NULL, title INTEGER NOT NULL,
  sound TEXT,                          -- the language, as the file has it; NULL: nothing chosen
  words TEXT,                          -- {language, title, forced} of the subtitles; empty: none; NULL: nothing chosen
  at INTEGER NOT NULL, PRIMARY KEY (list, title)
);
CREATE TABLE IF NOT EXISTS direct (  -- series started from Browse, beside every queue: whose they are and where they began (who pressed it)
  title INTEGER PRIMARY KEY, list TEXT NOT NULL, person TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS abouts (  -- what a title's window says about it (About), fetched when somebody opens it (worker/about.ts); until: then it is asked for again
  title INTEGER PRIMARY KEY, at INTEGER NOT NULL, until INTEGER NOT NULL, data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS season_titles (  -- one anime season as AniList lists it, only what Seerr knows too
  year INTEGER NOT NULL, season TEXT NOT NULL, title INTEGER NOT NULL,
  place INTEGER NOT NULL, label TEXT NOT NULL, sequel INTEGER NOT NULL,   -- by popularity; AniList's name for it ("... Season 3"); not its first season
  starts TEXT, episodes INTEGER, before TEXT NOT NULL DEFAULT '[]',          -- the titles it follows, where those are another title in Seerr
  late INTEGER,                                                              -- joined the list after it was first read: on top of the deck of who had begun by then
  state TEXT, ends TEXT,                                                     -- AniList's word: FINISHED, RELEASING, NOT_YET_RELEASED..., and its last day
  PRIMARY KEY (year, season, title)
);
CREATE TABLE IF NOT EXISTS season_swipes (  -- who has begun on which season, and when
  person TEXT NOT NULL, year INTEGER NOT NULL, season TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person, year, season)
);
CREATE TABLE IF NOT EXISTS season_reads (year INTEGER NOT NULL, season TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (year, season));
CREATE TABLE IF NOT EXISTS asks (  -- a question from the web app that somebody is waiting for: a search, or a season not read yet
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, q TEXT NOT NULL, answer TEXT, at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`

// text: null where TMDB's own is the better one; trailer: YouTube's id; cover: there is a picture to put behind it; shots: the episodes there is a picture of.
export interface About { text: string | null, tags: string[], studio: string | null, from: string | null, trailer: string | null, cover: boolean, shots: number[], anilist: number | null, mal: number | null }

// What Rankarr is about: everything on disk, and what somebody wants or has watched. The rest was only found (a search, a season's list).
export const LIVE = `(t.found IS NULL OR t.on_disk = 1 OR EXISTS (SELECT 1 FROM stars l WHERE l.title = t.id) OR EXISTS (SELECT 1 FROM seen l WHERE l.title = t.id)
  OR EXISTS (SELECT 1 FROM deck l WHERE l.title = t.id AND l.choice = 'hate') OR EXISTS (SELECT 1 FROM proposals l WHERE l.title = t.id) OR EXISTS (SELECT 1 FROM queue l WHERE l.title = t.id))`
// All of it, and no new season since that they are carrying on with. (s: the row in `seen`)
export const SEEN = `(EXISTS (SELECT 1 FROM returns b WHERE b.person = s.person AND b.title = s.title)
  OR (s.watched >= s.total AND s.total > 0 AND NOT EXISTS (SELECT 1 FROM sequels q WHERE q.person = s.person AND q.title = s.title)))`
// The main users: a title can go once each of them is done with it (docs/how-it-works.md "Done with it"). The host to begin with, then the admin page.
export const mains = (db: DB) => all(db, 'SELECT id FROM people WHERE main = 1 ORDER BY sort').map(p => p.id as string)
// What the worker may change (WRITE), as it said when it started: what is off isn't offered.
export const can = (db: DB, kind: string) => (JSON.parse(one(db, "SELECT value FROM meta WHERE key = 'write'")?.value ?? '[]') as string[]).includes(kind)
export const SEASONS = ['winter', 'spring', 'summer', 'autumn'] as const
export type Season = typeof SEASONS[number]
// The categories, films and series alike, by id and in the order people see them: Anime first, if it is on, and last what fits nowhere else.
export type Style = string
export const ANIME = 'anime'; export const OTHER = 'other'   // the two that aren't made on the admin page
export const stylesOf = (db: DB): Style[] => all(db, 'SELECT id FROM categories ORDER BY id = ?, id <> ?, sort', OTHER, ANIME).map(c => c.id as Style)
export const hasAnime = (db: DB) => !!one(db, 'SELECT 1 FROM categories WHERE id = ?', ANIME)
export const USER = /^[a-z0-9][a-z0-9._-]{0,29}$/   // a person's id

// A new one has nobody in it: who may use it is said on the admin page.
export function open(dir: string): DB {
  mkdirSync(join(dir, 'posters'), { recursive: true }); mkdirSync(join(dir, 'bell'), { recursive: true })
  const db = new DatabaseSync(join(dir, 'rankarr.db'))
  // temp_store: the containers' disks are read-only, and a change to many rows needs scratch space.
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA temp_store = MEMORY; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;')
  db.exec(SCHEMA + QUEUES)
  tx(db, () => {
    // Until 2026-12-29 the order was proven from the picks, with a shortlist and a backlog (tables shortlist and moved, left alone). A pin was called Pinned and ended with the first pick then.
    if (!db.prepare("SELECT 1 FROM meta WHERE key = 'scores'").get()) db.exec(`DELETE FROM wants WHERE EXISTS (SELECT 1 FROM facts f WHERE f.person = wants.person AND wants.title IN (f.winner, f.loser));
      INSERT INTO rated (person, title, score, at) SELECT person, title, score, at FROM ratings ORDER BY at; DELETE FROM goals; INSERT INTO meta VALUES ('scores', '1')`)
    if (!db.prepare("SELECT 1 FROM pragma_table_info('people') WHERE name = 'jellyfin'").get()) db.exec('ALTER TABLE people ADD COLUMN jellyfin TEXT')
    if (!db.prepare("SELECT 1 FROM pragma_table_info('people') WHERE name = 'sound'").get()) db.exec('ALTER TABLE people ADD COLUMN sound TEXT; ALTER TABLE people ADD COLUMN words TEXT; ALTER TABLE people ADD COLUMN given TEXT')
    if (!db.prepare("SELECT 1 FROM pragma_table_info('people') WHERE name = 'main'").get()) db.exec('ALTER TABLE people ADD COLUMN main INTEGER NOT NULL DEFAULT 0; UPDATE people SET main = admin')
    if (!db.prepare("SELECT 1 FROM pragma_table_info('people') WHERE name = 'shut'").get()) db.exec('ALTER TABLE people ADD COLUMN shut INTEGER NOT NULL DEFAULT 0')
    if (!db.prepare("SELECT 1 FROM pragma_table_info('people') WHERE name = 'open'").get()) db.exec('ALTER TABLE people ADD COLUMN open INTEGER NOT NULL DEFAULT 1')
    if (!db.prepare("SELECT 1 FROM pragma_table_info('lists') WHERE name = 'wait'").get()) db.exec("ALTER TABLE lists ADD COLUMN open INTEGER NOT NULL DEFAULT 1; ALTER TABLE lists ADD COLUMN wait TEXT NOT NULL DEFAULT 'anime'")
    if (!db.prepare("SELECT 1 FROM pragma_table_info('titles') WHERE name = 'air_season'").get()) db.exec('ALTER TABLE titles ADD COLUMN air_season INTEGER; ALTER TABLE titles ADD COLUMN air_episode INTEGER; ALTER TABLE titles ADD COLUMN newest INTEGER')
    if (!db.prepare("SELECT 1 FROM pragma_table_info('lists') WHERE name = 'tv'").get()) db.exec('ALTER TABLE lists ADD COLUMN tv INTEGER NOT NULL DEFAULT 1')
    if (!db.prepare("SELECT 1 FROM pragma_table_info('coming') WHERE name = 'part'").get()) db.exec('ALTER TABLE coming ADD COLUMN part INTEGER NOT NULL DEFAULT 0')
    if (!db.prepare("SELECT 1 FROM pragma_table_info('proposals') WHERE name = 'star'").get()) db.exec('ALTER TABLE proposals ADD COLUMN star INTEGER NOT NULL DEFAULT 0')
    // The host has every group that has no owner; a list of one person is theirs, and holds one series at a time.
    db.exec(`UPDATE lists SET owner = CASE (SELECT COUNT(*) FROM members m WHERE m.list = lists.id) WHEN 1 THEN (SELECT person FROM members m WHERE m.list = lists.id)
      ELSE (SELECT id FROM people WHERE admin = 1) END WHERE owner IS NULL;
      DELETE FROM queue WHERE slot > 0 AND list IN (SELECT list FROM members GROUP BY list HAVING COUNT(*) = 1)`)
    if (!db.prepare("SELECT 1 FROM pragma_table_info('titles') WHERE name = 'traits'").get()) db.exec('ALTER TABLE titles ADD COLUMN traits TEXT; ALTER TABLE titles ADD COLUMN placed INTEGER NOT NULL DEFAULT 0')
    if (!db.prepare('SELECT 1 FROM categories').get()) {
      if (!db.prepare('SELECT 1 FROM titles WHERE style IS NOT NULL').get()) db.prepare("INSERT INTO categories (id, name) VALUES (?, 'Other')").run(OTHER)
      // Until 2026-12-28 there were three fixed ones. The third was called `western`, and `live` for films.
      else db.exec(`INSERT INTO categories (id, name, rules, sort) VALUES ('${ANIME}', 'Anime', '{}', 0), ('asian', 'Asian', '{"languages":["ja","zh","cn","ko"]}', 1), ('${OTHER}', 'Western', '{}', 0);
        ${['titles', 'takes', 'queue', 'rounds', 'proposals', 'entered', 'finalists', 'ballots', 'wins'].map(t => `UPDATE ${t} SET style = '${OTHER}' WHERE style = 'western';`).join(' ')}
        UPDATE goals SET part = '${OTHER}' WHERE part IN ('western', 'live');
        UPDATE history SET detail = REPLACE(detail, '"style":"western"', '"style":"${OTHER}"');
        UPDATE undo SET ops = REPLACE(ops, '"style":"western"', '"style":"${OTHER}"'); UPDATE redo SET ops = REPLACE(ops, '"style":"western"', '"style":"${OTHER}"');
        UPDATE OR REPLACE told SET what = REPLACE(what, ' western ', ' ${OTHER} ') WHERE what LIKE '% western %';`)
    }
  })
  return db
}

export function tx<T>(db: DB, fn: () => T): T {
  if (db.isTransaction) return fn()
  db.exec('BEGIN IMMEDIATE')
  try { const r = fn(); db.exec('COMMIT'); return r }
  catch (e) { if (db.isTransaction) db.exec('ROLLBACK'); throw e }   // after some errors SQLite has already rolled back
}

export function all<T = Record<string, any>>(db: DB, sql: string, ...args: any[]): T[] {
  return db.prepare(sql).all(...args) as T[]
}
export function one<T = Record<string, any>>(db: DB, sql: string, ...args: any[]): T | undefined {
  return db.prepare(sql).get(...args) as T | undefined
}
export function run(db: DB, sql: string, ...args: any[]) { return db.prepare(sql).run(...args) }

// Google sends either form for the same mailbox.
export function plainEmail(e: string) { return e.trim().toLowerCase().replace(/@googlemail\.com$/, '@gmail.com') }
