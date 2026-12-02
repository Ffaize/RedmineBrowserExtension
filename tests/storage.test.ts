import { describe, expect, it, vi } from 'vitest';
import {
  cacheClear, cacheGet, cacheSet, exportAll, importAll, loadMeta, loadOkMarks, loadSettings, markNotified, onStorageChanged,
  saveOkMarks, saveSettings, setOkMark, updateMeta, wasNotified,
} from '../lib/storage';
import { DEFAULT_SETTINGS } from '../lib/settings';
import { isMessage, sendMessage } from '../lib/messages';
import { fakeBrowser } from './fakeBrowser';

describe('storage (лише storage.local)', () => {
  it('порожнє сховище → дефолтні налаштування', async () => {
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('збереження нормалізує URL і читається назад', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, url: 'https://r.test/', apiKey: 'k', normHours: 7 });
    const s = await loadSettings();
    expect(s.url).toBe('https://r.test');
    expect(s.normHours).toBe(7);
    expect(fakeBrowser._store().settings).toBeDefined();
  });

  it('«Це норм»: поставити, змінити, зняти; сміття відкидається', async () => {
    await setOkMark('2026-12-01', 'Відгул');
    await setOkMark('2026-12-02', 'Інше');
    await setOkMark('2026-12-02', 'Лікарняний');
    expect(await loadOkMarks()).toEqual({
      '2026-12-01': { date: '2026-12-01', reason: 'Відгул' },
      '2026-12-02': { date: '2026-12-02', reason: 'Лікарняний' },
    });
    await setOkMark('2026-12-01', null);
    expect(Object.keys(await loadOkMarks())).toEqual(['2026-12-02']);
    await fakeBrowser.storage.local.set({ okMarks: { a: 5, b: { reason: 1 }, '2026-12-03': { reason: 'ok' } } });
    expect(Object.keys(await loadOkMarks())).toEqual(['2026-12-03']);
    await saveOkMarks({});
    expect(await loadOkMarks()).toEqual({});
  });

  it('meta: дефолти і часткове оновлення', async () => {
    expect(await loadMeta()).toEqual({ lastActivityId: null, bestStreak: 0 });
    await updateMeta({ bestStreak: 5 });
    await updateMeta({ lastActivityId: 9 });
    expect(await loadMeta()).toEqual({ lastActivityId: 9, bestStreak: 5 });
  });

  it('сповіщення: ключ запам’ятовується, старі (> 40 днів) прибираються', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 1));
    await markNotified('old');
    vi.setSystemTime(new Date(2026, 11, 2));
    expect(await wasNotified('old')).toBe(true);
    await markNotified('new');
    expect(await wasNotified('new')).toBe(true);
    expect(await wasNotified('old')).toBe(false);
  });

  it('кеш з TTL', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 2, 10, 0));
    await cacheSet('x', { a: 1 });
    expect(await cacheGet('x', 5 * 60_000)).toEqual({ a: 1 });
    vi.setSystemTime(new Date(2026, 11, 2, 10, 5, 1));
    expect(await cacheGet('x', 5 * 60_000)).toBeUndefined();
    expect(await cacheGet('missing', 1000)).toBeUndefined();
  });

  it('TTL 0 — кеш вимкнено', async () => {
    await cacheSet('x', 1);
    expect(await cacheGet('x', 0)).toBeUndefined();
  });

  it('очищення кешу за префіксом не чіпає налаштування', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'k' });
    await cacheSet('entries:a', 1);
    await cacheSet('entries:b', 2);
    await cacheSet('activities', 3);
    await cacheClear('entries:');
    expect(await cacheGet('entries:a', 1e9)).toBeUndefined();
    expect(await cacheGet('activities', 1e9)).toBe(3);
    await cacheClear();
    expect(await cacheGet('activities', 1e9)).toBeUndefined();
    expect((await loadSettings()).apiKey).toBe('k');
  });

  it('експорт без ключа за замовчуванням; з ключем — за запитом', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'SECRET' });
    expect((await exportAll(false)).settings.apiKey).toBe('');
    expect((await exportAll(true)).settings.apiKey).toBe('SECRET');
  });

  it('імпорт: порожні адреса/ключ не затирають поточні; «Це норм» імпортуються', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'SECRET', userName: 'Іван' });
    const exported = await exportAll(false);
    await importAll({ ...exported, settings: { ...exported.settings, normHours: 6 }, okMarks: { '2026-12-01': { date: '2026-12-01', reason: 'Відгул' } } });
    const s = await loadSettings();
    expect(s).toMatchObject({ normHours: 6, apiKey: 'SECRET', url: 'https://r.test', userName: 'Іван' });
    expect(Object.keys(await loadOkMarks())).toEqual(['2026-12-01']);
  });

  it('імпорт невірного файлу — помилка, налаштування не змінюються', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, normHours: 7 });
    await expect(importAll({ foo: 1 })).rejects.toThrow('не схожий');
    await expect(importAll(null)).rejects.toThrow();
    expect((await loadSettings()).normHours).toBe(7);
  });

  it('підписка на зміни: лише area=local, відписка працює', async () => {
    const cb = vi.fn();
    const off = onStorageChanged(cb);
    await fakeBrowser.storage.local.set({ settings: {} });
    fakeBrowser.storage.onChanged.fire({ x: {} }, 'sync');
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(['settings']);
    off();
    await fakeBrowser.storage.local.set({ settings: {} });
    expect(cb).toHaveBeenCalledTimes(1);
  });
});

describe('messages', () => {
  it('isMessage розпізнає лише відомі типи', () => {
    expect(isMessage({ type: 'settingsSaved' })).toBe(true);
    expect(isMessage({ type: 'entriesChanged' })).toBe(true);
    expect(isMessage({ type: 'refreshBadge' })).toBe(true);
    expect(isMessage({ type: 'other' })).toBe(false);
    expect(isMessage(null)).toBe(false);
    expect(isMessage('settingsSaved')).toBe(false);
  });

  it('sendMessage не падає, якщо background недоступний', async () => {
    fakeBrowser.runtime.sendMessage.mockRejectedValueOnce(new Error('Receiving end does not exist'));
    await expect(sendMessage({ type: 'refreshBadge' })).resolves.toBeUndefined();
    await sendMessage({ type: 'entriesChanged' });
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenLastCalledWith({ type: 'entriesChanged' });
  });
});
