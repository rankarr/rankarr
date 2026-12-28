<script setup lang="ts">
// Where the posters and facts come from, as TMDB asks, and where the source is, as the licence asks.
const me = useMe()
</script>

<template>
  <footer v-if="me" class="muted small" aria-label="About">
    <img src="/tmdb.svg" alt="TMDB" width="108" height="14">
    <p>This product uses the TMDB API but is not endorsed or certified by TMDB. Anime seasons come from AniList.<br>
      {{ APP }} is free software: <a :href="me.source" target="_blank" rel="noopener">source code</a>.</p>
  </footer>
</template>

<style scoped>
footer { display: flex; align-items: center; gap: .9rem; margin-top: 2rem; padding-top: 1rem; border-top: 1px solid var(--line); } img { flex: none; object-fit: contain; } p { min-width: 0; margin: 0; } a { color: var(--gold); }
</style>
