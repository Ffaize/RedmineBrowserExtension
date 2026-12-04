/**
 * Фейковий Redmine для тестів: маршрути за методом і шляхом, журнал запитів.
 */
import { vi } from 'vitest';
import type { Issue, TimeEntry } from '../types/redmine';

export interface Call {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: unknown;
  credentials?: RequestCredentials;
}

export type Handler = (call: Call) => Response | Promise<Response>;

export const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

export function fakeFetch(routes: Record<string, Handler>) {
  const calls: Call[] = [];
  const fn = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(input);
    const method = init?.method ?? 'GET';
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined;
    const call: Call = { method, url, headers, body, credentials: init?.credentials };
    calls.push(call);
    const key = `${method} ${url.pathname}`;
    const route = routes[key] ?? Object.entries(routes).find(([k]) => k.endsWith('*') && key.startsWith(k.slice(0, -1)))?.[1];
    if (!route) return new Response('not found', { status: 404 });
    return route(call);
  });
  return { fn, calls };
}

/** Простий «сервер» з записами часу та задачами. */
export function redmineServer(opts: { entries?: TimeEntry[]; issues?: Issue[]; pageLimit?: number } = {}) {
  const entries = [...(opts.entries ?? [])];
  const issues = [...(opts.issues ?? [])];
  let nextId = 10_000;
  const routes: Record<string, Handler> = {
    'GET /users/current.json': () => json({ user: { id: 5, login: 'ivan', firstname: 'Іван', lastname: 'Петренко' } }),
    'GET /time_entries.json': ({ url }) => {
      const from = url.searchParams.get('from') ?? '0000';
      const to = url.searchParams.get('to') ?? '9999';
      const limit = Math.min(Number(url.searchParams.get('limit') ?? 25), opts.pageLimit ?? 100);
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const list = entries.filter((e) => e.spent_on >= from && e.spent_on <= to);
      return json({ time_entries: list.slice(offset, offset + limit), total_count: list.length, offset, limit });
    },
    'POST /time_entries.json': ({ body }) => {
      const te = (body as { time_entry: { issue_id?: number; project_id?: number; spent_on: string; hours: number; activity_id?: number; comments: string } }).time_entry;
      const e: TimeEntry = {
        id: nextId++, project: { id: te.project_id ?? 1, name: 'PortX' }, issue: te.issue_id ? { id: te.issue_id } : undefined,
        user: { id: 5, name: 'Іван' }, activity: { id: te.activity_id ?? 9, name: 'Development' }, hours: te.hours,
        comments: te.comments, spent_on: te.spent_on, created_on: '2026-12-02T10:00:00Z', updated_on: '2026-12-02T10:00:00Z',
      };
      entries.push(e);
      return json({ time_entry: e }, 201);
    },
    'PUT /time_entries/*': ({ url, body }) => {
      const id = Number(/\/time_entries\/(\d+)\.json/.exec(url.pathname)?.[1]);
      const i = entries.findIndex((x) => x.id === id);
      if (i < 0) return new Response('', { status: 404 });
      const p = (body as { time_entry: { spent_on?: string; hours?: number; activity_id?: number; comments?: string } }).time_entry;
      // Новий об’єкт, як після JSON-відповіді: записи, які тримає клієнт, не змінюються
      const e = { ...entries[i] as TimeEntry };
      if (p.spent_on !== undefined) e.spent_on = p.spent_on;
      if (p.hours !== undefined) e.hours = p.hours;
      if (p.comments !== undefined) e.comments = p.comments;
      if (p.activity_id !== undefined) e.activity = { id: p.activity_id, name: p.activity_id === 10 ? 'Testing' : 'Development' };
      entries[i] = e;
      return new Response(null, { status: 204 });
    },
    'DELETE /time_entries/*': ({ url }) => {
      const id = Number(/\/time_entries\/(\d+)\.json/.exec(url.pathname)?.[1]);
      const i = entries.findIndex((e) => e.id === id);
      if (i < 0) return new Response('', { status: 404 });
      entries.splice(i, 1);
      return new Response(null, { status: 204 });
    },
    'GET /enumerations/time_entry_activities.json': () => json({
      time_entry_activities: [
        { id: 9, name: 'Development', is_default: true }, { id: 10, name: 'Testing' }, { id: 11, name: 'Old', active: false },
      ],
    }),
    'GET /trackers.json': () => json({ trackers: [{ id: 1, name: 'Bug' }, { id: 7, name: 'Operational Activity' }, { id: 8, name: 'Meeting' }] }),
    'GET /issues.json': ({ url }) => {
      let list = issues;
      const subject = url.searchParams.get('subject');
      if (subject?.startsWith('~')) list = list.filter((i) => i.subject.toLowerCase().includes(subject.slice(1).toLowerCase()));
      const tracker = url.searchParams.get('tracker_id');
      if (tracker) list = list.filter((i) => String(i.tracker.id) === tracker);
      const ids = url.searchParams.get('issue_id');
      if (ids) list = list.filter((i) => ids.split(',').includes(String(i.id)));
      return json({ issues: list, total_count: list.length, offset: 0, limit: 25 });
    },
    'GET /issues/*': ({ url }) => {
      const id = Number(/\/issues\/(\d+)\.json/.exec(url.pathname)?.[1]);
      const i = issues.find((x) => x.id === id);
      return i ? json({ issue: i }) : new Response('', { status: 404 });
    },
  };
  return { routes, entries, issues };
}

export function issue(id: number, subject: string, tracker: [number, string] = [8, 'Meeting'], updated = '2026-12-02T09:00:00Z'): Issue {
  return {
    id, subject, project: { id: 1, name: 'PortX' }, tracker: { id: tracker[0], name: tracker[1] },
    status: { id: 1, name: 'New' }, updated_on: updated,
  };
}
