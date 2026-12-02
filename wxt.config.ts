import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  imports: false,
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'Redmine Time Stats',
    description: 'Статистика і швидке логування часу в Redmine',
    permissions: ['storage', 'alarms', 'notifications'],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    action: {
      default_title: 'Redmine Time Stats',
    },
  },
});
