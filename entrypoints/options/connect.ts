import { browser } from 'wxt/browser';
import { errorMessage, RedmineClient } from '../../lib/redmine';
import { normalizeUrl } from '../../lib/settings';

export type ConnectResult = { ok: true; url: string; name: string } | { ok: false; error: string };

/** Перевіряє URL, просить дозвіл на сайт і пробує /users/current.json. Викликати з обробника кліку. */
export async function connectRedmine(rawUrl: string, apiKey: string): Promise<ConnectResult> {
  const url = normalizeUrl(rawUrl);
  let origin: string;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('protocol');
    origin = u.origin;
  } catch {
    return { ok: false, error: 'Невірна адреса. Приклад: https://redmine.example.com' };
  }
  if (apiKey.trim() === '') return { ok: false, error: 'Вкажіть API-ключ' };

  let granted = false;
  try {
    granted = await browser.permissions.request({ origins: [`${origin}/*`] });
  } catch (e) {
    return { ok: false, error: `Не вдалося запитати дозвіл: ${errorMessage(e)}` };
  }
  if (!granted) return { ok: false, error: 'Без дозволу на доступ до сайту розширення не зможе читати дані. Налаштування не збережено.' };

  try {
    const user = await new RedmineClient(url, apiKey.trim()).currentUser();
    return { ok: true, url, name: `${user.firstname} ${user.lastname}`.trim() || user.login };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}
