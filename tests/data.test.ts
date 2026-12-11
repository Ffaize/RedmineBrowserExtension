import { describe, expect, it, vi } from 'vitest';
import {
  createEntries, deleteEntries, getActivities, getEntries, getIssuesByIds, getRecentEntries, getUpdatedSince, getVersions,
  recentRange, resolveQuickIssue, searchIssues, updateEntries, updateEntry,
} from '../lib/data';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { ruleVersions } from '../lib/sprints';
import { NotConfiguredError, ValidationError } from '../lib/redmine';
import { entry } from './helpers';
import { fakeFetch, issue, json, redmineServer, type Handler } from './fakeRedmine';

const S: Settings = { ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'KEY' };

function setup(routes: Record<string, Handler>) {
  const f = fakeFetch(routes);
  vi.stubGlobal('fetch', f.fn);
  return f;
}

const count = (calls: { method: string; url: URL }[], m: string, path: string): number =>
  calls.filter((c) => c.method === m && c.url.pathname === path).length;

describe('data: кеш записів (SPEC §3: TTL 5 хв, «Оновити» ігнорує кеш)', () => {
  it('другий запит у межах TTL — без мережі; force — з мережею', async () => {
    const f = setup(redmineServer({ entries: [entry('2026-12-01', 2)] }).routes);
    expect(await getEntries(S, '2026-12-01', '2026-12-31')).toHaveLength(1);
    expect(await getEntries(S, '2026-12-01', '2026-12-31')).toHaveLength(1);
    expect(count(f.calls, 'GET', '/time_entries.json')).toBe(1);
    await getEntries(S, '2026-12-01', '2026-12-31', true);
    expect(count(f.calls, 'GET', '/time_entries.json')).toBe(2);
  });

  it('після 5 хв дані перезавантажуються', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 2, 10, 0));
    const f = setup(redmineServer().routes);
    await getEntries(S, '2026-12-01', '2026-12-31');
    vi.setSystemTime(new Date(2026, 11, 2, 10, 6));
    await getEntries(S, '2026-12-01', '2026-12-31');
    expect(count(f.calls, 'GET', '/time_entries.json')).toBe(2);
  });

  it('кеш 0 хв — кожен раз з мережі', async () => {
    const f = setup(redmineServer().routes);
    const s0 = { ...S, data: { cacheMinutes: 0 } };
    await getEntries(s0, '2026-12-01', '2026-12-31');
    await getEntries(s0, '2026-12-01', '2026-12-31');
    expect(count(f.calls, 'GET', '/time_entries.json')).toBe(2);
  });

  it('не налаштовано → NotConfiguredError', async () => {
    await expect(getEntries(DEFAULT_SETTINGS, '2026-12-01', '2026-12-31')).rejects.toBeInstanceOf(NotConfiguredError);
  });

  it('нещодавні: від початку попереднього місяця, але не менше 45 днів', () => {
    expect(recentRange('2026-12-02')).toEqual({ from: '2026-10-18', to: '2026-12-02' });
    expect(recentRange('2026-12-31')).toEqual({ from: '2026-11-01', to: '2026-12-31' });
  });

  it('getRecentEntries бере діапазон від сьогодні', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 2, 10, 0));
    const f = setup(redmineServer().routes);
    await getRecentEntries(S);
    expect(f.calls[0]?.url.searchParams.get('from')).toBe('2026-10-18');
    expect(f.calls[0]?.url.searchParams.get('to')).toBe('2026-12-02');
  });
});

describe('data: створення записів', () => {
  it('6 год → два записи 4 + 2; кеш скидається', async () => {
    const srv = redmineServer();
    const f = setup(srv.routes);
    await getEntries(S, '2026-12-01', '2026-12-31');
    const created = await createEntries(S, { issue_id: 7, spent_on: '2026-12-02', activity_id: 9, comments: 'x' }, 6);
    expect(created.map((e) => e.hours)).toEqual([4, 2]);
    expect(f.calls.filter((c) => c.method === 'POST').map((c) => (c.body as { time_entry: { hours: number } }).time_entry.hours)).toEqual([4, 2]);
    expect(await getEntries(S, '2026-12-01', '2026-12-31')).toHaveLength(2);
    expect(count(f.calls, 'GET', '/time_entries.json')).toBe(2);
  });

  it('якщо Redmine відхилив другу частину — перша видаляється (без «половини» запису)', async () => {
    const srv = redmineServer();
    let posts = 0;
    const post = srv.routes['POST /time_entries.json'] as Handler;
    setup({ ...srv.routes, 'POST /time_entries.json': (c) => (++posts === 2 ? json({ errors: ['Ліміт'] }, 422) : post(c)) });
    await expect(createEntries(S, { issue_id: 7, spent_on: '2026-12-02', comments: '' }, 6)).rejects.toBeInstanceOf(ValidationError);
    expect(srv.entries).toHaveLength(0);
  });

  it('0 год — нічого не створюється', async () => {
    const f = setup(redmineServer().routes);
    expect(await createEntries(S, { issue_id: 7, spent_on: '2026-12-02', comments: '' }, 0)).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });

  it('зміна запису: PUT лише переданих полів і скидання кешу (і при помилці)', async () => {
    const e = entry('2026-12-02', 2, { issue: 7 });
    const srv = redmineServer({ entries: [e] });
    const f = setup(srv.routes);
    await getEntries(S, '2026-12-01', '2026-12-31');
    await updateEntry(S, e.id, { hours: 3, comments: 'x' });
    const put = f.calls.find((c) => c.method === 'PUT');
    expect(put?.url.pathname).toBe(`/time_entries/${e.id}.json`);
    expect(put?.body).toEqual({ time_entry: { hours: 3, comments: 'x' } });
    expect((await getEntries(S, '2026-12-01', '2026-12-31'))[0]).toMatchObject({ hours: 3, comments: 'x' });
    expect(count(f.calls, 'GET', '/time_entries.json')).toBe(2);

    await expect(updateEntry(S, 12345, { hours: 1 })).rejects.toThrow(/Запис/);
    await getEntries(S, '2026-12-01', '2026-12-31');
    expect(count(f.calls, 'GET', '/time_entries.json')).toBe(3);
  });

  it('видалення (Скасувати) прибирає записи і скидає кеш', async () => {
    const srv = redmineServer();
    setup(srv.routes);
    const created = await createEntries(S, { issue_id: 7, spent_on: '2026-12-02', comments: '' }, 5);
    expect(srv.entries).toHaveLength(2);
    await deleteEntries(S, created.map((e) => e.id));
    expect(srv.entries).toHaveLength(0);
  });
});

describe('data: задачі', () => {
  const issues = [
    issue(58451, 'Internal Meetings S103'), issue(58450, 'Internal Meetings S1030'), issue(58452, 'Retrospective S102'),
    issue(58460, 'Air raid alert S103', [7, 'Operational Activity']),
  ];

  it('пошук за номером: «58451» і «#58451»; неіснуючий — порожньо', async () => {
    setup(redmineServer({ issues }).routes);
    expect((await searchIssues(S, '58451')).map((i) => i.id)).toEqual([58451]);
    expect((await searchIssues(S, '#58451')).map((i) => i.id)).toEqual([58451]);
    expect(await searchIssues(S, '999')).toEqual([]);
    expect(await searchIssues(S, '   ')).toEqual([]);
  });

  it('пошук за назвою', async () => {
    setup(redmineServer({ issues }).routes);
    expect((await searchIssues(S, 'retro')).map((i) => i.id)).toEqual([58452]);
  });

  it('шаблон: точна тема, а не схожа (S103 ≠ S1030)', async () => {
    setup(redmineServer({ issues }).routes);
    expect((await resolveQuickIssue(S, 'Internal Meetings S103', '', ''))?.id).toBe(58451);
  });

  it('шаблон: якщо Redmine ігнорує subject=~ — вибірка за трекером і фільтр на клієнті (SPEC §13)', async () => {
    const srv = redmineServer({ issues });
    const base = srv.routes['GET /issues.json'] as Handler;
    // сервер, що ігнорує subject: повертає лише перші 1 задачу на будь-який запит з subject
    setup({
      ...srv.routes,
      'GET /issues.json': (c) => (c.url.searchParams.has('subject') ? json({ issues: [], total_count: 0, offset: 0, limit: 25 }) : base(c)),
    });
    expect((await resolveQuickIssue(S, 'Air raid alert S103', 'Operational Activity', ''))?.id).toBe(58460);
  });

  it('шаблон: не знайдено → null і результат кешується на день', async () => {
    const f = setup(redmineServer({ issues }).routes);
    expect(await resolveQuickIssue(S, 'Grooming S103', '', '')).toBeNull();
    expect(await resolveQuickIssue(S, 'Grooming S103', '', '')).toBeNull();
    expect(count(f.calls, 'GET', '/issues.json')).toBe(1);
  });

  it('оновлені сьогодні: мої + створені мною, без дублів', async () => {
    const a = issue(1, 'A', undefined, '2026-12-02T08:00:00Z');
    const b = issue(2, 'B', undefined, '2026-12-02T09:00:00Z');
    setup({
      'GET /issues.json': (c) => json({ issues: c.url.searchParams.get('assigned_to_id') === 'me' ? [a, b] : [b], total_count: 2, offset: 0, limit: 50 }),
    });
    expect((await getUpdatedSince(S)).map((i) => i.id)).toEqual([2, 1]);
  });

  it('задачі за id: порожній список — без запиту', async () => {
    const f = setup(redmineServer({ issues }).routes);
    expect(await getIssuesByIds(S, [])).toEqual([]);
    expect(f.calls).toHaveLength(0);
    expect((await getIssuesByIds(S, [58452, 58451])).map((i) => i.id).sort()).toEqual([58451, 58452]);
  });

  it('активності кешуються', async () => {
    const f = setup(redmineServer().routes);
    await getActivities(S);
    await getActivities(S);
    expect(count(f.calls, 'GET', '/enumerations/time_entry_activities.json')).toBe(1);
  });
});

describe('data: версії', () => {
  it('ручне джерело — версії з налаштувань', async () => {
    expect(await getVersions(S)).toEqual(ruleVersions(S.sprints.versionRule));
  });

  it('з Redmine — за due_date; помилка → ручні', async () => {
    const s: Settings = { ...S, sprints: { ...S.sprints, source: 'redmine', redmineProject: 'portx' } };
    setup({ 'GET /projects/portx/versions.json': () => json({ versions: [
      { id: 1, name: '3.9.96', status: 'open', due_date: '2026-12-22', project: { id: 1, name: 'P' } },
      { id: 2, name: '3.9.97', status: 'open', due_date: '2027-02-02', project: { id: 1, name: 'P' } },
    ] }) });
    expect((await getVersions(s)).map((v) => [v.name, v.firstSprint, v.lastSprint])).toEqual([['3.9.96', 104, 104], ['3.9.97', 105, 107]]);
    setup({});
    expect(await getVersions(s, true)).toEqual(ruleVersions(S.sprints.versionRule));
  });
});

describe('data: масова зміна записів', () => {
  it('усі записи отримують однаковий patch; кеш записів скидається', async () => {
    const list = [entry('2026-12-01', 2), entry('2026-12-01', 1)];
    const srv = redmineServer({ entries: list });
    const f = setup(srv.routes);
    await getEntries(S, '2026-12-01', '2026-12-31');
    await updateEntries(S, list, { spent_on: '2026-12-02' });
    expect(srv.entries.map((e) => e.spent_on)).toEqual(['2026-12-02', '2026-12-02']);
    await getEntries(S, '2026-12-01', '2026-12-31');
    expect(count(f.calls, 'GET', '/time_entries.json')).toBe(2);
  });

  it('збій посередині — змінені повертаються; збій відкату не ховає першу помилку', async () => {
    const list = [entry('2026-12-01', 2, { comments: 'a' }), entry('2026-12-01', 1, { comments: 'b' }), entry('2026-12-01', 1)];
    const srv = redmineServer({ entries: list });
    const base = srv.routes['PUT /time_entries/*'] as Handler;
    let puts = 0;
    setup({
      ...srv.routes,
      // 1-й і 2-й — ок, 3-й — 422, відкат 1-го — ок, відкат 2-го — збій мережі
      'PUT /time_entries/*': (c) => {
        puts++;
        if (puts === 3) return json({ errors: ['Дата закрита'] }, 422);
        if (puts === 5) throw new TypeError('offline');
        return base(c);
      },
    });
    await expect(updateEntries(S, list, { comments: 'x' })).rejects.toBeInstanceOf(ValidationError);
    expect(puts).toBe(5);
    expect(srv.entries.map((e) => e.comments)).toEqual(['a', 'x', '']);
  });
});
