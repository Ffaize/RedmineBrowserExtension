// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import content from '../entrypoints/redmine.content';
import { BUTTON_ID, injectLogButton, issueIdFromPath, notifyIfSaved } from '../lib/redminePage';
import { fakeBrowser } from './fakeBrowser';
import { setLang } from '../lib/i18n';
import { DEFAULT_SETTINGS } from '../lib/settings';
import { saveSettings } from '../lib/storage';

const page = (): void => {
  document.body.innerHTML = '<div id="content"><div class="contextual"><a class="icon icon-edit">Редагувати</a></div><h2>Feature #58206</h2></div>';
};

describe('сторінка задачі Redmine', () => {
  it('номер задачі лише зі сторінки задачі (з підкаталогом теж)', () => {
    expect(issueIdFromPath('/issues/58206')).toBe(58206);
    expect(issueIdFromPath('/redmine/issues/58206/')).toBe(58206);
    expect(issueIdFromPath('/issues')).toBeNull();
    expect(issueIdFromPath('/issues/58206/time_entries/new')).toBeNull();
  });

  it('кнопка першою в панелі дій; клік → openLog у background; повторно не додається', () => {
    page();
    expect(injectLogButton(document, '/issues/58206')).toBe(true);
    const btn = document.getElementById(BUTTON_ID) as HTMLAnchorElement;
    expect(document.querySelector('.contextual')?.firstElementChild).toBe(btn);
    expect(btn.textContent).toBe('Залогувати (Time Stats)');
    const ev = new MouseEvent('click', { cancelable: true });
    btn.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'openLog', issueId: 58206 });
    expect(injectLogButton(document, '/issues/58206')).toBe(false);
    expect(document.querySelectorAll(`#${BUTTON_ID}`)).toHaveLength(1);
  });

  it('не сторінка задачі або немає панелі дій — нічого', () => {
    page();
    expect(injectLogButton(document, '/projects/apm/issues')).toBe(false);
    document.body.innerHTML = '<div id="content"></div>';
    expect(injectLogButton(document, '/issues/1')).toBe(false);
  });

  it('content script: main додає кнопку на поточній сторінці', async () => {
    page();
    window.history.pushState({}, '', '/issues/42');
    await content.main({} as never);
    expect(document.getElementById(BUTTON_ID)?.textContent).toBe('Залогувати (Time Stats)');
  });

  it('content script: кнопка мовою з налаштувань розширення', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, view: { ...DEFAULT_SETTINGS.view, language: 'en' } });
    setLang('uk');
    page();
    window.history.pushState({}, '', '/issues/42');
    await content.main({} as never);
    const btn = document.getElementById(BUTTON_ID) as HTMLAnchorElement;
    expect(btn.textContent).toBe('Log time (Time Stats)');
    expect(btn.title).toBe('Open the extension log form with this issue');
  });
});

describe('збереження у вебі Redmine', () => {
  it('є #flash_notice (успішне збереження) — background перераховує бейдж повз кеш', () => {
    document.body.innerHTML = '<div id="flash_notice" class="flash notice">Успішно створено.</div>';
    expect(notifyIfSaved(document)).toBe(true);
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'entriesChanged' });
  });

  it('без повідомлення про збереження — нічого не шле', () => {
    document.body.innerHTML = '<div id="flash_error">Помилка</div>';
    expect(notifyIfSaved(document)).toBe(false);
    expect(fakeBrowser.runtime.sendMessage).not.toHaveBeenCalled();
  });
});
