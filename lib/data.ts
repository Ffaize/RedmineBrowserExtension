/** Доступ до даних Redmine з кешем у storage.local. */
import type { Activity, IdName, Issue, IssueStatus, TimeEntry, TimeEntryCreate, Tracker } from '../types/redmine';
import { RedmineClient } from './redmine';
import { cacheClear, cacheGet, cacheSet, loadSettings } from './storage';
import { isConfigured, type Settings } from './settings';
import { addDays, addMonths, minDate, monthKey, monthStart, todayISO, type ISODate } from './dates';
import { matchIssueBySubject } from './quickTasks';
import { splitHours } from './rules';
import { versionsFromRedmine, type VersionDef } from './sprints';
import { GitLabClient } from './gitlab';
import { buildUpdate, needsMr, type ResolveContext, type TaskAction, type UpdatePlan } from './taskActions';
import type { SubjectContext } from './quickTasks';

export async function getClient(settings?: Settings): Promise<RedmineClient> {
  const s = settings ?? (await loadSettings());
  return new RedmineClient(isConfigured(s) ? s.url : '', s.apiKey);
}

async function cached<T>(key: string, ttlMs: number, force: boolean, load: () => Promise<T>): Promise<T> {
  if (!force) {
    const hit = await cacheGet<T>(key, ttlMs);
    if (hit !== undefined) return hit;
  }
  const data = await load();
  await cacheSet(key, data);
  return data;
}

const DAY = 86_400_000;

export async function getEntries(
  s: Settings, from: ISODate, to: ISODate, force = false,
): Promise<TimeEntry[]> {
  const client = await getClient(s);
  return cached(`entries:${from}:${to}`, s.data.cacheMinutes * 60_000, force, () => client.timeEntries(from, to));
}

/** Діапазон «нещодавніх» даних: стрік, алерти, нещодавні задачі (від початку попереднього місяця, мінімум 45 днів). */
export function recentRange(today: ISODate): { from: ISODate; to: ISODate } {
  const prevMonthStart = monthStart(addMonths(monthKey(today), -1));
  return { from: minDate(prevMonthStart, addDays(today, -45)), to: today };
}

export async function getRecentEntries(s: Settings, force = false): Promise<TimeEntry[]> {
  const { from, to } = recentRange(todayISO());
  return getEntries(s, from, to, force);
}

export async function invalidateEntries(): Promise<void> {
  await cacheClear('entries:');
}

export async function getActivities(s: Settings, force = false): Promise<Activity[]> {
  const client = await getClient(s);
  return cached('activities', DAY, force, () => client.activities());
}

export async function getTrackers(s: Settings, force = false): Promise<Tracker[]> {
  const client = await getClient(s);
  return cached('trackers', DAY, force, () => client.trackers());
}

/** Версії: з ручного розкладу або з Redmine (кеш на день, при помилці — ручні). */
export async function getVersions(s: Settings, force = false): Promise<VersionDef[]> {
  if (s.sprints.source !== 'redmine' || !s.sprints.redmineProject) return s.sprints.versions;
  try {
    const client = await getClient(s);
    const list = await cached(`versions:${s.sprints.redmineProject}`, DAY, force, () =>
      client.projectVersions(s.sprints.redmineProject));
    const v = versionsFromRedmine(list, s.sprints.schedule);
    return v.length ? v : s.sprints.versions;
  } catch {
    return s.sprints.versions;
  }
}

export async function getIssuesByIds(s: Settings, ids: number[]): Promise<Issue[]> {
  if (ids.length === 0) return [];
  const client = await getClient(s);
  const key = `issues:${[...ids].sort((a, b) => a - b).join(',')}`;
  return cached(key, s.data.cacheMinutes * 60_000, false, () => client.issues({ ids, limit: 100 }));
}

/** Задачі, оновлені сьогодні: мої (призначені) та створені мною. */
export async function getUpdatedToday(s: Settings, force = false): Promise<Issue[]> {
  const client = await getClient(s);
  const today = todayISO();
  return cached(`updated:${today}`, s.data.cacheMinutes * 60_000, force, async () => {
    const [a, b] = await Promise.all([
      client.issues({ assignedToMe: true, updatedFrom: today, limit: 50 }),
      client.issues({ authorMe: true, updatedFrom: today, limit: 50 }),
    ]);
    const map = new Map<number, Issue>();
    for (const i of [...a, ...b]) map.set(i.id, i);
    return [...map.values()].sort((x, y) => y.updated_on.localeCompare(x.updated_on));
  });
}

/** Пошук: число → задача за id, інакше — за темою. */
export async function searchIssues(s: Settings, query: string): Promise<Issue[]> {
  const q = query.trim().replace(/^#/, '');
  if (q === '') return [];
  const client = await getClient(s);
  if (/^\d+$/.test(q)) {
    try {
      return [await client.issue(Number(q))];
    } catch {
      return [];
    }
  }
  return client.issues({ subjectContains: q, limit: 20 });
}

/**
 * Пошук задачі шаблону за точною темою (кеш на день).
 * Спершу фільтр `subject=~`; якщо Redmine його ігнорує/нічого не знайдено — вибірка за трекером і фільтр на клієнті.
 */
export async function resolveQuickIssue(
  s: Settings, subject: string, trackerName: string, projectId: string, force = false,
): Promise<Issue | null> {
  const client = await getClient(s);
  const key = `quick:${todayISO()}:${trackerName}:${projectId}:${subject}`;
  const found = await cached<Issue | { none: true }>(key, DAY, force, async () => {
    let trackerId: number | undefined;
    if (trackerName) {
      const trackers = await getTrackers(s);
      trackerId = trackers.find((t) => t.name.toLowerCase() === trackerName.toLowerCase())?.id;
    }
    const bySubject = await client.issues({
      subjectContains: subject, trackerId, projectId: projectId || undefined, limit: 25,
    });
    let hit = matchIssueBySubject(bySubject, subject);
    if (!hit && trackerId) {
      const byTracker = await client.issues({ trackerId, projectId: projectId || undefined, limit: 100 });
      hit = matchIssueBySubject(byTracker, subject);
    }
    return hit ?? { none: true };
  });
  return 'none' in found ? null : found;
}

/** Створити запис(и) з автоматичним розбиттям за лімітом. */
export async function createEntries(
  s: Settings, base: Omit<TimeEntryCreate, 'hours'>, hours: number,
): Promise<TimeEntry[]> {
  const client = await getClient(s);
  const created: TimeEntry[] = [];
  try {
    for (const part of splitHours(hours, s.rules.maxPerEntry)) {
      created.push(await client.createTimeEntry({ ...base, hours: part }));
    }
  } catch (e) {
    // Не лишаємо «половину» запису: відкочуємо вже створені частини
    for (const c of created) await client.deleteTimeEntry(c.id).catch(() => undefined);
    throw e;
  } finally {
    await invalidateEntries();
  }
  return created;
}

export async function deleteEntries(s: Settings, ids: number[]): Promise<void> {
  const client = await getClient(s);
  for (const id of ids) await client.deleteTimeEntry(id);
  await invalidateEntries();
}

// ── Таски ──────────────────────────────────────────────────

/** Відкриті задачі на мені (кеш як у записів). */
export async function getMyTasks(s: Settings, force = false): Promise<Issue[]> {
  const client = await getClient(s);
  return cached('tasks:mine', s.data.cacheMinutes * 60_000, force, () => client.myOpenIssues());
}

/** Статуси в порядку Redmine (кеш на день). */
export async function getStatuses(s: Settings, force = false): Promise<IssueStatus[]> {
  const client = await getClient(s);
  return cached('statuses', DAY, force, () => client.issueStatuses());
}

async function getMe(s: Settings): Promise<IdName> {
  const client = await getClient(s);
  return cached('me', DAY, false, async () => {
    const u = await client.currentUser();
    return { id: u.id, name: `${u.firstname} ${u.lastname}`.trim() || u.login };
  });
}

/** Учасники проєкту (кеш на день) — для полів-користувачів. */
export async function getProjectMembers(s: Settings, projectId: number): Promise<IdName[]> {
  const client = await getClient(s);
  return cached(`members:${projectId}`, DAY, false, () => client.projectMembers(projectId));
}

/** Посилання на відкриті MR у GitLab за номером задачі. */
export async function findMergeRequests(s: Settings, issueId: number): Promise<string[]> {
  const gl = new GitLabClient(s.gitlab.url, s.gitlab.token);
  const list = await gl.openMergeRequests(s.gitlab.scope, issueId);
  return list.map((mr) => mr.web_url);
}

/**
 * Запуск екшену: свіжа задача → потрібні довідники → оновлення → PUT.
 * asked — відповіді на «спитати» за індексом зміни.
 */
export async function runAction(
  s: Settings, issueId: number, action: TaskAction, asked: Record<number, string>, tpl: SubjectContext | null,
): Promise<UpdatePlan> {
  const client = await getClient(s);
  const issue = await client.issue(issueId);
  const kinds = new Set(action.changes.map((c) => (c.field.kind === 'std' ? c.field.field : c.value.kind)));
  const [me, statuses, members, versions, priorities, mrLinks] = await Promise.all([
    getMe(s),
    kinds.has('status') ? getStatuses(s) : [],
    kinds.has('assignee') || kinds.has('user') ? getProjectMembers(s, issue.project.id) : [],
    kinds.has('fixedVersion') ? client.projectVersions(String(issue.project.id)) : [],
    kinds.has('priority') ? cached('priorities', DAY, false, () => client.priorities()) : [],
    needsMr(action) ? findMergeRequests(s, issueId) : [],
  ]);
  const ctx: ResolveContext = { me, statuses, members, versions, priorities, asked, mrLinks, tpl };
  const plan = buildUpdate(issue, action, ctx);
  if (plan.changes.length > 0) await client.updateIssue(issueId, plan.update);
  await cacheClear('tasks:');
  return plan;
}
