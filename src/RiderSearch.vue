<script setup>
import { onBeforeUnmount, ref } from 'vue';

const props = defineProps({ variant: { type: String, required: true } });
const query = ref('');
const riders = ref([]);
const message = ref('');
let activeRequest;

onBeforeUnmount(() => activeRequest?.abort());

function riderHref(id) {
  return '/pilote.html?id=' + encodeURIComponent(id);
}

function riderName(rider) {
  return rider.display_name || [rider.first_name, rider.last_name].filter(Boolean).join(' ') || 'Pilote';
}

async function search() {
  activeRequest?.abort();
  riders.value = [];
  const term = query.value.trim();
  if (term.length < 2) {
    message.value = term ? 'Saisis au moins deux caractères.' : 'Saisis un nom ou un numéro de transpondeur.';
    return;
  }

  const request = new AbortController();
  activeRequest = request;
  message.value = 'Recherche en cours…';
  try {
    const response = await fetch('/api/search?' + new URLSearchParams({ q: term }), { signal: request.signal });
    const data = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(data?.riders)) {
      throw new Error(data?.message || 'Recherche indisponible.');
    }
    if (request.signal.aborted) return;
    riders.value = data.riders;
    const count = riders.value.length;
    if (!count) message.value = 'Aucun pilote correspondant.';
    else if (props.variant !== 'home') message.value = '';
    else message.value = count === 1 ? '1 pilote trouvé.' : `${count} pilotes trouvés.`;
  } catch (error) {
    if (!request.signal.aborted) message.value = error.message || 'Recherche indisponible.';
  }
}
</script>

<template>
  <template v-if="variant === 'home'">
    <div class="search-head">
      <div>
        <h2 id="search-title">Trouver un pilote</h2>
        <p>Recherche par nom ou numéro de transpondeur.</p>
      </div>
    </div>
    <form class="search-box" id="search-form" @submit.prevent="search">
      <input id="query" v-model="query" aria-label="Nom ou numéro de transpondeur" placeholder="Ex. : Martin Camille ou 1234567" autocomplete="off">
      <button type="submit">Rechercher ↗</button>
    </form>
    <div class="search-status" id="search-status" role="status" :style="{ display: message ? 'block' : '' }">{{ message }}</div>
    <div class="results" id="results">
      <a v-for="rider in riders" :key="rider.id" class="result-card" :href="riderHref(rider.id)">
        <span><strong>{{ riderName(rider) }}</strong><small>{{ rider.club || 'Pilote' }}</small></span>
        <span class="badge">Voir le profil ↗</span>
      </a>
    </div>
  </template>
  <form v-else-if="variant === 'rankings'" class="ranking-search site-header-search" id="ranking-search" @submit.prevent="search">
    <input id="ranking-query" v-model="query" type="search" placeholder="Chercher un pilote" aria-label="Chercher un pilote" autocomplete="off">
    <button type="submit" aria-label="Rechercher">⌕</button>
    <div class="ranking-search-results" id="ranking-search-results">
      <p v-if="message" role="status">{{ message }}</p>
      <a v-for="rider in riders" :key="rider.id" :href="riderHref(rider.id)">{{ riderName(rider) }}</a>
    </div>
  </form>
  <div v-else class="profile-search site-header-search">
    <label for="rider-query">Chercher un autre pilote</label>
    <form class="profile-search-row" id="rider-search" @submit.prevent="search">
      <input id="rider-query" v-model="query" type="search" minlength="2" placeholder="Nom, prénom ou transpondeur" aria-label="Chercher un autre pilote" autocomplete="off">
      <button type="submit" aria-label="Rechercher" title="Rechercher">⌕</button>
    </form>
    <div class="profile-search-results" id="rider-results">
      <a v-for="rider in riders" :key="rider.id" :href="riderHref(rider.id)">
        <strong>{{ riderName(rider) }}</strong><small v-if="rider.club"> · {{ rider.club }}</small>
      </a>
    </div>
    <p class="profile-search-status" id="rider-search-status" role="status" v-text="message"></p>
  </div>
</template>
