import { describe, expect, it } from 'vitest';
import {
  AuthError, errorMessage, ForbiddenError, NetworkError, NotConfiguredError, NotFoundError, RedmineClient, RedmineError,
  ValidationError,
} from '../lib/redmine';
import { entry } from './helpers';
import { fakeFetch, issue, json, redmineServer } from './fakeRedmine';

const make = (routes: Parameters<typeof fakeFetch>[0], url = 'https://r.test') => {
  const f = fakeFetch(routes);
  return { client: new RedmineClient(url, 'KEY', f.fn), calls: f.calls };
};

describe('RedmineClient', () => {
  it('без адреси або ключа — NotConfiguredError', () => {
    expect(() => new RedmineClient('', 'k')).toThrow(NotConfiguredError);
    expect(() => new RedmineClient('https://r.test', '')).toThrow(NotConfiguredError);
  });

  it('заголовок X-Redmine-API-Key, без cookies, кінцевий «/» прибирається', async () => {
    const { client, calls } = make(redmineServer().routes, 'https://r.test/');
    const u = await client.currentUser();
    expect(u.firstname).toBe('Іван');
    expect(calls[0]?.url.href).toBe('https://r.test/users/current.json');
    expect(calls[0]?.headers['X-Redmine-API-Key']).toBe('KEY');
    expect(calls[0]?.credentials).toBe('omit');
    expect(client.issueUrl(5)).toBe('https://r.test/issues/5');
  });

  it('записи: user_id=me, from/to, пагінація по total_count (250 записів → 3 сторінки)', async () => {
    const entries = Array.from({ length: 250 }, (_, i) => entry(`2026-11-${String((i % 28) + 1).padStart(2, '0')}`, 1));
    const { client, calls } = make(redmineServer({ entries }).routes);
    const list = await client.timeEntries('2026-11-01', '2026-11-30');
    expect(list).toHaveLength(250);
    expect(new Set(list.map((e) => e.id)).size).toBe(250);
    expect(calls).toHaveLength(3);
    const q = calls[0]?.url.searchParams;
    expect(q?.get('user_id')).toBe('me');
    expect(q?.get('from')).toBe('2026-11-01');
    expect(q?.get('to')).toBe('2026-11-30');
    expect(q?.get('limit')).toBe('100');
    expect(calls.map((c) => c.url.searchParams.get('offset'))).toEqual(['0', '100', '200']);
  });

  it('пагінація працює, якщо сервер віддає менше за limit (обмеження 25)', async () => {
    const entries = Array.from({ length: 60 }, () => entry('2026-11-02', 1));
    const { client, calls } = make(redmineServer({ entries, pageLimit: 25 }).routes);
    expect(await client.timeEntries('2026-11-01', '2026-11-30')).toHaveLength(60);
    expect(calls).toHaveLength(3);
  });

  it('порожній результат — один запит', async () => {
    const { client, calls } = make(redmineServer().routes);
    expect(await client.timeEntries('2026-11-01', '2026-11-30')).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it.each([
    [401, AuthError, 'Невірний API-ключ'],
    [403, ForbiddenError, 'Немає доступу або REST API вимкнено'],
    [404, NotFoundError, '(404)'],
  ])('HTTP %i → типізована помилка', async (status, Cls, text) => {
    const { client } = make({ 'GET /users/current.json': () => new Response('', { status }) });
    const err = await client.currentUser().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Cls);
    expect(errorMessage(err)).toContain(text);
  });

  it('мережа недоступна → NetworkError', async () => {
    const client = new RedmineClient('https://r.test', 'K', async () => { throw new TypeError('Failed to fetch'); });
    const err = await client.currentUser().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NetworkError);
    expect((err as RedmineError).kind).toBe('network');
  });

  it('422 → текст помилки Redmine', async () => {
    const { client } = make({ 'POST /time_entries.json': () => json({ errors: ['Дата закрита', 'Активність не може бути порожньою'] }, 422) });
    const err = await client.createTimeEntry({ issue_id: 1, spent_on: '2026-12-01', hours: 1, comments: '' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(errorMessage(err)).toBe('Дата закрита; Активність не може бути порожньою');
  });

  it('422 без тіла — зрозуміле повідомлення', async () => {
    const { client } = make({ 'POST /time_entries.json': () => new Response('', { status: 422 }) });
    expect(errorMessage(await client.createTimeEntry({ spent_on: '2026-12-01', hours: 1, comments: '' }).catch((e: unknown) => e)))
      .toBe('Redmine відхилив запис');
  });

  it('500 → http-помилка зі статусом', async () => {
    const { client } = make({ 'GET /users/current.json': () => new Response('boom', { status: 500 }) });
    const err = (await client.currentUser().catch((e: unknown) => e)) as RedmineError;
    expect(err.kind).toBe('http');
    expect(err.status).toBe(500);
  });

  it('HTML замість JSON (невірна адреса / сторінка входу) → зрозуміла помилка', async () => {
    const { client } = make({ 'GET /users/current.json': () => new Response('<html>login</html>', { status: 200 }) });
    expect(errorMessage(await client.currentUser().catch((e: unknown) => e))).toContain('не JSON');
  });

  it('створення запису: POST {time_entry}, JSON', async () => {
    const { client, calls } = make(redmineServer().routes);
    const e = await client.createTimeEntry({ issue_id: 7, spent_on: '2026-12-01', hours: 1.5, activity_id: 9, comments: 'x' });
    expect(e.hours).toBe(1.5);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.headers['Content-Type']).toBe('application/json');
    expect(calls[0]?.body).toEqual({ time_entry: { issue_id: 7, spent_on: '2026-12-01', hours: 1.5, activity_id: 9, comments: 'x' } });
  });

  it('видалення: 204 і 200 з порожнім тілом — успіх', async () => {
    const s = redmineServer();
    const { client } = make(s.routes);
    const e = await client.createTimeEntry({ issue_id: 7, spent_on: '2026-12-01', hours: 1, comments: '' });
    await expect(client.deleteTimeEntry(e.id)).resolves.toBeUndefined();
    expect(s.entries).toHaveLength(0);
    const { client: c2 } = make({ 'DELETE /time_entries/1.json': () => new Response('', { status: 200 }) });
    await expect(c2.deleteTimeEntry(1)).resolves.toBeUndefined();
  });

  it('активності: неактивні відкидаються', async () => {
    const { client } = make(redmineServer().routes);
    expect((await client.activities()).map((a) => a.name)).toEqual(['Development', 'Testing']);
  });

  it('пошук задач: subject=~, будь-який статус, сортування, фільтри', async () => {
    const { client, calls } = make(redmineServer({ issues: [issue(1, 'Internal Meetings S103')] }).routes);
    await client.issues({ subjectContains: 'Meetings S103', trackerId: 8, projectId: 'portx', updatedFrom: '2026-12-02', assignedToMe: true, authorMe: true, ids: [1, 2] });
    const q = calls[0]?.url.searchParams;
    expect(q?.get('subject')).toBe('~Meetings S103');
    expect(q?.get('status_id')).toBe('*');
    expect(q?.get('sort')).toBe('updated_on:desc');
    expect(q?.get('tracker_id')).toBe('8');
    expect(q?.get('project_id')).toBe('portx');
    expect(q?.get('updated_on')).toBe('>=2026-12-02');
    expect(q?.get('assigned_to_id')).toBe('me');
    expect(q?.get('author_id')).toBe('me');
    expect(q?.get('issue_id')).toBe('1,2');
  });

  it('ліміт задач не більше 100', async () => {
    const { client, calls } = make(redmineServer().routes);
    await client.issues({ limit: 500 });
    expect(calls[0]?.url.searchParams.get('limit')).toBe('100');
  });

  it('задача за id: 404 → «Задачу #N не знайдено»', async () => {
    const { client } = make(redmineServer().routes);
    expect(errorMessage(await client.issue(42).catch((e: unknown) => e))).toBe('Задачу #42 не знайдено (404)');
  });

  it('версії проєкту: id екранується', async () => {
    const { client, calls } = make({ 'GET /projects/*': () => json({ versions: [{ id: 1, name: '3.9.96', status: 'open', due_date: '2026-12-22', project: { id: 1, name: 'P' } }] }) });
    expect(await client.projectVersions('my proj')).toHaveLength(1);
    expect(calls[0]?.url.pathname).toBe('/projects/my%20proj/versions.json');
  });

  it('errorMessage для довільних значень', () => {
    expect(errorMessage(new Error('x'))).toBe('x');
    expect(errorMessage('рядок')).toBe('Невідома помилка');
  });
});
