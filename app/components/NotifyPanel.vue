<script setup lang="ts">
// On Vote: the offer at the top until it is answered, a quiet line at the bottom afterwards.
const props = defineProps<{ at: 'top' | 'bottom' }>()
const me = useMe()
const state = useNotify()
const answered = useState('notify-answered', () => localStorage.getItem('notify') === 'no')
const busy = ref(false); const trouble = useState('notify-trouble', () => ''); const slow = ref(false)
const iphone = /iPhone|iPad/.test(navigator.userAgent)
const top = computed(() => !answered.value && (state.value === 'off' || (state.value === 'missing' && iphone)))
const shown = computed(() => state.value !== 'unknown' && (props.at === 'top') === top.value && (state.value !== 'missing' || iphone))
function no() { localStorage.setItem('notify', 'no'); answered.value = true }
async function run(f: () => Promise<void>) {
  busy.value = true; trouble.value = ''; const t = setTimeout(() => { slow.value = true }, 4000)
  try { await f() } catch (e) { trouble.value = (e as Error).message } finally { clearTimeout(t); busy.value = slow.value = false }
}
const on = () => run(() => turnOn(me.value!.pushKey))
const off = () => run(async () => { await turnOff(); no() })
</script>

<template>
  <section v-if="shown && at === 'top'" class="panel stack" aria-label="Notifications">
    <h2>Get a message when there's a vote?</h2>
    <p class="muted small">For a new vote in your groups, and at most once a week when something comes up from your backlog.</p>
    <p v-if="state === 'missing'" class="small">On an iPhone, first put Up Next on your home screen: in Safari, Share, then "Add to Home Screen". Open it from there and turn them on.</p>
    <div class="row"><button v-if="state === 'off'" class="main" :disabled="busy" @click="on">{{ busy ? 'Turning on…' : 'Turn on' }}</button><button class="plain" @click="no">Not now</button></div>
    <p v-if="slow" class="small">Your phone should be asking you now. Nothing there? Look for a bell or a message at the top of the screen.</p>
    <p v-if="trouble" class="names no" role="alert">{{ trouble }}</p>
  </section>
  <p v-else-if="shown" class="muted small line">
    <template v-if="state === 'on'">Notifications are on here. <button class="plain small" :disabled="busy" @click="off">Turn off</button></template>
    <template v-else-if="state === 'off'">Notifications are off here. <button class="plain small" :disabled="busy" @click="on">Turn on</button></template>
    <template v-else-if="state === 'blocked'">This phone blocks notifications for Up Next. Allow them in the phone's settings, for Up Next and for the browser, then open Up Next again.</template>
    <template v-else>Notifications work once Up Next is on your home screen.</template>
    <span v-if="trouble && state === 'off'" class="names no" role="alert">{{ trouble }}</span>
  </p>
</template>

<style scoped>
.line { text-align: center; }
.line button { text-decoration: underline; }
</style>
