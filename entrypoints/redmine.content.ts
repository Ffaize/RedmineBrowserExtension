import { defineContentScript } from 'wxt/utils/define-content-script';
import { injectLogButton, notifyIfSaved } from '../lib/redminePage';

/**
 * Сайт Redmine: кнопка «Залогувати» на сторінці задачі відкриває popup з цією задачею;
 * після збереження у вебі Redmine — оновлення бейджа.
 * Реєструється з background лише для сайту Redmine з налаштувань.
 */
export default defineContentScript({
  matches: [],
  registration: 'runtime',
  main() {
    injectLogButton(document, location.pathname);
    notifyIfSaved(document);
  },
});
