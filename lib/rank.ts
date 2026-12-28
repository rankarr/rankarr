// One person's order, worked out from their picks alone (docs/how-it-works.md "Ranking"). Nothing here is stored.
// A fact is [winner, loser]. Titles no longer in the pool keep their facts, so A > gone > C still says A > C.
export type Fact = [number, number]

export interface Ranking {
  order: number[]      // the settled places first, then the best guess for the rest
  settled: number      // how many places from the top are certain, also past `want` if the picks happen to prove it
  unplaced: number[]   // never picked for or against yet
  ask: number[] | null // the next titles to choose from, or null when the top `want` is settled
  placing: number | null // the new favourite that question finds a place for, once there is a full top to place it in
}

// Two titles somebody can't choose between right now.
export const pairKey = (a: number, b: number) => a < b ? `${a} ${b}` : `${b} ${a}`

export function belowOf(facts: Fact[]): (id: number) => Set<number> {
  const direct = new Map<number, number[]>()
  for (const [w, l] of facts) direct.set(w, [...(direct.get(w) ?? []), l])
  const memo = new Map<number, Set<number>>()
  return (id) => {
    const known = memo.get(id)
    if (known) return known
    const seen = new Set<number>()
    const todo = [id]
    while (todo.length) for (const l of direct.get(todo.pop()!) ?? []) if (!seen.has(l)) { seen.add(l); todo.push(l) }
    seen.delete(id)
    memo.set(id, seen)
    return seen
  }
}

// `later`: pairs set aside for now ("Can't decide"). Another useful question is asked instead; `ask` is null when none is left.
// `first`: the title somebody wants a place for now; it is in every question until it has one.
export function rank(pool: number[], facts: Fact[], want = 5, later: ReadonlySet<string> = new Set(), first?: number): Ranking {
  const below = belowOf(facts)
  const r = plain(pool, facts, want, below, later, first)
  const wanted = first !== undefined && !!r.ask?.includes(first)
  // A new favourite against a settled top: ask about the middle place first and halve what is left, two or three
  // picks instead of one for every place. Set aside what is least known (two at most) and see if the rest is settled.
  let rest = pool
  let without = later.size ? plain(pool, facts, want, below) : r
  for (let n = 0; n < 2 && without.ask; n++) {
    const known = (id: number) => below(id).size + rest.filter(o => below(o).has(id)).length
    const id = [...without.ask].sort((a, b) => known(a) - known(b) || rest.indexOf(b) - rest.indexOf(a))[0]!
    rest = rest.filter(o => o !== id)
    without = plain(rest, facts, want, below)
    if (without.ask || without.settled < want) continue
    if (wanted && id !== first) return r
    const top = without.order.slice(0, want)
    const from = top.findLastIndex(t => below(t).has(id)) + 1   // everything before this is known to beat it
    const beats = top.findIndex(t => below(id).has(t))
    const to = beats < 0 ? want : beats                          // and it is known to beat everything from here
    const middle = (from + to) >> 1
    const place = top.map((_, i) => i).slice(from, to).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle)).find(i => !later.has(pairKey(top[i]!, id)))
    if (place !== undefined) return { ...r, ask: [top[place]!, id], placing: id }
  }
  return r
}
function plain(pool: number[], facts: Fact[], want: number, below: (id: number) => Set<number>, later: ReadonlySet<string> = new Set(), first?: number): Ranking {
  const inPool = new Set(pool)
  const unplaced = pool.length > 1
    ? pool.filter(id => !facts.some(([w, l]) => w === id || l === id))
    : []
  const top: number[] = []
  const left = new Set(pool)
  let ask: number[] | null = null
  while (left.size) {
    const beaten = new Set<number>()
    for (const id of left) for (const b of below(id)) beaten.add(b)
    const unbeaten = [...left].filter(id => !beaten.has(id))
    if (unbeaten.length === 1) { top.push(unbeaten[0]!); left.delete(unbeaten[0]!); continue }
    if (!unbeaten.length) break   // contradicting facts: can't happen through picks, never loop on it
    if (top.length >= want) break
    const over = (id: number) => [...left].filter(o => below(o).has(id)).length
    const aside = (id: number) => pool.filter(o => later.has(pairKey(o, id))).length
    const sorted = (ids: number[]) => ids.map(id => ({ id, n: later.size ? aside(id) : 0, o: over(id) }))
      .sort((a, b) => a.o - b.o || a.n - b.n || Number(b.id === first) - Number(a.id === first) || below(a.id).size - below(b.id).size || pool.indexOf(a.id) - pool.indexOf(b.id)).map(x => x.id)
    ask = open(sorted(unbeaten), below, later)
    // All of those set aside: anything else that can still reach the top helps too.
    if (!ask) ask = open(sorted([...left].filter(id => over(id) < want - top.length)), below, later)
    break
  }
  // The rest by how many titles are known to be above them; a beaten title always has more above it.
  const above = new Map<number, number>(pool.map(id => [id, 0]))
  for (const id of pool) for (const b of below(id)) if (inPool.has(b)) above.set(b, above.get(b)! + 1)
  const rest = [...left].sort((a, b) =>
    above.get(a)! - above.get(b)! || below(b).size - below(a).size || pool.indexOf(a) - pool.indexOf(b))
  return { order: [...top, ...rest], settled: top.length, unplaced, ask, placing: null }
}

// The first two or three of these, in this order, that nothing is known about between them and that aren't set aside.
function open(ids: number[], below: (id: number) => Set<number>, later: ReadonlySet<string>): number[] | null {
  for (let i = 0; i < ids.length - 1; i++) {
    const set = [ids[i]!]
    for (const id of ids.slice(i + 1)) if (set.length < 3 && set.every(o => !below(o).has(id) && !below(id).has(o) && !later.has(pairKey(o, id)))) set.push(id)
    if (set.length > 1) return set
  }
  return null
}

// 1 for the top down towards 0 for the last; a new favourite counts as the middle until it is placed.
export function scores(r: Ranking): Map<number, number> {
  const fresh = new Set(r.unplaced)
  const placed = r.order.filter(id => !fresh.has(id))
  const out = new Map<number, number>(r.unplaced.map(id => [id, 0.5]))
  placed.forEach((id, i) => out.set(id, 1 - i / placed.length))
  return out
}

// "Rank it again": what the facts about `id` proved about other titles, once its own are dropped.
export function bridge(facts: Fact[], id: number): Fact[] {
  const winners = facts.filter(f => f[1] === id).map(f => f[0])
  const losers = facts.filter(f => f[0] === id).map(f => f[1])
  return winners.flatMap(w => losers.map((l): Fact => [w, l]))
}
