<script setup lang="ts">
// Sound and subtitles, for yourself: your own Jellyfin account, and the TV if the house is yours.
const me = useMe(); const l = computed(() => me.value!.languages!)
const busy = ref(false)
const all = computed(() => languageNames(l.value.codes)); const house = computed(() => all.value.find(x => x.id === l.value.house)?.name)
async function save(change: { sound?: string | null, words?: string | null }) {
  busy.value = true
  try { me.value!.languages = await api<Me['languages']>('languages', { sound: l.value.sound, words: l.value.words, ...change }); say('Saved') }
  catch (e) { say((e as Error).message); await refreshMe().catch(() => {}) } finally { busy.value = false }
}
const value = (e: Event) => (e.target as HTMLSelectElement).value || null
</script>

<template>
  <section class="panel stack" aria-label="Sound and subtitles">
    <h2>Sound and subtitles</h2>
    <p class="muted small">{{ l.tv && l.account ? 'For what plays on the TV, and for your own Jellyfin account, whatever you watch on.' : l.tv ? 'For what plays on the TV, whoever starts it.' : 'For your own Jellyfin account, whatever you watch on.' }}</p>
    <div class="two">
      <label><span class="small muted">Sound</span><select :value="l.sound ?? ''" :disabled="busy" @change="save({ sound: value($event) })">
        <option value="">Not chosen</option><option value="original">Original</option><option v-for="x in all" :key="x.id" :value="x.id">{{ x.name }}</option></select></label>
      <label><span class="small muted">Subtitles</span><select :value="l.words ?? ''" :disabled="busy" @change="save({ words: value($event) })">
        <option value="">Not chosen</option><option value="none">None</option><option v-for="x in all" :key="x.id" :value="x.id">{{ x.name }}</option></select></label>
    </div>
    <p class="muted small">Subtitles come when the sound is in another language than they are.
      Not chosen: {{ [l.tv && `the TV plays the original language, ${house ? `with subtitles in ${house} when that is another` : 'without subtitles'}`, l.account && 'your Jellyfin account stays as it is'].filter(Boolean).join(', and ') }}.</p>
  </section>
</template>

<style scoped>
.two { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: .6rem; } .two label { display: grid; gap: .25rem; } .two select { width: 100%; }
</style>
