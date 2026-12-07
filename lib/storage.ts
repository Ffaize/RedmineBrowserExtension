/** Типізована обгортка над browser.storage.local + кеш з TTL. */
import { browser } from 'wxt/browser';
import { migrateSettings, normalizeUrl, type OkMark, type OkMarks, type Settings } from './settings';
import type { ISODate } from './dates';
import { resolveLang, setLang, tr } from './i18n';

const KEY_SETTINGS = 'settings';
const KEY_OK = 'okMarks';
const KEY_NOTIFIED = 'notified';
const KEY_META = 'meta';
const CACHE_PREFIX = 'cache:';
const KEY_POPUP_TAB = 'popupTab';

export type PopupTab = 'time' | 'tasks';

/** Остання вкладка popup — відкриваємось на ній. */
export async function loadPopupTab(): Promise<PopupTab> {
  return (await getRaw(KEY_POPUP_TAB)) === 'tasks' ? 'tasks' : 'time';
}

export async function savePopupTab(tab: PopupTab): Promise<void> {
  await browser.storage.local.set({ [KEY_POPUP_TAB]: tab });
}

export interface Meta {
  lastActivityId: number | null;
  bestStreak: number;
}

async function getRaw(key: string): Promise<unknown> {
  const r = await browser.storage.local.get(key);
  return r[key];
}

/** Застосовує мову з налаштувань до поточного контексту (popup, options, background). */
function applyLang(s: Settings): Settings {
  setLang(resolveLang(s.view.language, navigator.language));
  return s;
}

export async function loadSettings(): Promise<Settings> {
  return applyLang(migrateSettings(await getRaw(KEY_SETTINGS)));
}

export async function saveSettings(s: Settings): Promise<Settings> {
  const clean = migrateSettings({ ...s, url: normalizeUrl(s.url) });
  await browser.storage.local.set({ [KEY_SETTINGS]: clean });
  return applyLang(clean);
}

export async function loadOkMarks(): Promise<OkMarks> {
  const raw = await getRaw(KEY_OK);
  if (typeof raw !== 'object' || raw === null) return {};
  const out: OkMarks = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'object' && v !== null && typeof (v as OkMark).reason === 'string') {
      out[k] = { date: k, reason: (v as OkMark).reason };
    }
  }
  return out;
}

export async function setOkMark(date: ISODate, reason: string | null): Promise<OkMarks> {
  const marks = await loadOkMarks();
  if (reason === null) delete marks[date];
  else marks[date] = { date, reason };
  await browser.storage.local.set({ [KEY_OK]: marks });
  return marks;
}

export async function saveOkMarks(marks: OkMarks): Promise<void> {
  await browser.storage.local.set({ [KEY_OK]: marks });
}

export async function loadMeta(): Promise<Meta> {
  const raw = await getRaw(KEY_META);
  const m = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Meta>;
  return {
    lastActivityId: typeof m.lastActivityId === 'number' ? m.lastActivityId : null,
    bestStreak: typeof m.bestStreak === 'number' ? m.bestStreak : 0,
  };
}

export async function updateMeta(patch: Partial<Meta>): Promise<Meta> {
  const next = { ...(await loadMeta()), ...patch };
  await browser.storage.local.set({ [KEY_META]: next });
  return next;
}

/** Ключі вже надісланих сповіщень (щоб не повторювати). */
export async function wasNotified(key: string): Promise<boolean> {
  const raw = await getRaw(KEY_NOTIFIED);
  return typeof raw === 'object' && raw !== null && key in raw;
}

export async function markNotified(key: string, keepDays = 40): Promise<void> {
  const raw = await getRaw(KEY_NOTIFIED);
  const map: Record<string, number> = typeof raw === 'object' && raw !== null ? { ...(raw as Record<string, number>) } : {};
  const now = Date.now();
  for (const [k, at] of Object.entries(map)) if (now - at > keepDays * 86_400_000) delete map[k];
  map[key] = now;
  await browser.storage.local.set({ [KEY_NOTIFIED]: map });
}

interface CacheItem {
  at: number;
  data: unknown;
}

export async function cacheGet<T>(key: string, ttlMs: number): Promise<T | undefined> {
  if (!(ttlMs > 0)) return undefined;
  const raw = await getRaw(CACHE_PREFIX + key);
  if (typeof raw !== 'object' || raw === null) return undefined;
  const item = raw as CacheItem;
  if (typeof item.at !== 'number' || Date.now() - item.at > ttlMs) return undefined;
  return item.data as T;
}

export async function cacheSet(key: string, data: unknown): Promise<void> {
  const item: CacheItem = { at: Date.now(), data };
  await browser.storage.local.set({ [CACHE_PREFIX + key]: item });
}

/** Видалити кеш за префіксом (або весь). */
export async function cacheClear(prefix = ''): Promise<void> {
  const all = await browser.storage.local.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith(CACHE_PREFIX + prefix));
  if (keys.length) await browser.storage.local.remove(keys);
}

export interface ExportData {
  settings: Settings;
  okMarks: OkMarks;
}

export async function exportAll(includeKey: boolean): Promise<ExportData> {
  const settings = await loadSettings();
  return {
    settings: includeKey ? settings : { ...settings, apiKey: '', gitlab: { ...settings.gitlab, token: '' } },
    okMarks: await loadOkMarks(),
  };
}

export async function importAll(raw: unknown): Promise<Settings> {
  if (typeof raw !== 'object' || raw === null || !('settings' in raw)) {
    throw new Error(tr('Файл не схожий на експорт налаштувань'));
  }
  const data = raw as { settings: unknown; okMarks?: unknown };
  const current = await loadSettings();
  const incoming = migrateSettings(data.settings);
  const merged: Settings = {
    ...incoming,
    // Адресу і ключ не перезаписуємо порожніми значеннями
    url: incoming.url || current.url,
    apiKey: incoming.apiKey || current.apiKey,
    userName: incoming.apiKey ? incoming.userName : current.userName,
    gitlab: { ...incoming.gitlab, url: incoming.gitlab.url || current.gitlab.url, token: incoming.gitlab.token || current.gitlab.token },
  };
  await browser.storage.local.set({ [KEY_SETTINGS]: merged });
  if (typeof data.okMarks === 'object' && data.okMarks !== null) {
    await browser.storage.local.set({ [KEY_OK]: data.okMarks });
  }
  return merged;
}

export function onStorageChanged(cb: (keys: string[]) => void): () => void {
  const listener = (changes: Record<string, unknown>, area: string): void => {
    if (area === 'local') cb(Object.keys(changes));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
