// Notifications on this phone or computer. The browser gives an address to send to; the server keeps it (lib/phones.ts).
type State = 'unknown' | 'missing' | 'blocked' | 'off' | 'on'
export const useNotify = () => useState<State>('notify', () => 'unknown')

const toBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && new Uint8Array(a).join() === b.join()
async function keep(sub: PushSubscription) {
  const j = sub.toJSON()
  await api('phone', { do: 'on', endpoint: j.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth })
}
const SW = '/sw.js?v=2'   // v=2 went past the old copy Cloudflare still had on 2026-12-25; it keeps none any more (nuxt.config.ts)
const subscribe = (r: ServiceWorkerRegistration, key: string) => r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) })

// At every opening: is it on here, and does the server still have the right address?
export async function checkNotify(key: string | null) {
  const state = useNotify()
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) { state.value = 'missing'; return }
  const r = await navigator.serviceWorker.register(SW)
  if (Notification.permission === 'denied') {   // noted once, for the admin page: the person may only notice that nothing comes
    state.value = 'blocked'
    if (!localStorage.getItem('notify-blocked')) api('phone', { do: 'trouble', step: 'blocked by the phone' }).then(() => localStorage.setItem('notify-blocked', '1')).catch(() => {})
    return
  }
  localStorage.removeItem('notify-blocked')
  let sub = await r.pushManager.getSubscription()
  if (!sub || !key || Notification.permission !== 'granted') { state.value = 'off'; return }
  if (!same(sub.options.applicationServerKey, toBytes(key))) { await sub.unsubscribe(); sub = await subscribe(await navigator.serviceWorker.ready, key) }
  await keep(sub); state.value = 'on'
}
// Each step can stop on the phone without a word: the question can be waved away or never shown, and Google or Apple may
// not answer. So each has a time limit and says what happened, here and in the server's log.
const within = <T>(p: Promise<T>, seconds: number) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('no answer')), seconds * 1000))])
export async function turnOn(key: string | null) {
  const state = useNotify(); let step = 'asking the phone'
  const failed = (step: string, message: string) => { api('phone', { do: 'trouble', step }).catch(() => {}); return new Error(message) }
  let allowed: NotificationPermission
  try { allowed = await within(Notification.requestPermission(), 60) }   // first: an iPhone only asks straight after a tap
  catch { throw failed('the question was never answered', `Your phone never got an answer. It may have asked quietly: look for a bell at the top, or allow notifications for ${APP} in the phone's settings, then try again.`) }
  if (allowed === 'denied') { state.value = 'blocked'; throw failed('blocked by the phone', `This phone blocks notifications for ${APP}. Allow them in the phone's settings, under Apps, for ${APP} and for the browser. Then open ${APP} again.`) }
  if (allowed !== 'granted') throw failed('the question was closed or not shown', 'The phone didn\'t give permission. Press "Turn on" again and choose Allow. If nothing asks you, allow notifications for the browser in the phone\'s settings first.')
  if (!key) throw new Error('Not ready yet. Try again in a minute.')
  try {
    step = 'starting the background part'; await navigator.serviceWorker.register(SW); const r = await within(navigator.serviceWorker.ready, 15)
    step = 'an older sign-up'; const old = await within(r.pushManager.getSubscription(), 10); if (old && !same(old.options.applicationServerKey, toBytes(key))) await old.unsubscribe()
    step = 'signing up with the push service'; const sub = await within(subscribe(r, key), 30)
    step = `telling ${APP}`; await keep(sub)
  } catch (e) {
    const what = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
    throw failed(`${step}, ${what}`, `It stopped at ${step} (${(e as Error).message}). Close ${APP}, open it again and try once more. ${useMe().value?.boss ?? 'The owner'} can see what went wrong.`)
  }
  state.value = 'on'
}
export async function turnOff() {
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription()
  if (sub) { await api('phone', { do: 'off', endpoint: sub.endpoint }); await sub.unsubscribe() }
  useNotify().value = 'off'
}
