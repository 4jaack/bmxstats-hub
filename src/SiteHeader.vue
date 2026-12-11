<script setup>
import RiderSearch from './RiderSearch.vue';

defineProps({ page: { type: String, required: true } });
</script>

<template>
  <a class="brand" href="/" aria-label="Accueil BMXStats Hub">
    <img class="brand-logo" src="/logo-bmxstats-hub.png" alt="">
    <span>bmxstats-hub</span>
  </a>
  <RiderSearch v-if="page === 'rankings'" variant="rankings" />
  <RiderSearch v-if="page === 'profile'" variant="profile" />
  <nav class="site-nav" aria-label="Navigation principale">
    <a v-if="page === 'home' || page === 'profile'" class="site-nav-link" href="/classement.html">Classement</a>
    <a v-if="page === 'account'" class="site-nav-link" href="/">← Accueil</a>
    <a
      class="account-link"
      href="/compte.html"
      aria-label="Mon compte"
      :aria-current="page === 'account' ? 'page' : null"
      title="Mon compte"
    ></a>
  </nav>
</template>
