/**
 * Demo: вигаданий Redmine у пам'яті (жодних реальних даних) + підміна `fetch` для його адреси.
 * Записи часу генеруються відносно сьогодні, тож екрани завжди «живі».
 */
import type { Issue, IssueStatus, TimeEntry } from '../../types/redmine';
import { addDays, isWorkday, todayISO, type ISODate } from '../../lib/dates';
import { DEFAULT_SCHEDULE, sprintFor } from '../../lib/sprints';

export const DEMO_URL = 'https://redmine.example.com';
export const ME = 5;
const TEAM = { id: 50, name: 'Backend team' };
const WORKDAYS = [true, true, true, true, true, false, false];

const P_SHOP = { id: 1, name: 'Webshop' };
const P_MOBILE = { id: 2, name: 'Mobile app' };
const P_INTERNAL = { id: 3, name: 'Internal' };

const STATUSES: IssueStatus[] = [
  { id: 1, name: 'New' }, { id: 2, name: 'In Progress' }, { id: 3, name: 'Code Review' },
  { id: 4, name: 'Ready for testing' }, { id: 5, name: 'Resolved' }, { id: 6, name: 'Closed', is_closed: true }, { id: 7, name: 'To Do' },
];
const ACTIVITIES = [
  { id: 9, name: 'Development', is_default: true }, { id: 10, name: 'Testing' },
  { id: 11, name: 'Code review' }, { id: 12, name: 'Meeting' }, { id: 13, name: 'Design' },
];
const TRACKERS = [{ id: 1, name: 'Bug' }, { id: 2, name: 'Feature' }, { id: 3, name: 'Epic' }, { id: 4, name: 'User Story' }, { id: 5, name: 'Task' }, { id: 7, name: 'Operational Activity' }, { id: 8, name: 'Meeting' }];

const status = (name: string) => STATUSES.find((s) => s.name === name) as IssueStatus;
const tracker = (name: string) => TRACKERS.find((t) => t.name === name) as { id: number; name: string };

/** Дані demo; userName — мовою інтерфейсу. */
export function createRedmine(userName: { first: string; last: string }) {
  const today = todayISO();
  const now = new Date().toISOString();
  const me = { id: ME, name: `${userName.first} ${userName.last}` };
  const sprint = sprintFor(today, DEFAULT_SCHEDULE).number;

  let nextIssue = 4210;
  const dev = (
    subject: string, project: typeof P_SHOP, st: string, assignee: { id: number; name: string } | undefined,
    tr = 'Feature', updatedDaysAgo = 3,
  ): Issue => ({
    id: nextIssue++, subject, project, tracker: tracker(tr), status: status(st),
    assigned_to: assignee, priority: { id: 2, name: 'Normal' }, done_ratio: st === 'New' ? 0 : 50,
    fixed_version: { id: 1, name: '2.4.0' },
    updated_on: updatedDaysAgo === 0 ? now : `${addDays(today, -updatedDaysAgo)}T09:30:00Z`,
  });

  const issues: Issue[] = [
    dev('Checkout: apply promo codes to the cart total', P_SHOP, 'In Progress', me, 'Feature', 0),
    dev('Order history page loads slowly for big accounts', P_SHOP, 'Code Review', me, 'Bug', 0),
    dev('Push notifications for order status', P_MOBILE, 'In Progress', me, 'Feature', 1),
    dev('Export invoices to PDF', P_SHOP, 'New', me, 'Feature', 2),
    dev('Login form: show password toggle', P_MOBILE, 'Ready for testing', me, 'Feature', 9),
    dev('Payment webhook retries are not idempotent', P_SHOP, 'New', TEAM, 'Bug', 0),
    dev('Search: typo-tolerant product lookup', P_SHOP, 'New', TEAM, 'Feature', 2),
    dev('Upgrade API gateway to the new SDK', P_INTERNAL, 'New', TEAM, 'Feature', 5),
    dev('Wishlist sync between devices', P_MOBILE, 'In Progress', { id: 7, name: 'Andrii Melnyk' }, 'Feature', 1),
    dev('Dark theme for the admin panel', P_SHOP, 'Resolved', me, 'Feature', 9),
  ];
  // Ієрархія і зв'язки: епік → сторі → мої задачі, частина — у сусідньому проєкті
  const mate = { id: 7, name: 'Andrii Melnyk' };
  const epic = dev('Checkout 2.0', P_SHOP, 'In Progress', mate, 'Epic', 1);
  const story = dev('As a customer I can use promo codes', P_SHOP, 'In Progress', mate, 'User Story', 1);
  const loyalty = dev('Order notifications', P_MOBILE, 'New', mate, 'User Story', 3);
  const sub = [
    dev('Validate promo code on the server', P_SHOP, 'Closed', mate, 'Task', 4),
    dev('Promo code field in the cart', P_SHOP, 'Code Review', mate, 'Task', 1),
  ];
  const [promo, history, push, invoices, , webhook] = issues as [Issue, Issue, Issue, Issue, Issue, Issue];
  story.parent = { id: epic.id };
  loyalty.parent = { id: epic.id };
  promo.parent = { id: story.id };
  invoices.parent = { id: epic.id };
  push.parent = { id: loyalty.id };
  for (const i of sub) i.parent = { id: promo.id };
  let nextRelation = 1;
  const relate = (a: Issue, type: string, b: Issue): void => {
    const r = { id: nextRelation++, issue_id: a.id, issue_to_id: b.id, relation_type: type };
    for (const i of [a, b]) i.relations = [...(i.relations ?? []), r];
  };
  relate(webhook, 'blocks', promo);
  relate(promo, 'relates', history);
  relate(push, 'relates', invoices);
  issues.push(epic, story, loyalty, ...sub);
  const meeting = (subject: string, tr = 'Meeting'): Issue => ({
    id: nextIssue++, subject, project: P_INTERNAL, tracker: tracker(tr), status: status('In Progress'),
    updated_on: `${addDays(today, -6)}T08:00:00Z`,
  });
  issues.push(
    meeting(`Daily Meetings S${sprint}`), meeting(`Internal Demo S${sprint}`), meeting(`Internal Planning S${sprint}`),
    meeting(`Introduction to Sprint ${sprint + 1}`), meeting(`Retrospective S${sprint - 1}`),
    meeting(`Air raid alert S${sprint}`, 'Operational Activity'),
  );
  const byId = (id: number) => issues.find((i) => i.id === id) as Issue;
  const daily = issues.find((i) => i.subject.startsWith('Daily'));

  // Записи: кожен робочий день від −50 днів до сьогодні; сьогодні — неповний день, один день — недолог
  const plan: [number, number, number, string][][] = [
    [[0, 3.5, 9, 'Promo codes: validation rules'], [2, 4, 9, 'FCM topics and payload format']],
    [[1, 2, 11, 'Review: pagination for orders API'], [0, 4, 9, 'Promo codes: cart total recalculation'], [3, 1.5, 9, 'PDF layout draft']],
    [[2, 4, 9, 'Notification settings screen'], [4, 2, 10, 'Regression on Android 15'], [1, 1.5, 9, 'Query plan analysis']],
    [[0, 4, 9, 'Edge cases: expired codes'], [9, 2, 13, 'Contrast fixes'], [1, 1.5, 11, 'Index on orders.created_at']],
  ];
  const entries: TimeEntry[] = [];
  let nextEntry = 90_000;
  const add = (spent_on: ISODate, issue: Issue, hours: number, activityId: number, comments: string): void => {
    entries.push({
      id: nextEntry++, project: issue.project, issue: { id: issue.id }, user: me,
      activity: ACTIVITIES.find((a) => a.id === activityId) as { id: number; name: string },
      hours, comments, spent_on, created_on: `${spent_on}T16:00:00Z`, updated_on: `${spent_on}T16:00:00Z`,
    });
  };
  let n = 0;
  for (let d = addDays(today, -50); d <= today; d = addDays(d, 1)) {
    if (!isWorkday(d, WORKDAYS)) continue;
    const day = plan[n++ % plan.length] as [number, number, number, string][];
    if (daily) add(d, daily, 0.5, 12, 'Daily');
    if (d === today) {
      add(d, byId(4210), 3, 9, 'Promo codes: API contract');
      add(d, byId(4211), 1.5, 11, 'Review fixes');
      continue;
    }
    // Один день тижня тому — недолог, щоб було видно підсвітку
    const short = d === addDays(today, -7);
    for (const [idx, hours, act, comment] of short ? day.slice(0, 2) : day) {
      add(d, issues[idx] as Issue, hours, act, comment);
    }
  }

  return { issues, entries, me, sprint };
}

type Db = ReturnType<typeof createRedmine>;

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

const idFrom = (path: string, re: RegExp): number => Number(re.exec(path)?.[1]);

/** Обробник запиту до demo-Redmine. */
export function handle(db: Db, method: string, url: URL, body: unknown): Response {
  const path = url.pathname;
  const q = url.searchParams;
  const user = { id: ME, login: 'demo', firstname: db.me.name.split(' ')[0] ?? '', lastname: db.me.name.split(' ')[1] ?? '' };

  if (method === 'GET' && path === '/users/current.json') return json({ user });
  if (method === 'GET' && path === '/time_entries.json') {
    const from = q.get('from') ?? '0000';
    const to = q.get('to') ?? '9999';
    const limit = Number(q.get('limit') ?? 25);
    const offset = Number(q.get('offset') ?? 0);
    const list = db.entries.filter((e) => e.spent_on >= from && e.spent_on <= to);
    return json({ time_entries: list.slice(offset, offset + limit), total_count: list.length, offset, limit });
  }
  if (method === 'POST' && path === '/time_entries.json') {
    const te = (body as { time_entry: { issue_id?: number; spent_on: string; hours: number; activity_id?: number; comments: string } }).time_entry;
    const issue = db.issues.find((i) => i.id === te.issue_id);
    const e: TimeEntry = {
      id: Date.now(), project: issue?.project ?? P_INTERNAL, issue: te.issue_id ? { id: te.issue_id } : undefined, user: db.me,
      activity: ACTIVITIES.find((a) => a.id === te.activity_id) ?? (ACTIVITIES[0] as { id: number; name: string }),
      hours: te.hours, comments: te.comments, spent_on: te.spent_on, created_on: new Date().toISOString(), updated_on: new Date().toISOString(),
    };
    db.entries.push(e);
    return json({ time_entry: e }, 201);
  }
  if ((method === 'PUT' || method === 'DELETE') && path.startsWith('/time_entries/')) {
    const id = idFrom(path, /\/time_entries\/(\d+)\.json/);
    const i = db.entries.findIndex((e) => e.id === id);
    if (i < 0) return new Response('', { status: 404 });
    if (method === 'DELETE') db.entries.splice(i, 1);
    else {
      const p = (body as { time_entry: { spent_on?: string; hours?: number; activity_id?: number; comments?: string } }).time_entry;
      const e = { ...(db.entries[i] as TimeEntry) };
      if (p.spent_on !== undefined) e.spent_on = p.spent_on;
      if (p.hours !== undefined) e.hours = p.hours;
      if (p.comments !== undefined) e.comments = p.comments;
      if (p.activity_id !== undefined) e.activity = ACTIVITIES.find((a) => a.id === p.activity_id) ?? e.activity;
      db.entries[i] = e;
    }
    return new Response(null, { status: 204 });
  }
  if (path === '/enumerations/time_entry_activities.json') return json({ time_entry_activities: ACTIVITIES });
  if (path === '/enumerations/issue_priorities.json') return json({ issue_priorities: [{ id: 1, name: 'Low' }, { id: 2, name: 'Normal' }, { id: 3, name: 'High' }] });
  if (path === '/trackers.json') return json({ trackers: TRACKERS });
  if (path === '/issue_statuses.json') return json({ issue_statuses: STATUSES });
  if (method === 'GET' && path === '/issues.json') {
    let list = db.issues;
    const subject = q.get('subject');
    if (subject?.startsWith('~')) list = list.filter((i) => i.subject.toLowerCase().includes(subject.slice(1).toLowerCase()));
    const trackerId = q.get('tracker_id');
    if (trackerId) list = list.filter((i) => String(i.tracker.id) === trackerId);
    const ids = q.get('issue_id');
    if (ids) list = list.filter((i) => ids.split(',').includes(String(i.id)));
    const parents = q.get('parent_id');
    if (parents) list = list.filter((i) => i.parent && parents.split(',').includes(String(i.parent.id)));
    // assigned_to_id=me у Redmine включає й задачі на мої групи
    if (q.get('assigned_to_id') === 'me') list = list.filter((i) => i.assigned_to?.id === ME || i.assigned_to?.id === TEAM.id);
    if (q.get('author_id') === 'me') list = list.filter((i) => i.assigned_to?.id === ME);
    if (q.get('status_id') === 'open') list = list.filter((i) => !STATUSES.find((s) => s.id === i.status.id)?.is_closed && i.status.name !== 'Resolved');
    const updated = q.get('updated_on');
    if (updated?.startsWith('>=')) list = list.filter((i) => i.updated_on.slice(0, 10) >= updated.slice(2));
    list = [...list].sort((a, b) => b.updated_on.localeCompare(a.updated_on));
    return json({ issues: list, total_count: list.length, offset: 0, limit: 100 });
  }
  if (path.startsWith('/issues/')) {
    const issue = db.issues.find((i) => i.id === idFrom(path, /\/issues\/(\d+)\.json/));
    if (!issue) return new Response('', { status: 404 });
    if (method === 'PUT') {
      const u = (body as { issue: { status_id?: number; assigned_to_id?: number } }).issue;
      if (u.assigned_to_id === ME) issue.assigned_to = db.me;
      const st = STATUSES.find((s) => s.id === u.status_id);
      if (st) issue.status = st;
      issue.updated_on = new Date().toISOString();
      return new Response(null, { status: 204 });
    }
    return json({ issue: q.get('include') === 'allowed_statuses' ? { ...issue, allowed_statuses: STATUSES } : issue });
  }
  if (/^\/projects\/[^/]+\/memberships\.json$/.test(path)) {
    const members = [db.me, { id: 7, name: 'Andrii Melnyk' }, { id: 8, name: 'Iryna Bondar' }];
    return json({ memberships: members.map((user, i) => ({ id: i + 1, user })), total_count: members.length, offset: 0, limit: 100 });
  }
  if (/^\/projects\/[^/]+\/versions\.json$/.test(path)) {
    return json({ versions: [{ id: 1, name: '2.4.0', status: 'open', due_date: null, project: P_SHOP }] });
  }
  if (/^\/projects\/[^/]+\.json$/.test(path)) return json({ project: { ...P_SHOP, issue_custom_fields: [] } });
  return new Response('not found', { status: 404 });
}

/** Підміняє `fetch`: запити на DEMO_URL обробляє demo-Redmine, решта — як звичайно. */
export function installFetch(db: Db): void {
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!raw.startsWith(DEMO_URL)) return original(input, init);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined;
    await new Promise((r) => setTimeout(r, 60));
    return handle(db, init?.method ?? 'GET', new URL(raw), body);
  };
}
