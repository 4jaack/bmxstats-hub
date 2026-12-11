import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const pages = ['index.html', 'classement.html', 'pilote.html', 'compte.html'];

export default defineConfig({
  plugins: [vue()],
  build: {
    rolldownOptions: {
      input: pages.map((page) => fileURLToPath(new URL(page, import.meta.url))),
    },
  },
});
