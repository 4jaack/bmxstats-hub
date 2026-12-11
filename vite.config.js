import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import { rankingsPath, riderPath } from './src/urls.js';

const pages = ['index.html', 'classement.html', 'pilote.html', 'compte.html'];
const cleanPages = new Map(pages.map((page) => ['/' + page.slice(0, -5), '/' + page]));

function servePageRoutes(server) {
  server.middlewares.use((request, _response, next) => {
    const url = request.url || '/';
    const path = url.split('?', 1)[0];
    let page = cleanPages.get(path.replace(/\/$/, ''));
    if (riderPath.test(path)) page = '/pilote.html';
    if (rankingsPath.test(path)) page = '/classement.html';
    if (page) request.url = page + url.slice(path.length);
    next();
  });
}

export default defineConfig({
  plugins: [vue(), {
    name: 'bmx-page-routes',
    configureServer: servePageRoutes,
    configurePreviewServer: servePageRoutes,
  }],
  build: {
    rolldownOptions: {
      input: pages.map((page) => fileURLToPath(new URL(page, import.meta.url))),
    },
  },
});
