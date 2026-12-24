// Notifications on this phone or computer. The browser gives an address to send to; the server keeps it (lib/phones.ts).
type State = 'unknown' | 'missing' | 'blocked' | 'off' | 'on'
export const useNotify = () => useState<State>('notify', () => 'unknown')

const toBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && new Uint8Array(a).join() === b.join()
async function keep(sub: PushSubscription) {
  const j = sub.toJSON()
  await api('phone', { do: 'on', endpoint: j.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth })
}
const subscribe = (r: ServiceWorkerRegistration, key: string) => r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) })

// At every opening: is it on here, and does the server still have the right address?
export async function checkNotify(key: string | null) {
  const state = useNotify()
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) { state.value = 'missing'; return }
  const r = await navigator.serviceWorker.register('/sw.js')
  if (Notification.permission === 'denied') { state.value = 'blocked'; return }
  let sub = await r.pushManager.getSubscription()
  if (!sub || !key || Notification.permission !== 'granted') { state.value = 'off'; return }
  if (!same(sub.options.applicationServerKey, toBytes(key))) { await sub.unsubscribe(); sub = await subscribe(await navigator.serviceWorker.ready, key) }
  await keep(sub); state.value = 'on'
}
export async function turnOn(key: string | null) {
  const state = useNotify()
  const allowed = await Notification.requestPermission()   // first: an iPhone only asks straight after a tap
  if (allowed !== 'granted') { state.value = allowed === 'denied' ? 'blocked' : 'off'; return }
  if (!key) throw new Error('Not ready yet. Try again in a minute.')
  try { await keep(await subscribe(await navigator.serviceWorker.ready, key)) }
  catch (e) { throw new Error(e instanceof DOMException ? 'This browser refused. Try it in Chrome, or in the installed app.' : (e as Error).message) }
  state.value = 'on'
}
export async function turnOff() {
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription()
  if (sub) { await api('phone', { do: 'off', endpoint: sub.endpoint }); await sub.unsubscribe() }
  useNotify().value = 'off'
}
