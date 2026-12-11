/**
 * Demo-режим: справжні popup / налаштування / дашборд у звичайній вкладці
 * з фейковим `browser` і вигаданим Redmine (для скріншотів і показу UI).
 *   npm run demo         → http://localhost:5199/scripts/demo/popup.html
 *   npm run screenshots  → docs/screenshots/
 */
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Корінь — репозиторій (npm-скрипти запускаються з нього): сторінки в /scripts/demo/*.html
  root: '.',
  plugins: [tailwindcss()],
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: { 'wxt/browser': '/scripts/demo/fakeBrowser.ts' },
  },
  server: { port: 5199, strictPort: true },
});
