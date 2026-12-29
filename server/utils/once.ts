// A page that got no answer sends the same thing again, with the same key (app/utils/line.ts). Whether it never got here or only the answer was
// lost, it can't know. It is done once, and everybody who asks with that key gets that one answer, also while it is still being done.
// In memory, the last few of each person: a page has one on its way at a time. keep: whether the answer is all there was to it.
const KEEP = 30
const had = new Map<string, Map<string, Promise<unknown>>>()
export function once<T>(who: string, key: string, run: () => Promise<T>, keep = () => true): Promise<T> {
  let mine = had.get(who); if (!mine) had.set(who, mine = new Map())
  const before = mine.get(key) as Promise<T> | undefined
  if (before) return before
  const now = run().finally(() => { if (!keep()) mine.delete(key) }); mine.set(key, now)
  if (mine.size > KEEP) mine.delete(mine.keys().next().value!)
  return now
}
