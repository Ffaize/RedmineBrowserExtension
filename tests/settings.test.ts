import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, isConfigured, migrateSettings, normalizeUrl } from '../lib/settings';

describe('settings', () => {
  it('URL нормалізується: без кінцевого «/» і пробілів', () => {
    expect(normalizeUrl(' https://r.test/ ')).toBe('https://r.test');
    expect(normalizeUrl('https://r.test/redmine///')).toBe('https://r.test/redmine');
  });

  it('isConfigured — потрібні і адреса, і ключ', () => {
    expect(isConfigured(DEFAULT_SETTINGS)).toBe(false);
    expect(isConfigured({ ...DEFAULT_SETTINGS, url: 'https://r.test' })).toBe(false);
    expect(isConfigured({ ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'k' })).toBe(true);
  });

  it('дефолти зі SPEC', () => {
    const s = migrateSettings(undefined);
    expect(s.normHours).toBe(8);
    expect(s.workdays).toEqual([true, true, true, true, true, false, false]);
    expect(s.rules).toEqual({ maxPerEntry: 4, backDays: 2, backMode: 'calendar', closeDay: 1, closeTime: '12:00' });
    expect(s.reminders.morning.time).toBe('10:00');
    expect(s.reminders.evening.time).toBe('17:30');
    expect(s.form.step).toBe(0.25);
    expect(s.form.undoSeconds).toBe(5);
    expect(s.form.recentDays).toBe(7);
    expect(s.alerts.monthCloseHours).toBe(24);
    expect(s.alerts.okReasons).toEqual(['Неповний день', 'Відгул', 'Лікарняний', 'Інше']);
    expect(s.view).toEqual({ theme: 'system', badge: 'logged', refreshMinutes: 15, language: 'uk' });
    expect(s.data.cacheMinutes).toBe(5);
    expect(s.sprints.source).toBe('manual');
    expect(s.quickTasks).toHaveLength(6);
  });

  it('часткові збережені налаштування доповнюються дефолтами', () => {
    const s = migrateSettings({ normHours: 7, rules: { maxPerEntry: 3 }, url: 'https://r.test/' });
    expect(s.normHours).toBe(7);
    expect(s.rules.maxPerEntry).toBe(3);
    expect(s.rules.backDays).toBe(2);
    expect(s.url).toBe('https://r.test');
  });

  it('пошкоджені значення не ламають налаштування', () => {
    const s = migrateSettings({ normHours: 'вісім', rules: null, workdays: [true], view: 5, reminders: { morning: null } });
    expect(s.normHours).toBe(8);
    expect(s.rules).toEqual(DEFAULT_SETTINGS.rules);
    expect(s.workdays).toHaveLength(7);
    expect(s.view).toEqual(DEFAULT_SETTINGS.view);
    expect(s.reminders.morning).toEqual(DEFAULT_SETTINGS.reminders.morning);
  });

  it('несумісні типи не підміняють масиви/об’єкти', () => {
    expect(migrateSettings({ quickTasks: 'x' }).quickTasks).toHaveLength(6);
    expect(migrateSettings({ alerts: { okReasons: 'x' } }).alerts.okReasons).toHaveLength(4);
    expect(migrateSettings('сміття').normHours).toBe(8);
  });

  it('результат не ділить об’єкти з DEFAULT_SETTINGS (мутація не псує дефолти)', () => {
    const s = migrateSettings(undefined);
    s.rules.maxPerEntry = 99;
    s.workdays[0] = false;
    s.quickTasks.pop();
    expect(DEFAULT_SETTINGS.rules.maxPerEntry).toBe(4);
    expect(DEFAULT_SETTINGS.workdays[0]).toBe(true);
    expect(DEFAULT_SETTINGS.quickTasks).toHaveLength(6);
  });
});
