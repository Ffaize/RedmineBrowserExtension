import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  imports: false,
  // MV3 і для Firefox (WXT за замовчуванням збирає Firefox як MV2):
  // optional_host_permissions + permissions.request працюють однаково в обох браузерах.
  manifestVersion: 3,
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: ({ browser }) => ({
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    default_locale: 'uk',
    permissions: ['storage', 'alarms', 'notifications', 'scripting'],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    action: {
      default_title: 'Redmine Time Stats',
    },
    // Комбінації змінюються в chrome://extensions/shortcuts
    commands: {
      _execute_action: { suggested_key: { default: 'Alt+Shift+R' }, description: '__MSG_cmdOpen__' },
      'log-time': { suggested_key: { default: 'Alt+Shift+L' }, description: '__MSG_cmdLogTime__' },
      meetings: { suggested_key: { default: 'Alt+Shift+M' }, description: '__MSG_cmdMeetings__' },
      'async-daily': { suggested_key: { default: 'Alt+Shift+D' }, description: '__MSG_cmdAsyncDaily__' },
    },
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          // Постійний ID для AMO: після першої публікації не змінювати.
          id: 'redmine-time-stats@ffaize.github.io',
          // 140 — перша версія з вбудованою згодою на збір даних (data_collection_permissions).
          strict_min_version: '140.0',
          // Розширення нічого не надсилає розробнику: дані йдуть лише на Redmine/GitLab,
          // адресу яких вказує сам користувач.
          // Курс НБУ (bank.gov.ua) — запит лише з датою, без даних користувача.
          data_collection_permissions: { required: ['none'] },
        },
      },
    }),
  }),
});
