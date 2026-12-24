import { describe, expect, it, vi } from 'vitest';
import background from '../entrypoints/background';
import { BADGE_COLORS, progressColor } from '../lib/badge';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { saveSettings, loadMeta, cacheClear, cacheGet, cacheSet } from '../lib/storage';
import { fakeBrowser } from './fakeBrowser';
import { entry } from './helpers';
import { fakeFetch, redmineServer, type Handler } from './fakeRedmine';

const S: Settings = { ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'KEY', setupDone: true };

async function start(opts: { settings?: Settings | null; routes?: Record<string, Handler>; now?: Date } = {}) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(opts.now ?? new Date(2026, 11, 2, 11, 0));
  if (opts.settings !== null) await saveSettings(opts.settings ?? S);
  const f = fakeFetch(opts.routes ?? redmineServer().routes);
  vi.stubGlobal('fetch', f.fn);
  background.main();
  return f;
}

const lastBadge = (): string | undefined => fakeBrowser.action.setBadgeText.mock.calls.at(-1)?.[0].text;
const lastColor = (): string | undefined => fakeBrowser.action.setBadgeBackgroundColor.mock.calls.at(-1)?.[0].color;

describe('background', () => {
  it('не налаштовано — без бейджа і без alarms', async () => {
    await start({ settings: null });
    await vi.waitFor(() => expect(fakeBrowser.action.setBadgeText).toHaveBeenCalled());
    expect(lastBadge()).toBe('');
    expect(fakeBrowser.alarms.create).not.toHaveBeenCalled();
  });

  it('старт: alarm кожні 15 хв і бейдж з годинами за сьогодні (колір за часткою норми)', async () => {
    await start({ routes: redmineServer({ entries: [entry('2026-12-02', 5.5), entry('2026-12-01', 8)] }).routes });
    await vi.waitFor(() => expect(lastBadge()).toBe('5.5'));
    expect(lastColor()).toBe(progressColor(5.5 / 8));
    const refresh = fakeBrowser.alarms.create.mock.calls.find((c) => c[0] === 'refresh');
    expect(refresh?.[1]).toMatchObject({ periodInMinutes: 15 });
  });

  it('норму виконано — зелений', async () => {
    await start({ routes: redmineServer({ entries: [entry('2026-12-02', 8), entry('2026-12-01', 8)] }).routes });
    await vi.waitFor(() => expect(lastColor()).toBe(BADGE_COLORS.green));
    expect(lastBadge()).toBe('8');
  });

  it('у вихідний — сірий', async () => {
    await start({ now: new Date(2026, 11, 5, 11, 0), routes: redmineServer({ entries: [entry('2026-12-03', 8), entry('2026-12-04', 8), entry('2026-12-05', 1)] }).routes });
    await vi.waitFor(() => expect(lastColor()).toBe(BADGE_COLORS.gray));
  });

  it('сьогодні дедлайн для дня з нестачею — «!»', async () => {
    // чт 03.12: вт 01.12 (5 год) можна логувати лише сьогодні
    await start({ now: new Date(2026, 11, 3, 11, 0), routes: redmineServer({ entries: [entry('2026-12-01', 5), entry('2026-12-02', 8)] }).routes });
    await vi.waitFor(() => expect(lastBadge()).toBe('!'));
    expect(lastColor()).toBe(BADGE_COLORS.orange);
  });

  it('помилка API (401) — бейдж прибирається, у підказці причина', async () => {
    await start({ routes: { 'GET /time_entries.json': () => new Response('', { status: 401 }) } });
    await vi.waitFor(() => expect(fakeBrowser.action.setTitle).toHaveBeenCalled());
    expect(lastBadge()).toBe('');
    expect(fakeBrowser.action.setTitle.mock.calls.at(-1)?.[0].title).toContain('Невірний API-ключ');
  });

  it('режим бейджа «нічого» — без тексту', async () => {
    await start({ settings: { ...S, view: { ...S.view, badge: 'off' } }, routes: redmineServer({ entries: [entry('2026-12-02', 3)] }).routes });
    await vi.waitFor(() => expect(fakeBrowser.action.setBadgeText).toHaveBeenCalled());
    expect(lastBadge()).toBe('');
  });

  it('сповіщення надсилається один раз на ключ', async () => {
    const f = await start({ routes: redmineServer({ entries: [entry('2026-12-01', 6)] }).routes });
    await vi.waitFor(() => expect(fakeBrowser.notifications.create).toHaveBeenCalledTimes(1));
    expect(fakeBrowser.notifications.create.mock.calls[0]?.[0]).toBe('morning:2026-12-02');
    fakeBrowser.alarms.onAlarm.fire({ name: 'check' });
    await vi.waitFor(() => expect(f.calls.length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 20));
    expect(fakeBrowser.notifications.create).toHaveBeenCalledTimes(1);
  });

  it('повідомлення entriesChanged — примусове оновлення (повз кеш)', async () => {
    const srv = redmineServer({ entries: [entry('2026-12-02', 2)] });
    const f = await start({ routes: srv.routes });
    await vi.waitFor(() => expect(lastBadge()).toBe('2'));
    const before = f.calls.length;
    srv.entries.push(entry('2026-12-02', 3));
    fakeBrowser.runtime.onMessage.fire({ type: 'entriesChanged' });
    await vi.waitFor(() => expect(lastBadge()).toBe('5'));
    expect(f.calls.length).toBeGreaterThan(before);
  });

  it('entriesChanged (напр. зі сторінки Redmine) скидає кеш усіх записів, не лише нещодавніх', async () => {
    await start();
    await cacheSet('entries:2026-12-01:2026-12-02', []);
    await vi.waitFor(() => expect(fakeBrowser.action.setBadgeText).toHaveBeenCalled());
    fakeBrowser.runtime.onMessage.fire({ type: 'entriesChanged' });
    await vi.waitFor(async () => expect(await cacheGet('entries:2026-12-01:2026-12-02', 1e9)).toBeUndefined());
  });

  it('popup записав свіжі нещодавні записи в кеш — бейдж оновлюється одразу і без запиту', async () => {
    const f = await start({ routes: redmineServer({ entries: [entry('2026-12-02', 2)] }).routes });
    await vi.waitFor(() => expect(lastBadge()).toBe('2'));
    const n = f.calls.length;
    await cacheSet('entries:2026-10-18:2026-12-02', [entry('2026-12-02', 7.5)]);
    await vi.waitFor(() => expect(lastBadge()).toBe('7.5'));
    expect(f.calls.length).toBe(n);
  });

  it('інші ключі, видалення кешу та не-local сховище бейдж не чіпають', async () => {
    await start({ routes: redmineServer({ entries: [entry('2026-12-02', 2)] }).routes });
    await vi.waitFor(() => expect(lastBadge()).toBe('2'));
    const n = fakeBrowser.action.setBadgeText.mock.calls.length;
    await cacheSet('entries:2026-12-01:2026-12-02', []);
    await cacheClear('entries:');
    fakeBrowser.storage.onChanged.fire({ 'cache:entries:2026-10-18:2026-12-02': { newValue: { at: 0, data: [] } } }, 'sync');
    await new Promise((r) => setTimeout(r, 20));
    expect(fakeBrowser.action.setBadgeText.mock.calls.length).toBe(n);
  });

  it('refreshBadge — перерахунок бейджа з кешу, без запиту', async () => {
    const f = await start({ routes: redmineServer({ entries: [entry('2026-12-02', 2)] }).routes });
    await vi.waitFor(() => expect(lastBadge()).toBe('2'));
    const n = f.calls.length;
    const shown = fakeBrowser.action.setBadgeText.mock.calls.length;
    fakeBrowser.runtime.onMessage.fire({ type: 'refreshBadge' });
    await vi.waitFor(() => expect(fakeBrowser.action.setBadgeText.mock.calls.length).toBeGreaterThan(shown));
    expect(f.calls.length).toBe(n);
  });

  it('settingsSaved — перепланування alarms і оновлення бейджа', async () => {
    await start({ routes: redmineServer({ entries: [entry('2026-12-02', 2)] }).routes });
    await vi.waitFor(() => expect(lastBadge()).toBe('2'));
    await saveSettings({ ...S, view: { ...S.view, refreshMinutes: 30, badge: 'remaining' } });
    fakeBrowser.alarms.clearAll.mockClear();
    fakeBrowser.runtime.onMessage.fire({ type: 'settingsSaved' });
    await vi.waitFor(() => expect(lastBadge()).toBe('6'));
    expect(fakeBrowser.alarms.clearAll).toHaveBeenCalled();
    expect(fakeBrowser.alarms.create.mock.calls.some((c) => c[0] === 'refresh' && (c[1] as { periodInMinutes: number }).periodInMinutes === 30)).toBe(true);
  });

  it('невідомі повідомлення ігноруються', async () => {
    await start();
    await vi.waitFor(() => expect(fakeBrowser.action.setBadgeText).toHaveBeenCalled());
    const n = fakeBrowser.action.setBadgeText.mock.calls.length;
    fakeBrowser.runtime.onMessage.fire({ type: 'хакер' });
    await new Promise((r) => setTimeout(r, 20));
    expect(fakeBrowser.action.setBadgeText.mock.calls.length).toBe(n);
  });

  it('встановлення — відкриваються налаштування (майстер)', async () => {
    await start({ settings: null });
    fakeBrowser.runtime.onInstalled.fire({ reason: 'install' });
    expect(fakeBrowser.runtime.openOptionsPage).toHaveBeenCalled();
    fakeBrowser.runtime.openOptionsPage.mockClear();
    fakeBrowser.runtime.onInstalled.fire({ reason: 'update' });
    expect(fakeBrowser.runtime.openOptionsPage).not.toHaveBeenCalled();
  });

  it('клік по сповіщенню відкриває дашборд', async () => {
    await start({ settings: null });
    fakeBrowser.notifications.onClicked.fire('morning:2026-12-02');
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://test/dashboard.html' });
  });

  it('рекорд стріку зберігається', async () => {
    await start({ routes: redmineServer({ entries: [entry('2026-11-30', 8), entry('2026-12-01', 8)] }).routes });
    await vi.waitFor(async () => expect((await loadMeta()).bestStreak).toBe(2));
  });

  it('оновлення за alarm використовує кеш (5 хв)', async () => {
    const f = await start({ routes: redmineServer().routes });
    await vi.waitFor(async () => expect(await cacheGet('entries:2026-10-18:2026-12-02', 1e9)).toBeDefined());
    const count = (): number => f.calls.filter((c) => c.url.pathname === '/time_entries.json').length;
    const n = count();
    fakeBrowser.alarms.onAlarm.fire({ name: 'refresh' });
    await new Promise((r) => setTimeout(r, 20));
    expect(count()).toBe(n);
  });

  it('старт браузера — повторне налаштування alarms і бейджа', async () => {
    await start();
    await vi.waitFor(() => expect(fakeBrowser.alarms.create).toHaveBeenCalled());
    fakeBrowser.alarms.create.mockClear();
    fakeBrowser.runtime.onStartup.fire();
    await vi.waitFor(() => expect(fakeBrowser.alarms.create).toHaveBeenCalled());
  });

  it('збій не-Error під час оновлення — бейдж очищено з «помилка» у підказці', async () => {
    fakeBrowser.action.setBadgeBackgroundColor.mockRejectedValueOnce('boom');
    await start({ routes: redmineServer({ entries: [entry('2026-12-02', 3)] }).routes });
    await vi.waitFor(() => expect(fakeBrowser.action.setTitle).toHaveBeenCalledWith({ title: 'Redmine Time Stats — помилка' }));
    // бейдж очищено (потім його знову ставить оновлення з кешу, який записав збійний прохід)
    expect(fakeBrowser.action.setBadgeText).toHaveBeenCalledWith({ text: '' });
  });
});
