<script setup lang="ts">
// "Done with it" (README): the other main user is done with something this person hasn't seen. Can it go?
const emit = defineEmits<{ changed: [] }>()
const asked = ref<(Card & { by: string[] })[]>([]); const busy = ref(false)
const load = async () => { asked.value = await api<(Card & { by: string[] })[]>('going') }
load().catch(e => say(e.message))
watch(useTitleChanged(), () => { load().catch(() => {}) })
async function answer(c: Card, what: 'go' | 'star' | 'keep', done: string) {
  busy.value = true
  try { await api('title', { title: c.id, do: what }); say(done, () => turnBack('undo', async () => { await load(); emit('changed') })); await load(); emit('changed') }
  catch (e) { say((e as Error).message) } finally { busy.value = false }
}
</script>

<template>
  <section v-for="c in asked" :key="c.id" class="panel go" :aria-label="`Can ${c.name} go?`">
    <PosterImg :c="c" open />
    <div class="stack">
      <h2>Can {{ c.name }} go?</h2>
      <p class="muted small">{{ and(c.by) }} {{ c.by.length > 1 ? 'are' : 'is' }} done with it, and you haven't seen it. A yes puts it on the Going list. For now that is only a list: nothing is removed.</p>
      <div class="row">
        <button class="main" :disabled="busy" @click="answer(c, 'star', `${c.name} is a favourite`)">I want to watch it</button>
        <button :disabled="busy" @click="answer(c, 'go', `${c.name} can go`)">Not for me, it can go</button>
        <button class="plain" :disabled="busy" @click="answer(c, 'keep', `${c.name} stays`)">Keep it here</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.go { display: grid; grid-template-columns: 90px 1fr; gap: 1rem; align-items: start; border: 1px solid #6b5220; }
</style>
