import { defineContentScript } from 'wxt/utils/define-content-script';
import '../components/issueBar.css';
import { mountIssueBar } from '../lib/issueBar';
import { notifyIfSaved } from '../lib/redminePage';
import { loadSettings } from '../lib/storage';

/**
 * Сайт Redmine: на сторінці задачі — кнопки екшенів тасок і «Залогувати» (відкриває popup з цією задачею);
 * після збереження у вебі Redmine — оновлення бейджа.
 * Реєструється з background лише для сайту Redmine з налаштувань.
 */
export default defineContentScript({
  matches: [],
  registration: 'runtime',
  async main() {
    notifyIfSaved(document);
    // Мова кнопок — з налаштувань розширення (loadSettings застосовує її в цьому контексті)
    const s = await loadSettings();
    await mountIssueBar(document, location.pathname, s.view.theme, () => location.reload());
  },
});
