/** Кнопка «Залогувати» на сторінці задачі Redmine (виконується в content script). */
import { browser } from 'wxt/browser';
import { tr } from './i18n';

export const BUTTON_ID = 'rts-log-time';

/** Номер задачі зі шляху `/issues/123` (з можливим префіксом підкаталогу); інші сторінки — null. */
export function issueIdFromPath(pathname: string): number | null {
  const m = /\/issues\/(\d+)\/?$/.exec(pathname);
  return m ? Number(m[1]) : null;
}

/** Додає кнопку в панель дій задачі (`#content .contextual`); повторно не додає. */
export function injectLogButton(doc: Document, pathname: string): boolean {
  const id = issueIdFromPath(pathname);
  const bar = doc.querySelector('#content > .contextual');
  if (id === null || !bar || doc.getElementById(BUTTON_ID)) return false;
  const a = doc.createElement('a');
  a.id = BUTTON_ID;
  a.href = '#';
  a.className = 'icon icon-time';
  a.textContent = tr('Залогувати (Time Stats)');
  a.title = tr('Відкрити форму логування розширення з цією задачею');
  a.addEventListener('click', (e) => {
    e.preventDefault();
    void browser.runtime.sendMessage({ type: 'openLog', issueId: id });
  });
  bar.prepend(a);
  return true;
}

/** Де працює content script: сторінки задач (кнопка) і сторінки часу (після збереження там редиректить Redmine). */
export function redmineScriptMatches(baseUrl: string): string[] {
  return [`${baseUrl}/issues/*`, `${baseUrl}/time_entries*`, `${baseUrl}/projects/*/time_entries*`];
}

/**
 * Після збереження у вебі Redmine (логування, зміна задачі, видалення часу) сторінка показує `#flash_notice` —
 * просимо background перерахувати бейдж повз кеш.
 */
export function notifyIfSaved(doc: Document): boolean {
  if (!doc.getElementById('flash_notice')) return false;
  void browser.runtime.sendMessage({ type: 'entriesChanged' });
  return true;
}
