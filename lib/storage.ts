/** Типізована обгортка над browser.storage.local + кеш з TTL. */
import { browser } from 'wxt/browser';
import { migrateSettings, normalizeUrl, type OkMark, type OkMarks, type Settings } from './settings';
import { normalizeAbsences, type Absence } from './absences';
import type { ISODate } from './dates';
import { DEFAULT_SALARY } from './salary';
import type { MrSeen } from './mrComments';
import type { TaskWatch } from './taskWatch';
import { NO_FILTER, type TaskFilter } from './taskActions';
import type { Issue } from '../types/redmine';
import { resolveLang, setLang, tr } from './i18n';

const KEY_SETTINGS = 'settings';
const KEY_OK = 'okMarks';
const KEY_ABSENCES = 'absences';
const KEY_NOTIFIED = 'notified';
const KEY_META = 'meta';
const CACHE_PREFIX = 'cache:';
const KEY_POPUP_TAB = 'popupTab';
const KEY_MR_SEEN = 'mrSeen';
const KEY_PINNED = 'pinned';
const KEY_DAILY_DRAFT = 'asyncDailyDraft';

/** time — «Сьогодні» */
export type PopupTab = 'time' | 'tasks' | 'month';

/** Остання вкладка popup — відкриваємось на ній. */
export async function loadPopupTab(): Promise<PopupTab> {
  const tab = await getRaw(KEY_POPUP_TAB);
  return tab === 'tasks' || tab === 'month' ? tab : 'time';
}

/** Фільтр тасок: popup закривається на кожному переході, тож вибір пам'ятаємо. */
export async function loadTaskFilter(): Promise<TaskFilter> {
  return { ...NO_FILTER, ...(await getRaw('taskFilter') as Partial<TaskFilter> | undefined) };
}

export async function saveTaskFilter(filter: TaskFilter): Promise<void> {
  await browser.storage.local.set({ taskFilter: filter });
}

/** Розгорнуто список «На команду» (за замовчуванням згорнуто). */
export async function loadTeamOpen(): Promise<boolean> {
  return (await getRaw('teamOpen')) === true;
}

export async function saveTeamOpen(open: boolean): Promise<void> {
  await browser.storage.local.set({ teamOpen: open });
}

export async function savePopupTab(tab: PopupTab): Promise<void> {
  await browser.storage.local.set({ [KEY_POPUP_TAB]: tab });
}

/** Закріплені задачі (id у порядку закріплення) — один список для логування й «Тасок». */
export async function loadPinned(): Promise<number[]> {
  const raw = await getRaw(KEY_PINNED);
  return Array.isArray(raw) ? raw.filter((x): x is number => typeof x === 'number') : [];
}

/** Закріпити / відкріпити задачу; повертає новий список. */
export async function togglePinned(id: number): Promise<number[]> {
  const list = await loadPinned();
  const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  await browser.storage.local.set({ [KEY_PINNED]: next });
  return next;
}

/**
 * Чернетка AsyncDaily (id задачі → значення): popup закривається при переході в іншу програму, введене не губиться.
 * `picked` / `planPicked` — лише змінені вручну галочки (решта — за замовчуванням);
 * `added` / `planAdded` — задачі, додані пошуком або копіюванням з іншого блоку.
 */
export interface DailyDraft {
  status: Record<number, string>;
  blockers: Record<number, string>;
  plan: Record<number, string>;
  picked: Record<number, boolean>;
  planPicked: Record<number, boolean>;
  added: Issue[];
  planAdded: Issue[];
}

export const emptyDailyDraft = (): DailyDraft => ({
  status: {}, blockers: {}, plan: {}, picked: {}, planPicked: {}, added: [], planAdded: [],
});

/** Чернетка за цей день; від іншого дня — порожня (зберігається лише одна, остання). Поля старих версій доповнюються. */
export async function loadDailyDraft(date: ISODate): Promise<DailyDraft> {
  const raw = (await getRaw(KEY_DAILY_DRAFT)) as (Partial<DailyDraft> & { date?: unknown }) | undefined;
  if (raw?.date !== date) return emptyDailyDraft();
  const { date: _, ...rest } = raw;
  return { ...emptyDailyDraft(), ...rest };
}

export async function saveDailyDraft(date: ISODate, draft: DailyDraft): Promise<void> {
  await browser.storage.local.set({ [KEY_DAILY_DRAFT]: { date, ...draft } });
}

/** Коли востаннє відкривали MR (url → ISO) — для «нових» коментарів. */
export async function loadMrSeen(): Promise<MrSeen> {
  const raw = await getRaw(KEY_MR_SEEN);
  return typeof raw === 'object' && raw !== null ? { ...(raw as MrSeen) } : {};
}

/** Позначити MR переглянутими зараз; записи старші за 60 днів прибираються. */
export async function markMrSeen(urls: string[], keepDays = 60): Promise<MrSeen> {
  const map = await loadMrSeen();
  const now = Date.now();
  for (const [k, at] of Object.entries(map)) if (now - Date.parse(at) > keepDays * 86_400_000) delete map[k];
  const iso = new Date(now).toISOString();
  for (const u of urls) map[u] = iso;
  await browser.storage.local.set({ [KEY_MR_SEEN]: map });
  return map;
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

/** Відпустки й відсутності з календаря. */
export async function loadAbsences(): Promise<Absence[]> {
  return normalizeAbsences(await getRaw(KEY_ABSENCES));
}

/** Замінити весь список відсутностей. */
export async function replaceAbsences(list: readonly Absence[]): Promise<void> {
  await browser.storage.local.set({ [KEY_ABSENCES]: list });
}

/** Додати відсутності або замінити наявні з тими самими id. */
export async function saveAbsence(...items: Absence[]): Promise<void> {
  const rest = (await loadAbsences()).filter((x) => !items.some((a) => a.id === x.id));
  await replaceAbsences([...rest, ...items].sort((x, y) => x.from.localeCompare(y.from)));
}

export async function removeAbsence(id: string): Promise<void> {
  await replaceAbsences((await loadAbsences()).filter((x) => x.id !== id));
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

/** Знімок моїх тасок для сповіщень (lib/taskWatch.ts). */
export async function loadTaskWatch(): Promise<TaskWatch | null> {
  return (await getRaw('taskWatch') as TaskWatch | undefined) ?? null;
}

export async function saveTaskWatch(watch: TaskWatch): Promise<void> {
  await browser.storage.local.set({ taskWatch: watch });
}

export async function clearTaskWatch(): Promise<void> {
  await browser.storage.local.remove('taskWatch');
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

/** Повний ключ у storage для ключа кешу. */
export function cacheStorageKey(key: string): string {
  return CACHE_PREFIX + key;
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
  absences: Absence[];
}

export async function exportAll(includeKey: boolean): Promise<ExportData> {
  // Ставка й оклад — особисте: у файл не йдуть ніколи, навіть з ключами
  const settings = { ...(await loadSettings()), salary: DEFAULT_SALARY };
  return {
    settings: includeKey ? settings : { ...settings, apiKey: '', gitlab: { ...settings.gitlab, token: '' } },
    okMarks: await loadOkMarks(),
    absences: await loadAbsences(),
  };
}

export async function importAll(raw: unknown): Promise<Settings> {
  if (typeof raw !== 'object' || raw === null || !('settings' in raw)) {
    throw new Error(tr('Файл не схожий на експорт налаштувань'));
  }
  const data = raw as { settings: unknown; okMarks?: unknown; absences?: unknown };
  const current = await loadSettings();
  const incoming = migrateSettings(data.settings);
  const merged: Settings = {
    ...incoming,
    // Адресу і ключ не перезаписуємо порожніми значеннями
    url: incoming.url || current.url,
    apiKey: incoming.apiKey || current.apiKey,
    userName: incoming.apiKey ? incoming.userName : current.userName,
    salary: current.salary,
    gitlab: { ...incoming.gitlab, url: incoming.gitlab.url || current.gitlab.url, token: incoming.gitlab.token || current.gitlab.token },
  };
  await browser.storage.local.set({ [KEY_SETTINGS]: merged });
  if (typeof data.okMarks === 'object' && data.okMarks !== null) {
    await browser.storage.local.set({ [KEY_OK]: data.okMarks });
  }
  // У файлах старих версій відсутностей немає — свої лишаються
  if (Array.isArray(data.absences)) await replaceAbsences(normalizeAbsences(data.absences));
  return merged;
}

export function onStorageChanged(cb: (keys: string[]) => void): () => void {
  const listener = (changes: Record<string, unknown>, area: string): void => {
    if (area === 'local') cb(Object.keys(changes));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
