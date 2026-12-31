/**
 * Локалізація інтерфейсу. Ключ перекладу — сам український текст, тож українська
 * працює без словника, а для англійської є `EN` (`i18n.en.ts`). Підстановки — `{0}`, `{1}`…
 */
import { EN } from './i18n.en';

export type Lang = 'uk' | 'en';
/** Налаштування мови: конкретна або «як у браузері». */
export type LangSetting = Lang | 'auto';

export const LANG_SETTINGS: readonly LangSetting[] = ['uk', 'en', 'auto'];

let current: Lang = 'uk';

export function setLang(lang: Lang): void {
  current = lang;
}

export function getLang(): Lang {
  return current;
}

/** `auto` → українська для українського інтерфейсу браузера, інакше англійська. */
export function resolveLang(setting: LangSetting, uiLanguage: string): Lang {
  if (setting !== 'auto') return setting;
  return uiLanguage.toLowerCase().startsWith('uk') ? 'uk' : 'en';
}

/**
 * Перекладений шаблон без підстановок (невідомий ключ — як є). Однаковий український текст із різним
 * перекладом розрізняє уточнення після `§`: «Скасувати» (форма) і «Скасувати§дію» (тост).
 */
export function translate(key: string): string {
  return current === 'en' ? EN[key] ?? key : key.replace(/§.*$/, '');
}

/** Переклад з підстановкою `{N}` → `args[N]`. */
export function tr(key: string, ...args: (string | number)[]): string {
  return translate(key).replace(/\{(\d+)\}/g, (m, i: string) => (Number(i) < args.length ? String(args[Number(i)]) : m));
}
