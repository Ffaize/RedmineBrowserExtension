/** Сторінки Redmine, з якими працює content script (самі кнопки — `issueBar.ts`). */
import { browser } from 'wxt/browser';

/** Номер задачі зі шляху `/issues/123` (з можливим префіксом підкаталогу); інші сторінки — null. */
export function issueIdFromPath(pathname: string): number | null {
  const m = /\/issues\/(\d+)\/?$/.exec(pathname);
  return m ? Number(m[1]) : null;
}

/** Де працює content script: сторінки задач (кнопки) і сторінки часу (після збереження там редиректить Redmine). */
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
