// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { issueIdFromPath, notifyIfSaved } from '../lib/redminePage';
import { fakeBrowser } from './fakeBrowser';

describe('сторінка задачі Redmine', () => {
  it('номер задачі лише зі сторінки задачі (з підкаталогом теж)', () => {
    expect(issueIdFromPath('/issues/58206')).toBe(58206);
    expect(issueIdFromPath('/redmine/issues/58206/')).toBe(58206);
    expect(issueIdFromPath('/issues')).toBeNull();
    expect(issueIdFromPath('/issues/58206/time_entries/new')).toBeNull();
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
