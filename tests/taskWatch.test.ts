import { describe, expect, it, vi } from 'vitest';
import background from '../entrypoints/background';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { loadPopupTab, loadTaskWatch, saveSettings } from '../lib/storage';
import { checkTasks, inWatchHours, notifiedIssue } from '../lib/taskWatch';
import type { Issue, IssueRelation, Journal } from '../types/redmine';
import { fakeBrowser } from './fakeBrowser';
import { fakeFetch, redmineServer, type Handler } from './fakeRedmine';
import { ME, STATUSES, myIssue, tasksServer } from './fakeTasks';

const S: Settings = { ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'KEY', setupDone: true };
const VLAD = { id: 7, name: 'Vlad Gorshkov' };
/** Середа 2 грудня 2026, 11:00 і далі по 20 хв. */
const T0 = new Date(2026, 11, 2, 11, 0);
const later = (n = 1): Date => new Date(T0.getTime() + n * 20 * 60_000);
const iso = (d: Date): string => d.toISOString().replace('.000', '');
const during = iso(new Date(T0.getTime() + 5 * 60_000));

let journalId = 0;
const journal = (user: { id: number; name: string }, extra: Partial<Journal> = {}, at = during): Journal =>
  ({ id: ++journalId, user, created_on: at, notes: '', details: [], ...extra });
const attr = (name: string, old_value: number | null, new_value: number): Journal['details'][number] =>
  ({ property: 'attr', name, old_value: old_value === null ? null : String(old_value), new_value: String(new_value) });

/** Змінити задачу «на сервері» разом з історією. */
function change(i: Issue, patch: Partial<Issue>, ...journals: Journal[]): void {
  Object.assign(i, patch, { updated_on: journals.at(-1)?.created_on ?? during, journals: [...(i.journals ?? []), ...journals] });
}
const status = (id: number) => STATUSES.find((s) => s.id === id) as { id: number; name: string };
const setStatus = (i: Issue, to: number, by: { id: number; name: string }, notes = '', at = during): void =>
  change(i, { status: status(to) }, journal(by, { notes, details: [attr('status_id', i.status.id, to)] }, at));

function server(issues: Issue[], extra: Record<string, Handler> = {}) {
  const srv = tasksServer({ issues });
  const f = fakeFetch({ ...srv.routes, ...extra });
  vi.stubGlobal('fetch', f.fn);
  return { issues: srv.issues, calls: f.calls };
}
/** Знімок о 11:00 → зміни → перевірка через 20 хв. */
async function after(issues: Issue[], act: (get: (id: number) => Issue, list: Issue[]) => void, s = S) {
  const srv = server(issues);
  expect(await checkTasks(s, T0)).toEqual([]);
  act((id) => srv.issues.find((i) => i.id === id) as Issue, srv.issues);
  return checkTasks(s, later());
}
const only = (patch: Partial<Settings['alerts']['tasks']>): Settings =>
  ({ ...S, alerts: { ...S.alerts, tasks: { ...S.alerts.tasks, assigned: false, status: false, comments: false, unblocked: false, ...patch } } });
const texts = (list: { title: string; message: string }[]): string[][] => list.map((n) => [n.title, n.message]);

describe('таски: нова на мені', () => {
  it('призначив інший — сповіщення з автором; я сам — ні', async () => {
    const res = await after([myIssue(1, 'Стара', 3)], (_, list) => {
      const [a, b] = [myIssue(2, 'Від Влада', 1), myIssue(3, 'Взяв сам', 1)];
      change(a, {}, journal(VLAD, { details: [attr('assigned_to_id', null, 5)] }));
      change(b, {}, journal(ME, { details: [attr('assigned_to_id', 7, 5)] }));
      list.push(a, b);
    });
    expect(texts(res)).toEqual([['На тебе призначили #2', 'Від Влада · Vlad Gorshkov']]);
    expect(notifiedIssue(res[0]!.key)).toBe(2);
  });

  it('створили одразу на мене — автор задачі; створив я — ні; автора не видно — без імені', async () => {
    const make = (id: number, author?: { id: number; name: string }): Issue => ({ ...myIssue(id, `T${id}`, 1), created_on: during, author });
    const res = await after([], (_, list) => { list.push(make(2, VLAD), make(3, ME), make(4)); });
    expect(texts(res)).toEqual([['На тебе призначили #2', 'T2 · Vlad Gorshkov'], ['На тебе призначили #4', 'T4']]);
  });

  it('перевідкрили мою стару — це зміна статусу, а не призначення', async () => {
    const old = { ...myIssue(2, 'Перевідкрита', 6), created_on: '2026-01-01T00:00:00Z', author: VLAD };
    expect(texts(await after([old], (get) => setStatus(get(2), 3, VLAD)))).toEqual([['#2: Closed → In Progress', 'Перевідкрита · Vlad Gorshkov']]);
  });

  it('перевідкрили, а старий статус невідомий', async () => {
    const res = await after([{ ...myIssue(2, 'X', 6) }], (get) =>
      change(get(2), { status: status(3) }, journal(VLAD, { details: [attr('status_id', 99, 3)] })));
    expect(res[0]?.title).toBe('#2: … → In Progress');
  });
});

describe('таски: статус і коментарі', () => {
  it('повернули з рев’ю з коментарем — одне сповіщення', async () => {
    const res = await after([myIssue(1, 'Звіт', 4)], (get) => setStatus(get(1), 3, VLAD, 'Поправ\n\n  відступи'));
    expect(texts(res)).toEqual([['#1: Code Review → In Progress', 'Звіт · Vlad Gorshkov\nVlad Gorshkov: Поправ відступи']]);
  });

  it('закрив інший — сповіщення; закрив я, забрали в мене — ні', async () => {
    const res = await after([myIssue(1, 'Чужими руками', 3), myIssue(2, 'Сам', 3), myIssue(3, 'Забрали', 3)], (get) => {
      setStatus(get(1), 6, VLAD);
      setStatus(get(2), 6, ME);
      change(get(3), { assigned_to: VLAD, status: status(6) }, journal(VLAD, { details: [attr('status_id', 3, 6)] }));
    });
    expect(texts(res)).toEqual([['#1: In Progress → Closed', 'Чужими руками · Vlad Gorshkov']]);
  });

  it('мої зміни, повернення в той самий статус і зміни без історії — тиша', async () => {
    const res = await after([myIssue(1, 'A', 3), myIssue(2, 'B', 3), myIssue(3, 'C', 3)], (get) => {
      setStatus(get(1), 4, ME, 'мій коментар');
      setStatus(get(2), 4, VLAD);
      setStatus(get(2), 3, VLAD);
      get(3).updated_on = during;
    });
    expect(res).toEqual([]);
  });

  it('коментарі: один, кілька (показуємо останній), довгий обрізається, старі не рахуються', async () => {
    const res = await after([
      { ...myIssue(1, 'Один', 3), journals: [journal(VLAD, { notes: 'старий' }, '2026-11-01T00:00:00Z')] }, myIssue(2, 'Два', 3), myIssue(3, 'Довгий', 3),
    ], (get) => {
      change(get(1), {}, journal(VLAD, { notes: 'глянь' }));
      change(get(2), {}, journal(VLAD, { notes: 'раз' }), journal(ME, { notes: 'моє' }), journal(VLAD, { notes: 'два' }), journal(VLAD, { notes: null }));
      change(get(3), {}, journal(VLAD, { notes: 'я'.repeat(200) }));
    });
    expect(texts(res)).toEqual([
      ['#1: новий коментар', 'Один\nVlad Gorshkov: глянь'], ['#2: нових коментарів — 2', 'Два\nVlad Gorshkov: два'],
      ['#3: новий коментар', `Довгий\nVlad Gorshkov: ${'я'.repeat(140)}…`],
    ]);
  });

  it('те саме двічі не приходить, навіть якщо коментар з’явився між списком та історією', async () => {
    const srv = server([myIssue(1, 'A', 3)]);
    await checkTasks(S, T0);
    const i = srv.issues[0] as Issue;
    change(i, {}, journal(VLAD, { notes: 'перший' }));
    const second = journal(VLAD, { notes: 'другий' }, iso(new Date(T0.getTime() + 6 * 60_000)));
    const base = tasksServer({ issues: srv.issues }).routes['GET /issues/*'] as Handler;
    const mid = server(srv.issues, { 'GET /issues/*': (c) => { if (!i.journals?.includes(second)) change(i, {}, second); return base(c); } });
    expect(texts(await checkTasks(S, later()))[0]?.[0]).toBe('#1: нових коментарів — 2');
    expect(await checkTasks(S, later(2))).toEqual([]);
    expect(mid.calls.length).toBeGreaterThan(0);
  });
});

describe('таски: розблоковано', () => {
  const rel = (id: number, from: number): IssueRelation => ({ id, issue_id: from, issue_to_id: 1, relation_type: 'blocks' });
  const [a, b] = [rel(1, 10), rel(2, 11)];
  const make = (): Issue[] => [
    { ...myIssue(1, 'Чекає', 3), relations: [a, b] },
    { ...myIssue(10, 'Блокер A', 3, undefined, undefined, VLAD), relations: [a] }, { ...myIssue(11, 'Блокер B', 3, undefined, undefined, VLAD), relations: [b] },
  ];

  it('лише коли закрили останній відкритий', async () => {
    const srv = server(make());
    const get = (id: number): Issue => srv.issues.find((i) => i.id === id) as Issue;
    await checkTasks(S, T0);
    setStatus(get(10), 6, VLAD);
    expect(await checkTasks(S, later())).toEqual([]);
    setStatus(get(11), 6, VLAD, '', iso(later()));
    expect(texts(await checkTasks(S, later(2)))).toEqual([['#1 розблоковано — можна братися', 'Чекає']]);
    expect(await checkTasks(S, later(3))).toEqual([]);
  });

  it('блокер закрив я сам або зв’язок просто прибрали — тиша', async () => {
    expect(await after(make(), (get) => { setStatus(get(10), 6, ME); setStatus(get(11), 6, ME); })).toEqual([]);
    vi.useRealTimers();
    await fakeBrowser.storage.local.remove('taskWatch');
    expect(await after(make(), (get) => { get(1).relations = []; })).toEqual([]);
  });
});

describe('таски: коли й скільки', () => {
  it.each([
    ['ср 08:59', new Date(2026, 11, 2, 8, 59), false], ['ср 09:00', new Date(2026, 11, 2, 9, 0), true],
    ['ср 17:59', new Date(2026, 11, 2, 17, 59), true], ['ср 18:00', new Date(2026, 11, 2, 18, 0), false], ['сб 11:00', new Date(2026, 11, 5, 11, 0), false],
  ])('%s → %s', (_, now, ok) => expect(inWatchHours(S, now)).toBe(ok));

  it('«з» пізніше за «до» — через північ', () => {
    const night = only({ from: '20:00', to: '04:00' });
    expect([3, 12, 21].map((h) => inWatchHours(night, new Date(2026, 11, 2, h, 0)))).toEqual([true, false, true]);
  });

  it('частіше за оновлення й поза годинами — без запитів; вечірнє приходить зранку', async () => {
    const srv = server([myIssue(1, 'A', 3)]);
    await checkTasks(S, T0);
    const n = srv.calls.length;
    await checkTasks(S, new Date(T0.getTime() + 14 * 60_000));
    setStatus(srv.issues[0] as Issue, 4, VLAD, '', iso(new Date(2026, 11, 2, 20, 0)));
    expect(await checkTasks(S, new Date(2026, 11, 2, 21, 0))).toEqual([]);
    expect(srv.calls).toHaveLength(n);
    expect(await checkTasks(S, new Date(2026, 11, 3, 9, 1))).toHaveLength(1);
  });

  it('понад 3 події — одне зведене, понад 4 рядки — з «…»', async () => {
    const run = async (n: number) => {
      await fakeBrowser.storage.local.remove('taskWatch');
      return after(Array.from({ length: n }, (_, i) => myIssue(i + 1, `T${i + 1}`, 3)), (_, list) => list.forEach((i) => setStatus(i, 4, VLAD)));
    };
    expect(await run(3)).toHaveLength(3);
    const four = await run(4);
    expect(four).toHaveLength(1);
    expect(four[0]).toMatchObject({ title: 'Змін у тасках: 4' });
    expect(four[0]?.message.split('\n')).toHaveLength(4);
    expect(notifiedIssue(four[0]!.key)).toBeNull();
    expect((await run(6))[0]?.message.split('\n').at(-1)).toBe('…');
  });

  it('кожна подія вимикається окремо', async () => {
    const act = (get: (id: number) => Issue, list: Issue[]): void => {
      setStatus(get(1), 4, VLAD, 'текст');
      const fresh = myIssue(2, 'Нова', 1);
      change(fresh, {}, journal(VLAD, { details: [attr('assigned_to_id', null, 5)] }));
      list.push(fresh);
    };
    const titles = async (s: Settings): Promise<string[]> => {
      await fakeBrowser.storage.local.remove('taskWatch');
      return (await after([myIssue(1, 'A', 3)], act, s)).map((n) => n.title);
    };
    expect(await titles(only({ assigned: true }))).toEqual(['На тебе призначили #2']);
    expect(await titles(only({ status: true }))).toEqual(['#1: In Progress → Code Review']);
    expect(await titles(only({ comments: true }))).toEqual(['#1: новий коментар']);
    expect(await titles(only({ unblocked: true }))).toEqual([]);
  });

  it('усе вимкнено — без запитів, знімок прибрано: після вмикання старе не сиплеться', async () => {
    const srv = server([myIssue(1, 'A', 3)]);
    await checkTasks(S, T0);
    const n = srv.calls.length;
    await checkTasks(only({}), later());
    expect(srv.calls).toHaveLength(n);
    expect(await loadTaskWatch()).toBeNull();
    setStatus(srv.issues[0] as Issue, 4, VLAD);
    expect(await checkTasks(S, later(2))).toEqual([]);
  });

  it('інший Redmine — новий знімок без сповіщень', async () => {
    const srv = server([myIssue(1, 'A', 3)]);
    await checkTasks(S, T0);
    setStatus(srv.issues[0] as Issue, 4, VLAD);
    expect(await checkTasks({ ...S, url: 'https://other.test' }, later())).toEqual([]);
  });

  it('збій — подія не губиться', async () => {
    const issues = [myIssue(1, 'A', 3)];
    server(issues);
    await checkTasks(S, T0);
    setStatus(issues[0] as Issue, 4, VLAD);
    server(issues, { 'GET /issues/*': () => new Response('', { status: 500 }) });
    await expect(checkTasks(S, later())).rejects.toThrow();
    server(issues);
    expect(await checkTasks(S, later(2))).toHaveLength(1);
  });
});

describe('таски: фон', () => {
  const taskNotes = (): string[] => fakeBrowser.notifications.create.mock.calls.map((c) => c[0]).filter((k) => k.startsWith('task'));

  it('alarm перевіряє й показує; збій не ламає наступну перевірку', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    await saveSettings(S);
    const issues = [myIssue(1, 'A', 3)];
    const time = redmineServer().routes['GET /time_entries.json'] as Handler;
    server(issues, { 'GET /time_entries.json': time });
    background.main();
    await vi.waitFor(async () => expect(await loadTaskWatch()).not.toBeNull());
    setStatus(issues[0] as Issue, 4, VLAD);

    vi.setSystemTime(later());
    let failed = 0;
    server(issues, { 'GET /time_entries.json': time, 'GET /issues/*': () => { failed++; return new Response('', { status: 500 }); } });
    fakeBrowser.alarms.onAlarm.fire({ name: 'check' });
    fakeBrowser.alarms.onAlarm.fire({ name: 'check' }); // друга, поки йде перша, — пропускається
    await vi.waitFor(() => expect(failed).toBe(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(taskNotes()).toEqual([]);

    server(issues, { 'GET /time_entries.json': time });
    fakeBrowser.alarms.onAlarm.fire({ name: 'check' });
    await vi.waitFor(() => expect(taskNotes()).toEqual([expect.stringMatching(/^task:1:status:\d+$/)]));
  });

  it('клік: одна задача — у Redmine, зведене — popup на «Тасках»', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 5, 11, 0));
    await saveSettings(S);
    server([]);
    background.main();
    fakeBrowser.notifications.onClicked.fire('task:42:status:1');
    await vi.waitFor(() => expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: 'https://r.test/issues/42' }));
    fakeBrowser.notifications.onClicked.fire('tasks:1');
    await vi.waitFor(() => expect(fakeBrowser.action.openPopup).toHaveBeenCalled());
    expect(await loadPopupTab()).toBe('tasks');
  });
});
