<script setup lang="ts">
// On Vote: the offer at the top until it is answered; afterwards a small bell that brings it back for as long as they are off, and a quiet line at the bottom.
const props = defineProps<{ at: 'top' | 'bell' | 'bottom' }>()
const me = useMe()
const state = useNotify()
const answered = useState('notify-answered', () => localStorage.getItem('notify') === 'no')
const asked = useState('notify-asked', () => false)   // by the bell, or by pressing Turn on: then it stays until it works or is closed
const busy = ref(false); const trouble = useState('notify-trouble', () => ''); const slow = ref(false)
const host = location.host; const iphone = /iPhone|iPad/.test(navigator.userAgent)
const wanting = computed(() => state.value === 'off' || state.value === 'blocked' || (state.value === 'missing' && iphone))
const top = computed(() => wanting.value && (asked.value || (!answered.value && state.value !== 'blocked')))
const shown = computed(() => props.at === 'top' ? top.value : !top.value && (wanting.value || (state.value === 'on' && props.at === 'bottom')))
function no() { localStorage.setItem('notify', 'no'); answered.value = true; asked.value = false; trouble.value = '' }
async function run(f: () => Promise<void>) {
  busy.value = true; trouble.value = ''; const t = setTimeout(() => { slow.value = true }, 4000)
  try { await f() } catch (e) { trouble.value = (e as Error).message } finally { clearTimeout(t); busy.value = slow.value = false }
}
const on = () => { asked.value = true; return run(async () => { await turnOn(me.value!.pushKey); asked.value = false }) }
const help = () => { asked.value = true; scrollTo({ top: 0, behavior: 'smooth' }) }
const off = () => run(async () => { await turnOff(); no() })
</script>

<template>
  <section v-if="shown && at === 'top'" class="panel stack" aria-label="Notifications">
    <h2>{{ state === 'blocked' ? 'This phone blocks notifications' : "Get a message when there's a vote?" }}</h2>
    <template v-if="state === 'blocked'">
      <p class="small">{{ APP }} can't ask again until you allow them yourself:</p>
      <ol v-if="iphone" class="small"><li>Open the iPhone's Settings, then Notifications, then {{ APP }}.</li><li>Turn on "Allow Notifications".</li><li>Close {{ APP }}, open it again, and press the bell.</li></ol>
      <ol v-else class="small"><li>Hold the {{ APP }} icon on your home screen, then App info, Notifications, and allow them.</li><li>In Chrome: Settings, Site settings, Notifications. If {{ host }} is under "Not allowed", tap it and allow it.</li><li>Close {{ APP }}, open it again, and press the bell.</li></ol>
    </template>
    <p v-else class="muted small">For a new vote in your groups, and at most once a week when something comes up from your backlog.</p>
    <p v-if="state === 'missing'" class="small">On an iPhone, first put {{ APP }} on your home screen: in Safari, Share, then "Add to Home Screen". Open it from there and turn them on.</p>
    <div class="row"><button v-if="state === 'off'" class="main" :disabled="busy" @click="on">{{ busy ? 'Turning on…' : 'Turn on' }}</button><button class="plain" @click="no">{{ state === 'blocked' ? 'Close' : 'Not now' }}</button></div>
    <p v-if="slow" class="small">Your phone should be asking you now. Nothing there? Look for a bell or a message at the top of the screen.</p>
    <p v-if="trouble && state !== 'blocked'" class="names no" role="alert">{{ trouble }}</p>
  </section>
  <button v-else-if="shown && at === 'bell'" class="plain bell" aria-label="Notifications are off. Turn them on?" @click="asked = true">
    <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 21h4M4 3.5l16 17" /></svg></button>
  <p v-else-if="shown" class="muted small line">
    <template v-if="state === 'on'">Notifications are on here. <button class="plain small" :disabled="busy" @click="off">Turn off</button></template>
    <template v-else-if="state === 'off'">Notifications are off here. <button class="plain small" :disabled="busy" @click="on">Turn on</button></template>
    <template v-else-if="state === 'blocked'">This phone blocks notifications for {{ APP }}. <button class="plain small" @click="help">What to do</button></template>
    <template v-else>Notifications work once {{ APP }} is on your home screen.</template>
    <span v-if="trouble && state === 'off'" class="names no" role="alert">{{ trouble }}</span>
  </p>
</template>

<style scoped>
.line { text-align: center; } ol { margin: 0; padding-left: 1.3rem; display: grid; gap: .35rem; }
.bell { flex: none; width: 44px; margin: -12px -8px -12px 0; padding: 0; display: grid; place-items: center; }
.line button { text-decoration: underline; }
</style>
