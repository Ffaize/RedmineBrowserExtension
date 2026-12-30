import { describe, expect, it, vi } from 'vitest';
import background from '../entrypoints/background';
import { COMMAND_INTENTS, INTENT_TTL_MS, saveIntent, takeIntent } from '../lib/intent';
import { isMessage } from '../lib/messages';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { saveSettings } from '../lib/storage';
import { fakeBrowser } from './fakeBrowser';
import { fakeFetch, redmineServer } from './fakeRedmine';

const S: Settings = { ...DEFAULT_SETTINGS, url: 'https://r.test/redmine', apiKey: 'KEY', setupDone: true };

describe('intent: намір відкрити popup на екрані', () => {
  it('зберігається і забирається один раз', async () => {
    await saveIntent({ screen: 'details', issueId: 7 });
    expect(await takeIntent()).toEqual({ screen: 'details', issueId: 7 });
    expect(await takeIntent()).toBeNull();
    await saveIntent({ screen: 'meetings' });
    expect(await takeIntent()).toEqual({ screen: 'meetings' });
  });

  it('протермінований або невалідний — null (і прибирається)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await saveIntent({ screen: 'pick' });
    vi.setSystemTime(Date.now() + INTENT_TTL_MS + 1);
    expect(await takeIntent()).toBeNull();
    expect(fakeBrowser._store().popupIntent).toBeUndefined();
    for (const bad of [{ screen: 'pick' }, { screen: 'details', at: Date.now() }, { screen: 'x', at: Date.now() }]) {
      await fakeBrowser.storage.local.set({ popupIntent: bad });
      expect(await takeIntent()).toBeNull();
    }
  });

  it('команди → екрани', () => {
    expect(COMMAND_INTENTS).toEqual({ 'log-time': { screen: 'pick' }, meetings: { screen: 'meetings' }, 'async-daily': { screen: 'daily' } });
  });

  it('openLog — валідне лише з числовим issueId', () => {
    expect(isMessage({ type: 'openLog', issueId: 5 })).toBe(true);
    expect(isMessage({ type: 'openLog', issueId: '5' })).toBe(false);
    expect(isMessage({ type: 'openLog' })).toBe(false);
  });
});

async function start(settings: Settings | null = S) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 2, 11, 0));
  if (settings) await saveSettings(settings);
  vi.stubGlobal('fetch', fakeFetch(redmineServer().routes).fn);
  background.main();
  await vi.waitFor(() => expect(fakeBrowser.action.setBadgeText).toHaveBeenCalled());
}

describe('background: гарячі клавіші, кнопка зі сторінки Redmine', () => {
  it('команда → намір + action.openPopup; невідома команда — нічого', async () => {
    await start();
    fakeBrowser.commands.onCommand.fire('async-daily');
    await vi.waitFor(() => expect(fakeBrowser.action.openPopup).toHaveBeenCalledTimes(1));
    expect(await takeIntent()).toEqual({ screen: 'daily' });
    fakeBrowser.commands.onCommand.fire('_execute_action');
    fakeBrowser.commands.onCommand.fire('nope');
    await new Promise((r) => setTimeout(r, 10));
    expect(fakeBrowser.action.openPopup).toHaveBeenCalledTimes(1);
  });

  it('openLog зі сторінки → popup з задачею; openPopup недоступний — окреме вікно', async () => {
    await start();
    fakeBrowser.action.openPopup.mockRejectedValueOnce(new Error('no window'));
    fakeBrowser.runtime.onMessage.fire({ type: 'openLog', issueId: 58206 });
    await vi.waitFor(() => expect(fakeBrowser.windows.create).toHaveBeenCalledWith(
      { url: 'chrome-extension://test/popup.html', type: 'popup', width: 420, height: 600 },
    ));
    expect(await takeIntent()).toEqual({ screen: 'details', issueId: 58206 });
  });

  it('content script реєструється лише для сайту Redmine з налаштувань і перереєстровується при збереженні', async () => {
    await start();
    await vi.waitFor(() => expect(fakeBrowser.scripting.registered).toHaveLength(1));
    expect(fakeBrowser.scripting.registered[0]).toMatchObject({
      id: 'redmine-issue', matches: ['https://r.test/redmine/issues/*', 'https://r.test/redmine/time_entries*', 'https://r.test/redmine/projects/*/time_entries*'], js: ['content-scripts/redmine.js'], css: ['content-scripts/redmine.css'],
    });
    await saveSettings({ ...S, url: 'https://other.test' });
    fakeBrowser.runtime.onMessage.fire({ type: 'settingsSaved' });
    await vi.waitFor(() => expect(fakeBrowser.scripting.registered[0]?.matches[0]).toBe('https://other.test/issues/*'));
    expect(fakeBrowser.scripting.registered).toHaveLength(1);
  });

  it('не налаштовано — скрипта немає; збій scripting не ламає старт', async () => {
    await start(null);
    expect(fakeBrowser.scripting.registerContentScripts).not.toHaveBeenCalled();
    fakeBrowser.scripting.getRegisteredContentScripts.mockRejectedValueOnce(new Error('no permission'));
    await saveSettings(S);
    fakeBrowser.runtime.onMessage.fire({ type: 'settingsSaved' });
    await vi.waitFor(() => expect(fakeBrowser.alarms.create).toHaveBeenCalled());
    expect(fakeBrowser.scripting.registered).toHaveLength(0);
  });
});
