import { defineContentScript } from 'wxt/utils/define-content-script';
import { injectLogButton, notifyIfSaved } from '../lib/redminePage';
import { loadSettings } from '../lib/storage';

/**
 * Сайт Redmine: кнопка «Залогувати» на сторінці задачі відкриває popup з цією задачею;
 * після збереження у вебі Redmine — оновлення бейджа.
 * Реєструється з background лише для сайту Redmine з налаштувань.
 */
export default defineContentScript({
  matches: [],
  registration: 'runtime',
  async main() {
    notifyIfSaved(document);
    // Мова кнопки — з налаштувань розширення (loadSettings застосовує її в цьому контексті)
    await loadSettings();
    injectLogButton(document, location.pathname);
  },
});
