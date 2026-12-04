import { defineContentScript } from 'wxt/utils/define-content-script';
import { injectLogButton } from '../lib/redminePage';

/**
 * Сторінка задачі Redmine: кнопка «Залогувати» відкриває popup з цією задачею.
 * Реєструється з background лише для сайту Redmine з налаштувань.
 */
export default defineContentScript({
  matches: [],
  registration: 'runtime',
  main() {
    injectLogButton(document, location.pathname);
  },
});
