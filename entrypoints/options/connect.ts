import { browser } from 'wxt/browser';
import { GitLabClient } from '../../lib/gitlab';
import { errorMessage, RedmineClient } from '../../lib/redmine';
import { normalizeUrl } from '../../lib/settings';
import { tr } from '../../lib/i18n';

export type ConnectResult = { ok: true; url: string; name: string } | { ok: false; error: string };

/** Origin адреси http(s) або null. */
function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null;
  } catch {
    return null;
  }
}

/** Дозвіл на сайт; null — отримано, інакше текст помилки. Викликати з обробника кліку. */
async function grant(origin: string): Promise<string | null> {
  try {
    if (await browser.permissions.request({ origins: [`${origin}/*`] })) return null;
  } catch (e) {
    return tr('Не вдалося запитати дозвіл: {0}', errorMessage(e));
  }
  return tr('Без дозволу на доступ до сайту розширення не зможе читати дані. Налаштування не збережено.');
}

/** Перевіряє URL, просить дозвіл на сайт і пробує /users/current.json. */
export async function connectRedmine(rawUrl: string, apiKey: string): Promise<ConnectResult> {
  const url = normalizeUrl(rawUrl);
  const origin = originOf(url);
  if (!origin) return { ok: false, error: tr('Невірна адреса. Приклад: https://redmine.example.com') };
  if (apiKey.trim() === '') return { ok: false, error: tr('Вкажіть API-ключ') };
  const denied = await grant(origin);
  if (denied) return { ok: false, error: denied };
  try {
    const user = await new RedmineClient(url, apiKey.trim()).currentUser();
    return { ok: true, url, name: `${user.firstname} ${user.lastname}`.trim() || user.login };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

/** Те саме для GitLab: дозвіл на origin + GET /api/v4/user. */
export async function connectGitLab(rawUrl: string, token: string): Promise<ConnectResult> {
  const url = normalizeUrl(rawUrl);
  const origin = originOf(url);
  if (!origin) return { ok: false, error: tr('Невірна адреса. Приклад: https://gitlab.example.com') };
  if (token.trim() === '') return { ok: false, error: tr('Вкажіть токен GitLab (scope read_api)') };
  const denied = await grant(origin);
  if (denied) return { ok: false, error: denied };
  try {
    const user = await new GitLabClient(url, token.trim()).currentUser();
    return { ok: true, url, name: user.name || user.username };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}
