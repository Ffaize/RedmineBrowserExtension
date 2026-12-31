/** Доступ до даних Redmine з кешем у storage.local. */
import type { Activity, IdName, Issue, IssueStatus, TimeEntry, TimeEntryCreate, TimeEntryUpdate, Tracker } from '../types/redmine';
import { RedmineClient } from './redmine';
import { cacheClear, cacheGet, cacheSet, cacheStorageKey, loadSettings } from './storage';
import { isConfigured, type Settings } from './settings';
import { addDays, addMonths, minDate, monthEnd, monthKey, monthStart, todayISO, type ISODate, type MonthKey } from './dates';
import { matchIssueBySubject } from './quickTasks';
import { splitHours } from './rules';
import type { MonthPay } from './salary';
import { sumHours } from './stats';
import { ruleVersions, versionsFromRedmine, type VersionDef } from './sprints';
import { GitLabClient, isGitLabConfigured, workedIssueIds } from './gitlab';
import { blockersOf, epicProgress, type EpicProgress } from './issueGraph';
import { mrsForIssue, summarize, type MrComments } from './mrComments';
import { errorMessage } from './redmine';
import { buildUpdate, hasManualMr, needsMr, PartialError, takeAction, unappliedChanges, viaStatus, type ResolveContext, type TaskAction, type UpdatePlan } from './taskActions';
import type { SubjectContext } from './quickTasks';
import { tr } from './i18n';

export async function getClient(settings?: Settings): Promise<RedmineClient> {
  const s = settings ?? (await loadSettings());
  return new RedmineClient(isConfigured(s) ? s.url : '', s.apiKey);
}

/**
 * Як брати кеш: false — за звичайним TTL; true — повз кеш;
 * число — кеш не старший за стільки мс (свіжість при відкритті popup).
 */
export type Force = boolean | number;

/** Скільки живе кеш при відкритті popup: старший — тягнемо свіже. */
export const OPEN_FRESH_MS = 60_000;

async function cached<T>(key: string, ttlMs: number, force: Force, load: () => Promise<T>): Promise<T> {
  if (force !== true) {
    const hit = await cacheGet<T>(key, force === false ? ttlMs : Math.min(ttlMs, force));
    if (hit !== undefined) return hit;
  }
  const data = await load();
  await cacheSet(key, data);
  return data;
}

const DAY = 86_400_000;

export async function getEntries(
  s: Settings, from: ISODate, to: ISODate, force: Force = false,
): Promise<TimeEntry[]> {
  const client = await getClient(s);
  return cached(`entries:${from}:${to}`, s.data.cacheMinutes * 60_000, force, () => client.timeEntries(from, to));
}

/** Діапазон «нещодавніх» даних: стрік, алерти, нещодавні задачі (від початку попереднього місяця, мінімум 45 днів). */
export function recentRange(today: ISODate): { from: ISODate; to: ISODate } {
  const prevMonthStart = monthStart(addMonths(monthKey(today), -1));
  return { from: minDate(prevMonthStart, addDays(today, -45)), to: today };
}

export async function getRecentEntries(s: Settings, force: Force = false): Promise<TimeEntry[]> {
  const { from, to } = recentRange(todayISO());
  return getEntries(s, from, to, force);
}

/** Ключ у storage з нещодавніми записами (з них рахується бейдж). */
export function recentEntriesStorageKey(today: ISODate): string {
  const { from, to } = recentRange(today);
  return cacheStorageKey(`entries:${from}:${to}`);
}

/** Години й курс по місяцях для середньоденної (відпускні). У кеші — лише сума годин на місяць, без записів. */
export async function getPayHistory(s: Settings, months: MonthKey[]): Promise<MonthPay[]> {
  const from = monthStart(months[0] as MonthKey);
  const to = monthEnd(months[months.length - 1] as MonthKey);
  const [hours, rates] = await Promise.all([
    cached(`payHours:${from}:${to}`, DAY, false, async () => {
      const entries = await (await getClient(s)).timeEntries(from, to);
      return months.map((m) => sumHours(entries.filter((e) => monthKey(e.spent_on) === m)));
    }),
    Promise.all(months.map((m) => getUsdRate(monthEnd(m)))),
  ]);
  return months.map((month, i) => ({ month, hours: hours[i] as number, usd: rates[i] as number }));
}

/**
 * Офіційний курс долара НБУ на дату. Запит містить лише дату; дозвіл на сайт не потрібен (CORS відкритий).
 * Курс на дату вже не змінюється, тож кеш довгий.
 */
export async function getUsdRate(date: ISODate): Promise<number> {
  return cached(`nbu:${date}`, 30 * DAY, false, async () => {
    const url = `https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=USD&date=${date.replaceAll('-', '')}&json`;
    const res = await fetch(url, { credentials: 'omit' });
    const [row] = (await res.json()) as { rate: number }[];
    if (!row) throw new Error(tr('НБУ ще не має курсу на {0}', date));
    return row.rate;
  });
}

export async function invalidateEntries(): Promise<void> {
  await cacheClear('entries:');
}

export async function getActivities(s: Settings, force: Force = false): Promise<Activity[]> {
  const client = await getClient(s);
  return cached('activities', DAY, force, () => client.activities());
}

export async function getTrackers(s: Settings, force: Force = false): Promise<Tracker[]> {
  const client = await getClient(s);
  return cached('trackers', DAY, force, () => client.trackers());
}

/** Версії: з ручного розкладу або з Redmine (кеш на день, при помилці — ручні). */
export async function getVersions(s: Settings, force: Force = false): Promise<VersionDef[]> {
  const byRule = ruleVersions(s.sprints.versionRule);
  if (s.sprints.source !== 'redmine' || !s.sprints.redmineProject) return byRule;
  try {
    const client = await getClient(s);
    const list = await cached(`versions:${s.sprints.redmineProject}`, DAY, force, () =>
      client.projectVersions(s.sprints.redmineProject));
    const v = versionsFromRedmine(list, s.sprints.schedule);
    return v.length ? v : byRule;
  } catch {
    return byRule;
  }
}

export async function getIssuesByIds(s: Settings, ids: number[]): Promise<Issue[]> {
  if (ids.length === 0) return [];
  const client = await getClient(s);
  const key = `issues:${[...ids].sort((a, b) => a - b).join(',')}`;
  return cached(key, s.data.cacheMinutes * 60_000, false, () => client.issues({ ids, limit: 100 }));
}

/** Задачі, оновлені починаючи з дня `from` (за замовчуванням — сьогодні): мої (призначені) та створені мною. */
export async function getUpdatedSince(s: Settings, from: ISODate = todayISO(), force: Force = false): Promise<Issue[]> {
  const client = await getClient(s);
  return cached(`updated:${from}`, s.data.cacheMinutes * 60_000, force, async () => {
    const [a, b] = await Promise.all([
      client.issues({ assignedToMe: true, updatedFrom: from, limit: 50 }),
      client.issues({ authorMe: true, updatedFrom: from, limit: 50 }),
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
  s: Settings, subject: string, trackerName: string, projectId: string, force: Force = false,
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

/** Змінити запис (лише передані поля). Ліміт на запис перевіряє форма. */
export async function updateEntry(s: Settings, id: number, patch: TimeEntryUpdate): Promise<void> {
  const client = await getClient(s);
  try {
    await client.updateTimeEntry(id, patch);
  } finally {
    await invalidateEntries();
  }
}

/**
 * Змінити кілька записів однаково (дата / активність / коментар).
 * Збій посередині — вже змінені повертаються до старих значень, помилка летить далі.
 */
export async function updateEntries(s: Settings, entries: TimeEntry[], patch: TimeEntryUpdate): Promise<void> {
  const client = await getClient(s);
  const done: TimeEntry[] = [];
  try {
    for (const e of entries) {
      await client.updateTimeEntry(e.id, patch);
      done.push(e);
    }
  } catch (err) {
    for (const e of done) await client.updateTimeEntry(e.id, entryValues(e)).catch(() => undefined);
    throw err;
  } finally {
    await invalidateEntries();
  }
}

/** Поля запису, які повертає «Скасувати» після зміни. */
export function entryValues(e: TimeEntry): TimeEntryUpdate {
  return { hours: e.hours, spent_on: e.spent_on, activity_id: e.activity.id, comments: e.comments };
}

export async function deleteEntries(s: Settings, ids: number[]): Promise<void> {
  const client = await getClient(s);
  for (const id of ids) await client.deleteTimeEntry(id);
  await invalidateEntries();
}

// ── Таски ──────────────────────────────────────────────────

/** Відкриті задачі на мені (кеш як у записів). */
export async function getMyTasks(s: Settings, force: Force = false): Promise<Issue[]> {
  const client = await getClient(s);
  return cached('tasks:mine', s.data.cacheMinutes * 60_000, force, () => client.myOpenIssues());
}

/** Скільки номерів передавати в одному запиті. */
const ID_CHUNK = 100;
/** Запобіжник від безкінечного спуску чи підйому деревом. */
const MAX_DEPTH = 8;

/** Задачі за номерами або за батьками, пачками по 100 номерів, з усіма сторінками. */
export async function issuesBy(client: RedmineClient, field: 'ids' | 'parentIds', ids: number[]): Promise<Issue[]> {
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) chunks.push(ids.slice(i, i + ID_CHUNK));
  return (await Promise.all(chunks.map((c) => client.allIssues({ [field]: c, relations: true })))).flat();
}

/** Похідні дані графа (прогрес епіків тощо) — «Оновити» скидає їх разом. */
export const clearGraphCache = (): Promise<void> => cacheClear('tasks:graph:');

/** Скільки нащадків епіка (усіх рівнів, чиї б не були) закрито. Епіка без дочірніх у відповіді немає. */
export async function getEpicProgress(s: Settings, epicIds: number[]): Promise<Record<number, EpicProgress>> {
  if (epicIds.length === 0) return {};
  const client = await getClient(s);
  const ids = [...epicIds].sort((a, b) => a - b);
  return cached(`tasks:graph:progress:${ids.join(',')}`, s.data.cacheMinutes * 60_000, false, async () => {
    const closed = new Set((await getStatuses(s)).filter((x) => x.is_closed).map((x) => x.id));
    const found = new Map<number, Issue>();
    let level = ids;
    for (let d = 0; d < MAX_DEPTH && level.length > 0; d++) {
      const fresh = (await issuesBy(client, 'parentIds', level)).filter((i) => !found.has(i.id));
      for (const i of fresh) found.set(i.id, i);
      level = fresh.map((i) => i.id);
    }
    return epicProgress(ids, [...found.values()], closed);
  });
}

/**
 * Мої заблоковані задачі й увесь ланцюжок відкритих блокерів над ними (блокер блокера теж).
 * Закрита задача вже нікого не блокує — на ній ланцюжок обривається.
 */
export async function getBlockerChain(s: Settings, issueIds: number[]): Promise<Issue[]> {
  if (issueIds.length === 0) return [];
  const client = await getClient(s);
  const ids = [...issueIds].sort((a, b) => a - b);
  return cached(`tasks:graph:blockers:${ids.join(',')}`, s.data.cacheMinutes * 60_000, false, async () => {
    const closed = new Set((await getStatuses(s)).filter((x) => x.is_closed).map((x) => x.id));
    const found = new Map<number, Issue>();
    const inChain = new Set<number>();
    let level = await issuesBy(client, 'ids', ids);
    for (const i of level) found.set(i.id, i);
    for (let d = 0; d < MAX_DEPTH && level.length > 0; d++) {
      const missing = [...new Set(level.flatMap(blockersOf))].filter((id) => !found.has(id));
      const fresh = await issuesBy(client, 'ids', missing);
      for (const i of fresh) found.set(i.id, i);
      for (const i of level) {
        const open = blockersOf(i).filter((id) => { const b = found.get(id); return b && !closed.has(b.status.id); });
        if (open.length) [i.id, ...open].forEach((id) => inChain.add(id));
      }
      level = fresh.filter((i) => !closed.has(i.status.id));
    }
    return [...found.values()].filter((i) => inChain.has(i.id));
  });
}

/**
 * Оточення задач: вони самі, всі їхні батьки, всі дочірні й прямо пов'язані (будь-який статус).
 * Кожен рівень — один запит на 100 задач. Чого Redmine не показує (немає прав) — того просто немає в списку.
 * Ключ `tasks:` — скидається після екшенів.
 */
export async function getIssueNet(s: Settings, issueIds: number[], force: Force = false): Promise<Issue[]> {
  if (issueIds.length === 0) return [];
  const client = await getClient(s);
  const seeds = [...new Set(issueIds)].sort((a, b) => a - b);
  return cached(`tasks:net:${seeds.join(',')}`, s.data.cacheMinutes * 60_000, force, async () => {
    const found = new Map<number, Issue>();
    const fetchBy = async (field: 'ids' | 'parentIds', ids: number[]): Promise<Issue[]> => {
      const fresh = (await issuesBy(client, field, ids)).filter((i) => !found.has(i.id));
      for (const i of fresh) found.set(i.id, i);
      return fresh;
    };

    const own = await fetchBy('ids', seeds);
    // Пов'язані — лише з самими задачами, а не з їхніми батьками чи дітьми
    const related = own.flatMap((i) => (i.relations ?? []).flatMap((r) => [r.issue_id, r.issue_to_id]));

    // Спершу вниз, потім угору: інакше проміжна задача, вже знайдена як батько, лишилась би без своїх дітей
    let level = own;
    for (let d = 0; d < MAX_DEPTH && level.length > 0; d++) level = await fetchBy('parentIds', level.map((i) => i.id));
    level = own;
    for (let d = 0; d < MAX_DEPTH && level.length > 0; d++) {
      const parents = level.flatMap((i) => (i.parent && !found.has(i.parent.id) ? [i.parent.id] : []));
      level = await fetchBy('ids', [...new Set(parents)]);
    }
    await fetchBy('ids', [...new Set(related)].filter((id) => !found.has(id)));
    return [...found.values()];
  });
}

/** Статуси в порядку Redmine (кеш на день). */
export async function getStatuses(s: Settings, force: Force = false): Promise<IssueStatus[]> {
  const client = await getClient(s);
  return cached('statuses', DAY, force, () => client.issueStatuses());
}

/** Поточний користувач (кеш на день). */
export async function getMe(s: Settings): Promise<IdName> {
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
  const list = await gl.issueMergeRequests(s.gitlab.scope, issueId);
  return list.map((mr) => mr.web_url);
}

/**
 * Номери задач, над якими сьогодні працював у GitLab (коміти, мої MR, рев’ю).
 * GitLab не налаштовано — порожньо. Кеш як у записів.
 */
export async function getGitLabTodayIds(s: Settings): Promise<number[]> {
  if (!isGitLabConfigured(s.gitlab)) return [];
  const gl = new GitLabClient(s.gitlab.url, s.gitlab.token);
  const now = new Date();
  const today = todayISO(now);
  return cached(`gl:today:${today}`, s.data.cacheMinutes * 60_000, false, async () => {
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const [events, mrs] = await Promise.all([gl.myEvents(addDays(today, -1)), gl.myMergeRequestsUpdatedAfter(midnight)]);
    // after=вчора повертає й вчорашні події за UTC — лишаємо лише сьогоднішні за локальним часом
    return workedIssueIds(events.filter((e) => todayISO(new Date(e.created_at)) === today), mrs);
  });
}

/**
 * Коментарі в MR для задач (номер задачі → MR з коментарями).
 * Один запит на список MR + по запиту на кожен MR з коментарями. Ключ `tasks:` — скидається після екшенів.
 */
export async function getMrComments(s: Settings, issueIds: number[], force: Force = false): Promise<Record<number, MrComments[]>> {
  if (!isGitLabConfigured(s.gitlab) || issueIds.length === 0) return {};
  const gl = new GitLabClient(s.gitlab.url, s.gitlab.token);
  const key = `tasks:mrc:${[...issueIds].sort((a, b) => a - b).join(',')}`;
  return cached(key, s.data.cacheMinutes * 60_000, force, async () => {
    const [me, mrs] = await Promise.all([
      cached('gl:me', DAY, false, () => gl.currentUser()),
      gl.allOpenMergeRequests(s.gitlab.scope),
    ]);
    const out: Record<number, MrComments[]> = {};
    await Promise.all(issueIds.map(async (id) => {
      const list = await Promise.all(mrsForIssue(mrs, id)
        .filter((mr) => mr.user_notes_count > 0)
        .map(async (mr) => summarize(mr, await gl.mergeRequestNotes(mr.project_id, mr.iid), me.username)));
      if (list.length) out[id] = list;
    }));
    return out;
  });
}

/** «Взяти на себе» + повернення попередніх статусу й виконавця. */
export async function takeIssue(s: Settings, issueId: number): Promise<{ plan: UpdatePlan; undo: () => Promise<void> }> {
  const client = await getClient(s);
  const before = await client.issue(issueId);
  const plan = await runAction(s, issueId, takeAction(), {}, null);
  const undo = async (): Promise<void> => {
    try {
      await client.updateIssue(issueId, { status_id: before.status.id, assigned_to_id: before.assigned_to?.id ?? '' });
      const now = await client.issue(issueId);
      // Заборонений воркфлоу перехід Redmine пропускає мовчки
      if (now.status.id !== before.status.id || now.assigned_to?.id !== before.assigned_to?.id) {
        throw new Error(tr('#{0}: Redmine повернув не все — перевір статус і виконавця', issueId));
      }
    } finally {
      await cacheClear('tasks:');
    }
  };
  return { plan, undo };
}

/** Кастомні поля задач проєкту (кеш на день) — для вибору в налаштуваннях екшенів. */
export async function getProjectCustomFields(s: Settings, projectId: number): Promise<IdName[]> {
  const client = await getClient(s);
  return cached(`cfields:${projectId}`, DAY, false, () => client.projectCustomFields(projectId));
}

/**
 * Куди воркфлоу дозволяє перевести кожну задачу (id → статуси; null — Redmine не віддав, старіший за 5.0).
 * Окремий запит на задачу, кеш як у тасок; збій однієї задачі — null, кнопки не блокуються.
 */
export async function getAllowedStatuses(s: Settings, issueIds: number[]): Promise<Record<number, IssueStatus[] | null>> {
  const client = await getClient(s);
  const out: Record<number, IssueStatus[] | null> = {};
  await Promise.all(issueIds.map(async (id) => {
    try {
      out[id] = await cached(`tasks:allowed:${id}`, s.data.cacheMinutes * 60_000, false,
        async () => (await client.issue(id, true)).allowed_statuses ?? null);
    } catch {
      out[id] = null;
    }
  }));
  return out;
}

/** Задача повз кеш — щоб знати, які поля вже заповнені. */
export async function getFreshIssue(s: Settings, issueId: number): Promise<Issue> {
  return (await getClient(s)).issue(issueId);
}

/**
 * Запуск екшену: свіжа задача (з дозволеними переходами) → потрібні довідники → оновлення → PUT →
 * перечитати й попередити про поля, які Redmine мовчки не змінив.
 * answers — відповіді з форми за ключем `${зміна}:${номер}`.
 */
export async function runAction(
  s: Settings, issueId: number, action: TaskAction, answers: Record<string, string>, tpl: SubjectContext | null,
): Promise<UpdatePlan> {
  const client = await getClient(s);
  const issue = await client.issue(issueId, true);
  const kinds = new Set(action.changes.map((c) => (c.field.kind === 'std' ? c.field.field : c.value.kind)));
  const [me, statuses, members, versions, priorities, mrLinks] = await Promise.all([
    getMe(s),
    kinds.has('status') ? getStatuses(s) : [],
    kinds.has('assignee') || kinds.has('user') ? getProjectMembers(s, issue.project.id) : [],
    kinds.has('fixedVersion') ? client.projectVersions(String(issue.project.id)) : [],
    kinds.has('priority') ? cached('priorities', DAY, false, () => client.priorities()) : [],
    needsMr(action) && !hasManualMr(answers) ? findMergeRequests(s, issueId) : [],
  ]);
  // Напряму не пускає, а через проміжний статус — так: тоді два записи поспіль
  const hop = viaStatus(action, issue, statuses, issue.allowed_statuses);
  const ctx: ResolveContext = {
    me, statuses, members, versions, priorities, answers, mrLinks, tpl, allowed: hop ? null : issue.allowed_statuses ?? null,
  };
  const plan = buildUpdate(issue, action, ctx);
  if (plan.changes.length > 0) {
    // План уже побудований — усе, що могло зупинити екшен, перевірене до першого запису
    if (hop) await client.updateIssue(issueId, { status_id: hop.id });
    try {
      await client.updateIssue(issueId, plan.update);
    } catch (e) {
      if (!hop) throw e;
      await cacheClear('tasks:');
      throw new PartialError(tr('#{0} переведено в «{1}», але далі не вдалося: {2}', issueId, hop.name, errorMessage(e)));
    }
    const missed = unappliedChanges(plan, await client.issue(issueId));
    if (missed.length) plan.warnings.push(tr('Redmine не змінив: {0} — перевір права чи воркфлоу', missed.join(', ')));
  }
  await cacheClear('tasks:');
  return plan;
}
