<script setup lang="ts">
const me = useMe()
const cut = useCut(); const toast = useToast(); const undo = useToastUndo()
function takeBack() { const f = undo.value; toast.value = ''; f?.go() }
// A message goes away by itself, by a tap, or swiped off in any direction. On Swipe and Pick it comes at the top: the buttons are at the bottom.
const pull = reactive({ on: false, x: 0, y: 0 }); let from = { x: 0, y: 0 }
const far = computed(() => Math.hypot(pull.x, pull.y))
watch(toast, (t) => { if (t) Object.assign(pull, { on: false, x: 0, y: 0 }) })
function grab(e: PointerEvent) { if ((e.target as HTMLElement).closest('button')) return; from = { x: e.clientX, y: e.clientY }; pull.on = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) }
function drag(e: PointerEvent) { if (pull.on) Object.assign(pull, { x: e.clientX - from.x, y: e.clientY - from.y }) }
function letGo() { if (!pull.on) return; pull.on = false; if (far.value > 40 || far.value < 6) toast.value = ''; else Object.assign(pull, { x: 0, y: 0 }) }
const error = ref('')
const route = useRoute(); const admin = computed(() => route.path.startsWith('/admin'))   // a page of its own, with its own sign-in
onMounted(async () => {
  if (location.pathname.startsWith('/admin')) return
  try { await refreshMe(true) } catch (e) { error.value = (e as Error).message; return }
  navigator.serviceWorker?.addEventListener('message', (e) => { if (typeof e.data?.go === 'string' && e.data.go.startsWith('/')) navigateTo(e.data.go) })
  // A phone keeps the app open for days: back to it after an update, it loads the new one.
  const build = useRuntimeConfig().app.buildId
  const newest = () => fetch('/_nuxt/builds/latest.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then((x) => { if (typeof x?.id === 'string' && x.id !== build) line.settled().then(() => location.reload()) }).catch(() => {})
  const clear = () => { if (!document.hidden) navigator.clearAppBadge?.().catch(() => {}) }
  // Back from Seerr, say: the worker looks there as soon as somebody is here, so what is on the screen is asked for again a little later.
  const all = useState<Title[] | null>('library', () => null)
  const look = () => { if (document.hidden) return; useTitleChanged().value++; if (all.value) loadLibrary().catch(() => {}) }
  document.addEventListener('visibilitychange', () => { clear(); if (!document.hidden) { newest(); navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {}); refreshMe(true).catch(() => {}); setTimeout(look, 6000) } }); clear(); setTimeout(look, 6000)
  await checkNotify(me.value!.pushKey).catch(() => { useNotify().value = 'off' })
})
const waiting = computed(() => me.value ? me.value.reviews + Number(me.value.pick.film) + Number(me.value.pick.series) : 0)
</script>

<template>
  <p v-if="cut" class="cut" role="status">No connection. Trying again…</p>
  <NuxtPage v-if="admin" />
  <main v-else-if="error" class="page"><h1>{{ APP }}</h1><p>{{ error }}</p></main>
  <template v-else-if="me">
    <NuxtPage />
    <TitlePopup />
    <nav aria-label="Pages">
      <NuxtLink to="/"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11h16v9H4zM8 11l2-7h7l-1 7M8 15h8" /></svg>Vote</NuxtLink>
      <NuxtLink to="/pick"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14h4v6H4zM10 4h4v16h-4zM16 10h4v10h-4z" /></svg>Pick<i v-if="waiting" aria-label="picks waiting" /></NuxtLink>
      <NuxtLink to="/swipe"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h11v15H8zM5 7v14h10" /></svg>Swipe<i v-if="me.late || me.asks" :aria-label="me.asks ? 'a show to decide on' : 'new anime in a season'" /></NuxtLink>
      <NuxtLink to="/browse"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l5 5" /></svg>Browse<i v-if="me.low" aria-label="the disks are filling up" /></NuxtLink>
      <NuxtLink to="/settings"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6" /></svg>Settings</NuxtLink>
    </nav>
  </template>
  <Transition><div v-if="toast" class="toast" :class="{ high: $route.query.t || ['/swipe', '/pick'].includes($route.path), undo: !!undo }" role="status"
    :style="far ? { transform: `translate(${pull.x}px, ${pull.y}px)`, opacity: Math.max(.2, 1 - far / 200) } : undefined"
    @pointerdown="grab" @pointermove="drag" @pointerup="letGo" @pointercancel="letGo"><span>{{ toast }}</span><button v-if="undo" @click="takeBack">{{ undo.word }}</button></div></Transition>
</template>

<style scoped>
nav { position: fixed; inset: auto 0 0; display: flex; justify-content: center; gap: .3rem; background: var(--nav); border-top: 1px solid var(--line); padding: .35rem .5rem calc(env(safe-area-inset-bottom) + .35rem); z-index: 5; }
nav a { position: relative; flex: 1; max-width: 130px; display: grid; justify-items: center; gap: .1rem; padding: .35rem; color: var(--muted); text-decoration: none; font-size: .78rem; font-weight: 600; border-radius: 12px; }
nav a.router-link-exact-active { color: var(--gold); }
svg { width: 24px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
i { position: absolute; top: .3rem; left: calc(50% + 12px); width: 9px; height: 9px; border-radius: 50%; background: var(--gold); }
.cut { position: fixed; inset: 0 0 auto; margin: 0; padding: calc(env(safe-area-inset-top) + .25rem) 1rem .25rem; background: var(--text); color: var(--ink); text-align: center; font-size: .85rem; font-weight: 600; z-index: 8; pointer-events: none; }
.toast { position: fixed; inset: auto 1rem calc(env(safe-area-inset-bottom) + 5rem); margin: 0 auto; max-width: 420px; background: var(--text); color: var(--ink); padding: .8rem 1rem; border-radius: 12px; text-align: center; font-weight: 600; z-index: 9; touch-action: none; user-select: none; cursor: pointer; }
.toast.undo { display: flex; align-items: center; gap: .8rem; text-align: left; } .toast span { flex: 1; } .toast button { background: var(--ink); color: var(--text); flex: none; }
.toast.high { inset: calc(env(safe-area-inset-top) + 1rem) 1rem auto; }   /* clear of the buttons */
.v-enter-active, .v-leave-active { transition: opacity .2s; } .v-enter-from, .v-leave-to { opacity: 0; }
</style>
