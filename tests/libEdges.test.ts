/** Крайові випадки lib/, які не зачіпають основні сценарні тести. */
import { describe, expect, it, vi } from 'vitest';
import { computeAlerts, type AlertToggles } from '../lib/alerts';
import { BADGE_COLORS, computeBadge } from '../lib/badge';
import { createEntries, getClient } from '../lib/data';
import { atTime, formatDayHuman, isISODate, monthName, previousWorkday, weekdayShort } from '../lib/dates';
import { badgeText } from '../lib/format';
import { dueNotifications } from '../lib/notifications';
import { matchIssueBySubject } from '../lib/quickTasks';
import { NetworkError, NotConfiguredError, RedmineClient, ValidationError } from '../lib/redmine';
import { DEFAULT_RULES, openDates } from '../lib/rules';
import { DEFAULT_SETTINGS, migrateSettings, type Settings } from '../lib/settings';
import { versionsFromRedmine } from '../lib/sprints';
import { byProject, heatLevel } from '../lib/stats';
import { importAll, loadSettings, markNotified, saveSettings, wasNotified } from '../lib/storage';
import { fakeBrowser } from './fakeBrowser';
import { at, entry, WORKDAYS } from './helpers';
import { fakeFetch, json, redmineServer } from './fakeRedmine';

const cfg = { normHours: 8, workdays: WORKDAYS, rules: DEFAULT_RULES };
const by = (o: Record<string, number>): Map<string, number> => new Map(Object.entries(o));
const ALL: AlertToggles = { monthClose: true, lastDay: true, yesterday: true, monthCloseHours: 72 };
const S: Settings = { ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'KEY' };

describe('alerts: крайові випадки', () => {
  it('закриття «завтра о 12:00» і «пн, 30 лист.»-формат для дальшої дати', () => {
    // закриття грудня — 01.01.2027 12:00; за 72 год вікно
    const tomorrow = computeAlerts(at('2026-12-31', '13:00'), by({}), cfg, {}, ALL).find((a) => a.kind === 'monthClose');
    expect(tomorrow?.strong).toBe('Грудень закривається завтра о 12:00');
    const later = computeAlerts(at('2026-12-30', '13:00'), by({}), cfg, {}, ALL).find((a) => a.kind === 'monthClose');
    expect(later?.strong).toBe('Грудень закривається пт, 1 січ. о 12:00');
  });

  it('у вікні закриття, але все залоговано — алерту закриття немає', () => {
    const full: Record<string, number> = {};
    for (let d = 1; d <= 30; d++) full[`2026-12-${String(d).padStart(2, '0')}`] = 8;
    const a = computeAlerts(at('2026-12-31', '13:00'), by(full), cfg, {}, ALL);
    expect(a.filter((x) => x.kind === 'monthClose')).toEqual([]);
  });

  it('закриття вимкнено — алертів закриття немає взагалі', () => {
    const a = computeAlerts(at('2026-12-31', '13:00'), by({}), cfg, {}, { ...ALL, monthClose: false });
    expect(a.some((x) => x.kind === 'monthClose')).toBe(false);
  });

  it('кілька «останніх днів» з однаковим рівнем — за дедлайном, без дублів', () => {
    // 01.12 до 12:00: листопад закривається; без алерту закриття дні листопада — «останній день» із дедлайном закриття
    const rules = { ...DEFAULT_RULES, backDays: 6 };
    const a = computeAlerts(at('2026-12-01', '10:00'), by({}), { ...cfg, rules }, {}, { ...ALL, monthClose: false, yesterday: false });
    const urgent = a.filter((x) => x.level === 'urgent');
    expect(urgent.length).toBeGreaterThan(1);
    const dl = urgent.map((x) => x.deadline.getTime());
    expect(dl).toEqual([...dl].sort((x, y) => x - y));
    expect(new Set(urgent.map((x) => x.days[0]?.date)).size).toBe(urgent.length);
  });
});

describe('інваріант: сьогодні завжди відкрите для логування', () => {
  // На цьому спираються popup-екрани (LogFlow, CopyDay, Meetings): дефолтна дата — сьогодні
  it('для кожного дня 2026 року, будь-якого режиму і backDays 0–5, о 00:00 і 23:59', () => {
    for (const backMode of ['calendar', 'workdays'] as const) {
      for (let backDays = 0; backDays <= 5; backDays++) {
        const rules = { ...DEFAULT_RULES, backMode, backDays, closeDay: 1, closeTime: '00:00' };
        for (let d = new Date(2026, 0, 1); d.getFullYear() === 2026; d.setDate(d.getDate() + 1)) {
          const iso = `2026-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          for (const time of ['00:00', '23:59']) {
            expect(openDates(at(iso, time), rules, WORKDAYS)[0], `${iso} ${time} ${backMode}/${backDays}`).toBe(iso);
          }
        }
      }
    }
  });
});

describe('badge / format', () => {
  it('вихідний без годин — порожній сірий бейдж; з годинами — текст', () => {
    const base = { mode: 'logged' as const, norm: 8, workday: false, deadlineToday: false };
    expect(computeBadge({ ...base, todayHours: 0 })).toMatchObject({ text: '', color: BADGE_COLORS.gray });
    expect(computeBadge({ ...base, todayHours: 2 })).toMatchObject({ text: '2', color: BADGE_COLORS.gray });
  });

  it('badgeText: не більше 4 символів, навіть для від’ємних', () => {
    expect(badgeText(99.94)).toBe('99.9');
    expect(badgeText(-10.5)).toBe('-10');
    expect(badgeText(-10.5).length).toBeLessThanOrEqual(4);
  });
});

describe('dates: некоректні входи', () => {
  it('isISODate відкидає не-формат і неіснуючі дати', () => {
    expect(isISODate('2026-12-02')).toBe(true);
    expect(isISODate('02.12.2026')).toBe(false);
    expect(isISODate('2026-02-31')).toBe(false);
  });

  it('previousWorkday без робочих днів — null', () => {
    expect(previousWorkday('2026-12-02', [false, false, false, false, false, false, false])).toBeNull();
  });

  it('atTime з невалідним часом — північ', () => {
    expect(atTime('2026-12-02', 'xx').getHours()).toBe(0);
    expect(atTime('2026-12-02', 'xx').getMinutes()).toBe(0);
  });

  it('назви для невалідних дат — порожні, без «undefined»', () => {
    expect(weekdayShort('bad')).toBe('');
    expect(monthName('2026-13' as never)).toBe('');
    expect(formatDayHuman('2026-13-01')).not.toContain('undefined');
  });
});

describe('notifications: решта гілок', () => {
  const NS: Settings = { ...S, reminders: { morning: { enabled: false, time: '10:00' }, evening: { enabled: true, time: '17:30' } } };

  it('закриття вимкнено — сповіщень про закриття немає', () => {
    const n = dueNotifications(at('2026-12-31', '13:00'), by({}), { ...NS, alerts: { ...NS.alerts, monthClose: false } }, {}, 0);
    expect(n.some((x) => x.key.startsWith('close:'))).toBe(false);
  });

  it('ввечері з нормою — без нагадування; перший день норми — «N год залоговано»', () => {
    const n = dueNotifications(at('2026-12-02', '18:00'), by({ '2026-12-02': 8 }), NS, {}, 0);
    expect(n.map((x) => x.key)).toEqual(['goal:2026-12-02']);
    expect(n[0]?.message).toBe('8 год залоговано');
  });

  it('п’ятниця з нормою, але в тижні є день з нестачею — «Тиждень закрито» немає; з «Це норм» — є', () => {
    const week = { '2026-11-30': 8, '2026-12-01': 4, '2026-12-02': 8, '2026-12-03': 8, '2026-12-04': 8 };
    const n = dueNotifications(at('2026-12-04', '18:00'), by(week), NS, {}, 0);
    expect(n.some((x) => x.key.startsWith('week:'))).toBe(false);
    const ok = { '2026-12-01': { date: '2026-12-01', reason: 'Відгул' } };
    const n2 = dueNotifications(at('2026-12-04', '18:00'), by(week), NS, ok, 0);
    expect(n2.some((x) => x.key === 'week:2026-11-30')).toBe(true);
  });

  it('день тижня взагалі без записів рахується як 0 — «Тиждень закрито» немає', () => {
    const week = { '2026-12-01': 8, '2026-12-02': 8, '2026-12-03': 8, '2026-12-04': 8 }; // понеділка немає
    const n = dueNotifications(at('2026-12-04', '18:00'), by(week), NS, {}, 0);
    expect(n.some((x) => x.key.startsWith('week:'))).toBe(false);
  });
});

describe('quickTasks / sprints / stats / settings', () => {
  it('matchIssueBySubject: без updated_on — не падає, бере свіжішу', () => {
    const list = [{ subject: 'Daily S1' }, { subject: 'daily  s1', updated_on: '2026-12-01' }];
    expect(matchIssueBySubject(list, 'Daily S1')).toBe(list[1]);
    expect(matchIssueBySubject([{ subject: 'Daily S1' }, { subject: 'Daily S1' }], 'Daily S1')).toEqual({ subject: 'Daily S1' });
  });

  it('versionsFromRedmine: версія, що не дає жодного нового спринту, пропускається', () => {
    const s = { anchorSprint: 102, anchorStart: '2026-11-10', lengthDays: 14 };
    const v = versionsFromRedmine([
      { name: 'A', due_date: '2026-12-22' },
      { name: 'B', due_date: '2026-12-22' }, // та сама дата — нових спринтів немає
      { name: 'C', due_date: '2027-01-19' },
    ], s);
    expect(v.map((x) => x.name)).toEqual(['A', 'C']);
  });

  it('групування: однакові години — за назвою', () => {
    const rows = byProject([entry('2026-12-01', 2, { project: [2, 'Б'] }), entry('2026-12-01', 2, { project: [1, 'А'] })]);
    expect(rows.map((r) => r.label)).toEqual(['А', 'Б']);
  });

  it('хітмап: вихідний з годинами — «full», без — «none»', () => {
    expect(heatLevel('2026-11-28', 3, '2026-12-02', cfg, {})).toBe('full');
    expect(heatLevel('2026-11-28', 0, '2026-12-02', cfg, {})).toBe('none');
  });

  it('migrateSettings: нескінченні числа ігноруються, невідомі ключі зберігаються', () => {
    const m = migrateSettings({ normHours: Number.POSITIVE_INFINITY, extra: 1 });
    expect(m.normHours).toBe(8);
    expect((m as unknown as Record<string, unknown>).extra).toBe(1);
  });
});

describe('redmine: помилки', () => {
  it('fetch кидає не-Error — «Немає з’єднання» без причини', async () => {
    const c = new RedmineClient('https://r.test', 'K', () => Promise.reject('offline'));
    await expect(c.currentUser()).rejects.toThrow(new NetworkError().message);
    expect(new NetworkError().message).toBe("Немає з'єднання з Redmine");
  });

  it('422 без масиву errors — ValidationError без деталей', async () => {
    const c = new RedmineClient('https://r.test', 'K', async () => json({ message: 'bad' }, 422));
    const err = await c.currentUser().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual([]);
  });

  it('anyStatus: false — без status_id', async () => {
    const f = fakeFetch({ 'GET /issues.json': () => json({ issues: [] }) });
    await new RedmineClient('https://r.test', 'K', f.fn).issues({ anyStatus: false });
    expect(f.calls[0]?.url.searchParams.has('status_id')).toBe(false);
  });
});

describe('data / storage', () => {
  it('getClient без аргументу бере налаштування зі storage; ненастроєний — без адреси', async () => {
    await saveSettings(S);
    const f = fakeFetch(redmineServer().routes);
    vi.stubGlobal('fetch', f.fn);
    await (await getClient()).currentUser();
    expect(f.calls[0]?.url.origin).toBe('https://r.test');
    await saveSettings({ ...DEFAULT_SETTINGS, url: 'https://r.test' }); // без ключа — не налаштовано
    await expect(getClient()).rejects.toBeInstanceOf(NotConfiguredError);
    expect(f.calls).toHaveLength(1);
  });

  it('відкат розбитого запису не ховає першопричину, навіть якщо DELETE теж падає', async () => {
    let n = 0;
    const srv = redmineServer();
    vi.stubGlobal('fetch', fakeFetch({
      ...srv.routes,
      'POST /time_entries.json': (c) => (++n === 2 ? json({ errors: ['Час вичерпано'] }, 422) : (srv.routes['POST /time_entries.json'] as (x: typeof c) => Response)(c)),
      'DELETE /time_entries/*': () => new Response('', { status: 500 }),
    }).fn);
    const err = await createEntries(S, { issue_id: 1, spent_on: '2026-12-02', comments: '' }, 6).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual(['Час вичерпано']);
  });

  it('markNotified: старі ключі чистяться, свіжі лишаються', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 0, 1));
    await markNotified('old');
    vi.setSystemTime(new Date(2026, 1, 25)); // +55 днів
    await markNotified('fresh');
    vi.setSystemTime(new Date(2026, 1, 26));
    await markNotified('newest');
    expect(await wasNotified('old')).toBe(false);
    expect(await wasNotified('fresh')).toBe(true);
    expect(await wasNotified('newest')).toBe(true);
  });

  it('імпорт без адреси й ключа зберігає поточні', async () => {
    await saveSettings({ ...S, userName: 'Іван' });
    await importAll({ settings: { ...DEFAULT_SETTINGS, normHours: 6 } });
    const s = await loadSettings();
    expect(s).toMatchObject({ url: 'https://r.test', apiKey: 'KEY', userName: 'Іван', normHours: 6 });
    expect(fakeBrowser.storage.local.set).toHaveBeenCalled();
  });
});
