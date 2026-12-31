/** Фейкові маршрути для тасок: Redmine (задачі, статуси, учасники, PUT) + GitLab (MR). */
import type { Issue, IssueUpdate } from '../types/redmine';
import { DEFAULT_ACTIONS, type TaskAction } from '../lib/taskActions';
import { json, type Call, type Handler } from './fakeRedmine';

/**
 * Екшени команди як у реальному налаштуванні (стандартні вже без кастомних полів):
 * рев’юер, девелопер, MR у PR||MR, версії через {input;type:version}.
 */
export const TEAM_ACTIONS: TaskAction[] = [
  {
    id: 'start', name: 'Взяти в роботу', icon: 'play', type: 'update', fromStatuses: ['New', 'To Do'], confirm: false, enabled: true,
    changes: [
      { field: { kind: 'std', field: 'assignee' }, value: { kind: 'me' } },
      { field: { kind: 'custom', name: 'Reviewer' }, value: { kind: 'user', name: 'Vlad Gorshkov' } },
      { field: { kind: 'custom', name: 'Developer' }, value: { kind: 'me' } },
      { field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'In Progress' } },
    ],
  },
  {
    id: 'review', name: 'На код-рев’ю', icon: 'review', type: 'update', fromStatuses: ['In Progress'], confirm: false, enabled: true,
    changes: [
      { field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'Code Review' } },
      { field: { kind: 'custom', name: 'PR||MR' }, value: { kind: 'mrLinks' } },
    ],
  },
  {
    id: 'testing', name: 'Ready for testing', icon: 'test', type: 'update', fromStatuses: ['Code Review'], confirm: true, enabled: true,
    changes: [
      { field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'Ready for testing' } },
      { field: { kind: 'custom', name: 'Server version' }, value: { kind: 'value', value: '{input;type:version}' } },
      { field: { kind: 'custom', name: 'Parcel locker version' }, value: { kind: 'value', value: '{input;type:version}' } },
    ],
  },
  DEFAULT_ACTIONS[3] as TaskAction,
];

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

export interface MR { iid: number; title: string; source_branch: string; web_url: string; state?: string; project_id?: number; user_notes_count?: number }

export interface Note { id: number; created_at: string; system: boolean; author: { username: string }; resolvable?: boolean; resolved?: boolean }

/** Коментар у MR: від кого, коли; system — службовий. */
export const note = (id: number, who: string, at: string, extra: Partial<Note> = {}): Note =>
  ({ id, created_at: at, system: false, author: { username: who }, ...extra });

const USERS = [{ id: 5, name: 'Іван Петренко' }, { id: 7, name: 'Vlad Gorshkov' }];

export function tasksServer(opts: {
  issues?: Issue[]; mrs?: MR[]; notes?: Record<number, Note[]>; pageLimit?: number;
  /** id задачі → куди воркфлоу дозволяє (allowed_statuses); немає — Redmine поле не віддає */
  allowed?: Record<number, number[]>;
  /** Кастомні поля, які Redmine мовчки ігнорує при PUT (немає прав) */
  ignore?: number[];
} = {}) {
  const issues = [...(opts.issues ?? [])];
  const mrs = opts.mrs ?? [];
  const puts: { id: number; body: unknown }[] = [];
  const routes: Record<string, Handler> = {
    'GET /users/current.json': () => json({ user: { id: 5, login: 'ivan', firstname: 'Іван', lastname: 'Петренко' } }),
    'GET /issues.json': ({ url }) => {
      const limit = Math.min(Number(url.searchParams.get('limit') ?? 25), opts.pageLimit ?? 100);
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const ids = url.searchParams.get('issue_id')?.split(',').map(Number);
      const parents = url.searchParams.get('parent_id')?.split(',').map(Number);
      const any = url.searchParams.get('status_id') === '*';
      const open = issues.filter((i) => (any || !STATUSES.find((s) => s.id === i.status.id)?.is_closed)
        && (!ids || ids.includes(i.id)) && (!parents || (i.parent !== undefined && parents.includes(i.parent.id)))
        // Чужі (id 7) у «моїх» Redmine не віддає
        && (url.searchParams.get('assigned_to_id') !== 'me' || (i.assigned_to !== undefined && i.assigned_to.id !== 7)));
      return json({ issues: open.slice(offset, offset + limit), total_count: open.length, offset, limit });
    },
    'GET /issues/*': ({ url }) => {
      const id = Number(/\/issues\/(\d+)\.json/.exec(url.pathname)?.[1]);
      const i = issues.find((x) => x.id === id);
      if (!i) return new Response('', { status: 404 });
      const allowed = url.searchParams.get('include') === 'allowed_statuses' ? opts.allowed?.[id] : undefined;
      return json({ issue: allowed ? { ...i, allowed_statuses: STATUSES.filter((x) => allowed.includes(x.id)) } : i });
    },
    'PUT /issues/*': ({ url, body }: Call) => {
      const id = Number(/\/issues\/(\d+)\.json/.exec(url.pathname)?.[1]);
      puts.push({ id, body });
      const i = issues.find((x) => x.id === id);
      // Як Redmine: застосовує, що можна; поля з ignore мовчки пропускає
      const u = (body as { issue: IssueUpdate }).issue;
      if (i) {
        if (u.status_id) i.status = STATUSES.find((s) => s.id === u.status_id) as { id: number; name: string };
        if (u.assigned_to_id !== undefined) i.assigned_to = USERS.find((x) => x.id === u.assigned_to_id);
        if (u.done_ratio !== undefined) i.done_ratio = u.done_ratio;
        if (u.fixed_version_id !== undefined) i.fixed_version = u.fixed_version_id === '' ? undefined : { id: u.fixed_version_id, name: '3.9.96' };
        if (u.priority_id !== undefined) i.priority = { id: u.priority_id, name: 'P' };
        for (const c of u.custom_fields ?? []) {
          const f = i.custom_fields?.find((x) => x.id === c.id);
          if (f && !opts.ignore?.includes(c.id)) f.value = c.value;
        }
      }
      return new Response(null, { status: 204 });
    },
    'GET /issue_statuses.json': () => json({ issue_statuses: STATUSES }),
    'GET /enumerations/issue_priorities.json': () => json({ issue_priorities: [{ id: 2, name: 'Normal' }, { id: 3, name: 'High' }] }),
    'GET /projects/*': ({ url }) => {
      if (url.searchParams.get('include') === 'issue_custom_fields') {
        const pid = Number(/\/projects\/(\d+)\.json/.exec(url.pathname)?.[1]);
        return json({ project: { id: pid, name: 'PortX', issue_custom_fields: CUSTOM().map(({ id, name }) => ({ id, name })) } });
      }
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
      const state = url.searchParams.get('state');
      // Як GitLab: state=opened — лише відкриті, all — будь-які (за замовчуванням MR відкритий)
      const list = mrs.map((m) => ({ state: 'opened', ...m })).filter((m) => state !== 'opened' || m.state === 'opened');
      return json(search ? list.filter((m) => m.title.includes(search)) : list);
    },
  };
  return { routes, issues, puts };
}
