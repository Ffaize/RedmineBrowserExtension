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
    permissions: ['storage', 'alarms', 'notifications', 'scripting'],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    action: {
      default_title: 'Redmine Time Stats',
    },
    // Комбінації змінюються в chrome://extensions/shortcuts
    commands: {
      _execute_action: { suggested_key: { default: 'Alt+Shift+R' }, description: 'Відкрити Redmine Time Stats' },
      'log-time': { suggested_key: { default: 'Alt+Shift+L' }, description: 'Залогувати час' },
      meetings: { suggested_key: { default: 'Alt+Shift+M' }, description: 'Мітинги' },
      'async-daily': { suggested_key: { default: 'Alt+Shift+D' }, description: 'AsyncDaily за попередній робочий день' },
    },
  },
});
