// One person's order, worked out from their picks (docs/how-it-works.md "Ranking"). No score is stored: everybody's are worked out anew every time.
// Each title has a score and a doubt about it, as players have in online games. A pick moves the scores of what was shown, more when it is a
// surprise and when there was more doubt. Doubt grows again as time goes by, so that old picks count for less.
export type Fact = [winner: number, loser: number, at?: number]
export interface Stand { mean: number, doubt: number }   // doubt: the variance

export interface Ranking {
  order: number[]       // best first
  settled: number       // how many places from the top are sure enough
  unplaced: number[]    // nothing known: never picked for or against, no "Must watch", not pinned
  ask: number[] | null  // the next titles to choose from; null: sure enough, or everything useful is put off
  sure: boolean         // sure enough about the top `want`
  placing: number | null // the new favourite that question is about, once the others have been ranked
}
export interface Known {
  now?: number
  hot?: ReadonlySet<number>                             // "Must watch": they begin higher
  pin?: number                                          // Pinned: number 1 whatever its score, and never asked about
  again?: ReadonlyMap<number, { at: number, keep: boolean, low?: number }>   // ranked again since then: from nothing, or from the score it had but with doubt. low: turned down, from that score
  later?: ReadonlySet<string>                           // pairs put off ("Can't decide")
  first?: number                                        // the title somebody wants a place for now: in every question until its first pick
}

const DAY = 86_400_000
const START: Stand = { mean: 0, doubt: 1 }, HOT: Stand = { mean: 1.3, doubt: .45 }
const MOOD = .18            // how much one answer can be off
const FADE = .002           // doubt that comes back in a day: about as much in a year and a half as there was to begin with
const LOOSE = .5            // the doubt about something to be ranked again that keeps its score
const RECENT = 60 * DAY     // two titles aren't put side by side again within this
export const ENOUGH = .5    // sure enough: how much better, all together, the titles on the wrong side of a line may turn out to be. Two that are nearly equal hardly count

const pdf = (x: number) => Math.exp(-x * x / 2) / 2.5066282746310002
function cdf(x: number): number {   // Abramowitz and Stegun 26.2.17
  if (x < 0) return 1 - cdf(-x)
  const t = 1 / (1 + .2316419 * x)
  return 1 - pdf(x) * t * (.31938153 + t * (-.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
}
// Two titles somebody can't choose between right now.
export const pairKey = (a: number, b: number) => a < b ? `${a} ${b}` : `${b} ${a}`

export function scoreOf(facts: Fact[], k: Known = {}): (id: number) => Stand {
  const now = k.now ?? 0; const s = new Map<number, Stand & { at: number }>()
  const from = (id: number) => k.hot?.has(id) ? HOT : START
  const at = (id: number, t: number) => {
    let x = s.get(id); const again = k.again?.get(id)
    if (again && again.at <= t && (!x || x.at < again.at)) x = { ...again.low !== undefined ? { mean: again.low, doubt: HOT.doubt } : again.keep && x ? { mean: x.mean, doubt: Math.max(x.doubt, LOOSE) } : from(id), at: again.at }
    x ??= { ...from(id), at: t }
    return { mean: x.mean, doubt: Math.max(x.doubt, Math.min(START.doubt, x.doubt + Math.max(0, t - x.at) / DAY * FADE)), at: t }
  }
  for (const [w, l, t = now] of facts) {
    const a = at(w, t), b = at(l, t); const c2 = a.doubt + b.doubt + MOOD, c = Math.sqrt(c2)
    const d = (a.mean - b.mean) / c; const v = pdf(d) / Math.max(cdf(d), 1e-9), g = v * (v + d)
    s.set(w, { mean: a.mean + a.doubt / c * v, doubt: a.doubt * Math.max(.02, 1 - a.doubt / c2 * g), at: t })
    s.set(l, { mean: b.mean - b.doubt / c * v, doubt: b.doubt * Math.max(.02, 1 - b.doubt / c2 * g), at: t })
  }
  return id => at(id, now)
}

export function rank(pool: number[], facts: Fact[], want = 5, k: Known = {}): Ranking {
  const now = k.now ?? 0; const of = scoreOf(facts, k); const st = new Map(pool.map(id => [id, of(id)])); const nth = new Map(pool.map((id, i) => [id, i]))
  const picked = new Set(facts.flatMap(([w, l, t = now]) => [w, l].filter(id => t >= (k.again?.get(id)?.at ?? -Infinity))))
  for (const [id, a] of k.again ?? []) if (a.low !== undefined) picked.add(id)
  const pin = k.pin !== undefined && st.has(k.pin) ? k.pin : undefined
  const order = pool.filter(id => id !== pin).sort((a, b) => st.get(b)!.mean - st.get(a)!.mean || nth.get(a)! - nth.get(b)!)   // nothing between them: as they came
  // Two next to each other: what they picked between those two decides. Each one walks up past what lost to it, which leaves no such pair the wrong way round.
  // What to ask still goes by the scores.
  const fresh = (id: number) => (k.again?.get(id)?.at ?? -Infinity)
  const beat = new Map<string, number>(); for (const [w, l, t = now] of facts) if (t >= Math.max(fresh(w), fresh(l))) beat.set(pairKey(w, l), w)   // the last time counts
  const shown: number[] = []
  for (const id of order) { let i = shown.length; while (i && beat.get(pairKey(id, shown[i - 1]!)) === id) i--; shown.splice(i, 0, id) }
  const unplaced = pool.length > 1 ? pool.filter(id => !picked.has(id) && !k.hot?.has(id) && id !== pin) : []
  const top = Math.min(order.length, Math.max(0, want - Number(pin !== undefined)))
  // The lines that matter: under the number 1 and under the last place wanted. With fewer than that, between all of them.
  const lines = (order.length > top ? [1, top] : order.map((_, i) => i + 1)).filter((n, i, l) => n > 0 && n < order.length && l.indexOf(n) === i)
  const low = (id: number) => k.again?.get(id)?.low !== undefined   // turned down: nothing is asked about it until they say they still want to watch it
  const cut = (n: number) => (st.get(order[n - 1]!)!.mean + st.get(order[n]!)!.mean) / 2
  const off = (id: number, c: number) => { const x = st.get(id)!; return (x.mean - c) / Math.sqrt(x.doubt) }
  const wrong = (n: number) => { const c = cut(n); return order.reduce((sum, id, i) => { if (low(id)) return sum; const z = i < n ? off(id, c) : -off(id, c); return sum + Math.sqrt(st.get(id)!.doubt) * (pdf(z) - z * cdf(-z)) }, 0) }
  const recent = new Set(facts.filter(([, , t = now]) => now - t < RECENT).map(([w, l]) => pairKey(w, l)))
  const lastPair = (a: number, b: number) => recent.has(pairKey(a, b)) && facts.some(([w, l, t = now]) => pairKey(w, l) === pairKey(a, b) && t >= Math.max(fresh(a), fresh(b)))
  // The title somebody wants a place for now is what a question is about: then the others may have been side by side lately.
  const open = (a: number, b: number, first?: number) => !k.later?.has(pairKey(a, b)) && ((first !== undefined && a !== first && b !== first) || !lastPair(a, b))
  const about = (n: number, first?: number): number[] | null => {   // the titles there is most to learn about on either side of that line
    const c = cut(n); const gain = new Map(order.map(id => [id, Math.sqrt(st.get(id)!.doubt) * pdf(off(id, c))]))
    const l = order.filter(id => !low(id)).sort((a, b) => Number(b === first) - Number(a === first) || gain.get(b)! - gain.get(a)! || order.indexOf(a) - order.indexOf(b))
    for (let i = 0; i < (first === undefined ? l.length - 1 : 1); i++) {
      const set = [l[i]!]
      for (const id of l.slice(i + 1)) if (set.length < 3 && set.every(o => open(o, id, first))) set.push(id)
      if (set.length > 1) return set
    }
    return null
  }
  const doubts = lines.map(n => ({ n, w: wrong(n) })).filter(x => x.w > ENOUGH).sort((a, b) => b.n - a.n)   // who is in the top 5 comes before who is number 1
  const first = k.first !== undefined && k.first !== pin && st.has(k.first) && !picked.has(k.first) ? k.first : undefined
  let ask: number[] | null = null
  if (first !== undefined && order.length > 1) ask = about(Math.min(top || 1, order.length - 1), first)
  for (const { n } of doubts) ask ??= about(n)
  // Nothing left to ask that hasn't been answered lately: this is as sure as it gets.
  const sure = !doubts.length || (!ask && !k.later?.size)
  const c = top && top < order.length ? cut(top) : -Infinity
  // In a short list everything is in the top 5: there a place is sure enough when the next one is.
  const next = (i: number) => { const [a, b] = [st.get(shown[i]!)!, st.get(shown[i + 1]!)]; return !b || cdf((a.mean - b.mean) / Math.sqrt(a.doubt + b.doubt)) > .75 }
  let settled = 0
  while (settled < top && (sure || (picked.has(shown[settled]!) && (top < order.length ? cdf(off(shown[settled]!, c)) > .75 : next(settled))))) settled++
  const known = order.filter(id => picked.has(id)).length
  const placing = known >= want ? ask?.find(id => !picked.has(id)) ?? null : null
  return { order: pin === undefined ? shown : [pin, ...shown], settled: settled + Number(pin !== undefined), unplaced, ask, sure, placing }
}

// What a favourite adds to a group's order: 1 for the top down towards 0. Somebody with a long list counts no less than somebody with a short
// one: only their first twenty places add much. Nothing known about it yet: the middle of a short list, less in a long one.
export const FIRST = 20
export function scores(r: Ranking): Map<number, number> {
  const fresh = new Set(r.unplaced); const placed = r.order.filter(id => !fresh.has(id)); const long = r.order.length > FIRST
  const out = new Map<number, number>(r.unplaced.map(id => [id, long ? .25 : .5]))
  placed.forEach((id, i) => out.set(id, Math.max(.05, 1 - i / Math.min(FIRST, placed.length))))
  return out
}
