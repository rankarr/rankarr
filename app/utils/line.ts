// Everything a page asks of the server goes through here, so that it doesn't matter how slow the connection is, or whether it breaks off:
// - What somebody does is sent in the order it was done: each goes once the one before it has its answer.
// - A question waits for what was done before it, and is asked again if something was done meanwhile. So no answer leaves out what you just did.
// - What gets no answer is sent again until there is one. What was done has a key, by which the server knows that it has had it already
//   (server/utils/once.ts): the answer may be all that was lost.
// On a good connection each is sent once, straight away: there is nothing to wait for.
export interface Answer { ok: boolean, status: number, data: any }
interface With {
  fetch: (at: string, how: RequestInit) => Promise<Response>
  wait: (ms: number) => Promise<unknown>   // before it is sent again; over sooner when the connection is back
  cut?: (on: boolean) => void              // no answer, more than once: for the page to say so
  patience?: number                        // ms for the first try, twice as long for each one after it: a slow answer has to get through in the end
}
export function makeLine({ fetch, wait, cut = () => {}, patience = 20_000 }: With) {
  const me = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join(''); let count = 0
  let queue: Promise<unknown> = Promise.resolve()   // what was done so far, all of it answered
  let changes = 0                                   // how much was done so far
  const asking = new Map<string, Promise<Answer>>()

  async function send(path: string, body: object | undefined, giveUp = Infinity): Promise<Answer> {
    const headers: Record<string, string> = body ? { 'Content-Type': 'application/json', 'Idempotency-Key': `${me}-${++count}` } : {}
    for (let n = 0; ; n++) {
      try {
        const r = await fetch(`/api/${path}`, { method: body ? 'POST' : 'GET', redirect: 'manual', headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(patience * 2 ** Math.min(n, 4)) })
        const got = answer(r, r.type === 'opaqueredirect' ? '' : await r.text())
        if (got) { cut(false); return got }
      } catch { /* cut off: before it got there, or on the way back */ }
      if (Date.now() > giveUp) { cut(false); throw new Error('No connection. Try again in a moment.') }
      if (n) cut(true)
      await wait(Math.min(500 * 2 ** n, 5000))
    }
  }
  // Everything done before now has its answer.
  async function settled() { for (let q: Promise<unknown> | undefined; q !== queue;) { q = queue; await q } }

  async function ask(path: string): Promise<Answer> {
    for (;;) {
      await settled(); const at = changes
      const got = await send(path, undefined)
      if (at === changes) return got
    }
  }
  return {
    settled,
    // The same question twice at the same time is one question: a page that looks every few seconds doesn't pile them up.
    ask(path: string) {
      let a = asking.get(path)
      if (!a) { a = ask(path).finally(() => asking.delete(path)); asking.set(path, a) }
      return a
    },
    tell(path: string, body: object) {
      changes++; const a = queue.then(() => send(path, body)); queue = a.catch(() => {}); return a
    },
    // For what waits for something outside, like the TV: nothing else waits for it, and after half a minute it isn't wanted any more.
    async order(path: string, body: object) {
      await settled()
      try { return await send(path, body, Date.now() + 30_000) } finally { changes++ }
    },
  }
}
// What came back, if it is from Rankarr: it always answers in JSON. Anything else is something in between, saying that it can't get through.
function answer(r: Response, text: string): Answer | null {
  if (r.type === 'opaqueredirect') return { ok: false, status: 401, data: null }   // sent away to sign in
  let data: unknown = null
  try { if (text) data = JSON.parse(text) } catch { if (r.ok) return null }
  return r.status >= 502 && !data ? null : { ok: r.ok, status: r.status, data }
}
