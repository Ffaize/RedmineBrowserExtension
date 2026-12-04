/** Фейкові маршрути для тасок: Redmine (задачі, статуси, учасники, PUT) + GitLab (MR). */
import type { Issue } from '../types/redmine';
import { json, type Call, type Handler } from './fakeRedmine';

export const STATUSES = [
  { id: 1, name: 'New' }, { id: 2, name: 'To Do' }, { id: 3, name: 'In Progress' },
  { id: 4, name: 'Code Review' }, { id: 5, name: 'Ready for testing' }, { id: 6, name: 'Closed', is_closed: true },
];

export const CUSTOM = (): NonNullable<Issue['custom_fields']> => [
  { id: 11, name: 'Reviewer', value: '' },
  { id: 12, name: 'Developer', value: '' },
  { id: 13, name: 'PR||MR', value: '' },
  { id: 14, name: 'Server version', value: '' },
  { id: 15, name: 'Parcel locker version', value: '' },
];

export const ME = { id: 5, name: 'Іван Петренко' };
export const TEAM = { id: 40, name: 'Developers' };

export function myIssue(id: number, subject: string, status: number, project: [number, string] = [1, 'PortX'], updated = '2026-12-01T10:00:00Z', assignee = ME): Issue {
  return {
    id, subject, project: { id: project[0], name: project[1] }, tracker: { id: 2, name: 'Feature' },
    status: STATUSES.find((s) => s.id === status) as { id: number; name: string }, updated_on: updated, custom_fields: CUSTOM(),
    assigned_to: assignee,
  };
}

export interface MR { iid: number; title: string; source_branch: string; web_url: string; project_id?: number; user_notes_count?: number }

export interface Note { id: number; created_at: string; system: boolean; author: { username: string }; resolvable?: boolean; resolved?: boolean }

/** Коментар у MR: від кого, коли; system — службовий. */
export const note = (id: number, who: string, at: string, extra: Partial<Note> = {}): Note =>
  ({ id, created_at: at, system: false, author: { username: who }, ...extra });

export function tasksServer(opts: { issues?: Issue[]; mrs?: MR[]; notes?: Record<number, Note[]>; pageLimit?: number } = {}) {
  const issues = [...(opts.issues ?? [])];
  const mrs = opts.mrs ?? [];
  const puts: { id: number; body: unknown }[] = [];
  const routes: Record<string, Handler> = {
    'GET /users/current.json': () => json({ user: { id: 5, login: 'ivan', firstname: 'Іван', lastname: 'Петренко' } }),
    'GET /issues.json': ({ url }) => {
      const limit = Math.min(Number(url.searchParams.get('limit') ?? 25), opts.pageLimit ?? 100);
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const open = issues.filter((i) => !STATUSES.find((s) => s.id === i.status.id)?.is_closed);
      return json({ issues: open.slice(offset, offset + limit), total_count: open.length, offset, limit });
    },
    'GET /issues/*': ({ url }) => {
      const id = Number(/\/issues\/(\d+)\.json/.exec(url.pathname)?.[1]);
      const i = issues.find((x) => x.id === id);
      return i ? json({ issue: i }) : new Response('', { status: 404 });
    },
    'PUT /issues/*': ({ url, body }: Call) => {
      const id = Number(/\/issues\/(\d+)\.json/.exec(url.pathname)?.[1]);
      puts.push({ id, body });
      const i = issues.find((x) => x.id === id);
      const st = (body as { issue: { status_id?: number } }).issue.status_id;
      if (i && st) i.status = STATUSES.find((s) => s.id === st) as { id: number; name: string };
      return new Response(null, { status: 204 });
    },
    'GET /issue_statuses.json': () => json({ issue_statuses: STATUSES }),
    'GET /enumerations/issue_priorities.json': () => json({ issue_priorities: [{ id: 2, name: 'Normal' }, { id: 3, name: 'High' }] }),
    'GET /projects/*': ({ url }) => {
      if (url.pathname.endsWith('/versions.json')) {
        return json({ versions: [{ id: 30, name: '3.9.96', status: 'open', project: { id: 1, name: 'PortX' } }] });
      }
      const limit = Math.min(Number(url.searchParams.get('limit') ?? 25), opts.pageLimit ?? 100);
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const all = [
        { id: 1, user: { id: 5, name: 'Іван Петренко' } },
        { id: 2, user: { id: 7, name: 'Vlad Gorshkov' } },
        { id: 3, group: { id: 40, name: 'Developers' } },
      ];
      return json({ memberships: all.slice(offset, offset + limit), total_count: all.length, offset, limit });
    },
    'GET /api/v4/user': () => json({ username: 'ivan', name: 'Ivan P' }),
    'GET /api/v4/projects/*': ({ url }) => {
      const iid = Number(/merge_requests\/(\d+)\/notes/.exec(url.pathname)?.[1]);
      return json(opts.notes?.[iid] ?? []);
    },
    'GET /api/v4/merge_requests': ({ url }) => {
      const search = url.searchParams.get('search');
      return json(search ? mrs.filter((m) => m.title.includes(search)) : mrs);
    },
  };
  return { routes, issues, puts };
}
