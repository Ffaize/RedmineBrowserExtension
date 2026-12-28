/**
 * Сповіщення про таски: знімок моїх задач у storage → порівняння зі свіжим станом → події.
 * Хто саме змінив задачу, видно з її історії (journals): своє не сповіщаємо.
 */
import type { IdName, Issue, IssueStatus, Journal } from '../types/redmine';
import { getClient, getMe, getMyTasks, getStatuses, issuesBy } from './data';
import { isActiveDay, type Absence } from './absences';
import { atTime, todayISO } from './dates';
import { blockersOf } from './issueGraph';
import { statsConfig, type DueNotification } from './notifications';
import type { Settings } from './settings';
import { clearTaskWatch, loadAbsences, loadTaskWatch, saveTaskWatch } from './storage';
import { splitByAssignee } from './taskActions';
import { tr } from './i18n';

export interface WatchedTask {
  /** updated_on задачі: новіші записи історії — нові для нас */
  updated: string;
  status: IdName;
  /** Відкриті блокери */
  blockers: number[];
}

export interface TaskWatch {
  /** Адреса Redmine + користувач: інший акаунт — починаємо спочатку */
  owner: string;
  at: number;
  tasks: Record<number, WatchedTask>;
}

export interface TaskEvent { id: number; kind: 'assigned' | 'status' | 'comment' | 'unblocked'; title: string; message: string }

/** Понад стільки подій за раз — одне зведене сповіщення. */
const MAX_SEPARATE = 3;
const GROUP_LINES = 4;
const COMMENT_LENGTH = 140;
/** Запас на різницю годинників комп'ютера й сервера. */
const CLOCK_SKEW_MS = 10 * 60_000;

const wantsAny = (s: Settings): boolean => {
  const { assigned, status, comments, unblocked } = s.alerts.tasks;
  return assigned || status || comments || unblocked;
};

/** Робочий день (не відпустка) і час у межах «з–до» (з пізнішим «з», ніж «до», — через північ). */
export function inWatchHours(s: Settings, now: Date, absences: readonly Absence[] = []): boolean {
  const today = todayISO(now);
  if (!isActiveDay(today, statsConfig(s, absences))) return false;
  const from = atTime(today, s.alerts.tasks.from);
  const to = atTime(today, s.alerts.tasks.to);
  return from < to ? now >= from && now < to : now >= from || now < to;
}

const lastChange = (issue: Issue, field: string): Journal | undefined =>
  (issue.journals ?? []).filter((j) => j.details.some((d) => d.property === 'attr' && d.name === field)).pop();

function commentText(list: Journal[]): string {
  const last = list[list.length - 1] as Journal; // викликаємо лише для непорожнього
  const text = (last.notes as string).replace(/\s+/g, ' ').trim();
  return `${last.user.name}: ${text.length > COMMENT_LENGTH ? `${text.slice(0, COMMENT_LENGTH).trimEnd()}…` : text}`;
}

/** Подія однієї моєї задачі (issue — з історією); prev — її стан у знімку, since — коли його зроблено. */
export function issueEvent(issue: Issue, prev: WatchedTask | undefined, since: number, meId: number, s: Settings, statuses: IssueStatus[]): TaskEvent | null {
  const want = s.alerts.tasks;
  const { id, subject } = issue;
  if (!prev) {
    const change = lastChange(issue, 'assigned_to_id');
    const by = change?.user ?? issue.author;
    const at = change?.created_on ?? issue.created_on;
    // Призначена давно, але в списку з'явилась лише тепер — її перевідкрили: далі як зміна статусу
    if (at && Date.parse(at) >= since - CLOCK_SKEW_MS) {
      if (!want.assigned || by?.id === meId) return null;
      return { id, kind: 'assigned', title: tr('На тебе призначили #{0}', id), message: by ? `${subject} · ${by.name}` : subject };
    }
  }
  const isNew = (j: Journal): boolean => (prev ? j.created_on > prev.updated : Date.parse(j.created_on) >= since - CLOCK_SKEW_MS);
  const comments = want.comments ? (issue.journals ?? []).filter((j) => isNew(j) && j.user.id !== meId && j.notes?.trim()) : [];

  const change = lastChange(issue, 'status_id');
  if (want.status && change && isNew(change) && change.user.id !== meId && prev?.status.id !== issue.status.id) {
    const old = change.details.find((d) => d.name === 'status_id')?.old_value;
    const from = prev?.status.name ?? statuses.find((x) => String(x.id) === old)?.name ?? '…';
    return {
      id, kind: 'status', title: `#${id}: ${from} → ${issue.status.name}`,
      message: [`${subject} · ${change.user.name}`, ...(comments.length ? [commentText(comments)] : [])].join('\n'),
    };
  }
  if (!comments.length) return null;
  return {
    id, kind: 'comment', message: `${subject}\n${commentText(comments)}`,
    title: comments.length > 1 ? tr('#{0}: нових коментарів — {1}', id, comments.length) : tr('#{0}: новий коментар', id),
  };
}

/** До трьох подій — окремими сповіщеннями, більше — одним. Ключ каже, що відкрити по кліку. */
export function taskNotifications(events: TaskEvent[], now: number): DueNotification[] {
  if (events.length <= MAX_SEPARATE) {
    return events.map((e) => ({ key: `task:${e.id}:${e.kind}:${now}`, title: e.title, message: e.message }));
  }
  const lines = events.slice(0, GROUP_LINES).map((e) => e.title);
  return [{ key: `tasks:${now}`, title: tr('Змін у тасках: {0}', events.length), message: [...lines, ...(events.length > GROUP_LINES ? ['…'] : [])].join('\n') }];
}

/** Номер задачі з ключа сповіщення (null — це не про одну задачу). */
export function notifiedIssue(key: string): number | null {
  const m = /^task:(\d+):/.exec(key);
  return m ? Number(m[1]) : null;
}

/**
 * Перевірити таски, якщо настав час (робочі години, не частіше за «оновлення» з налаштувань).
 * Поза робочим часом знімок не чіпаємо — усе, що сталось, прийде з першою ранковою перевіркою.
 * Помилка летить нагору, знімок лишається старим: події не губляться.
 */
export async function checkTasks(s: Settings, now: Date): Promise<DueNotification[]> {
  if (!wantsAny(s)) {
    // Увімкнуть знову — почнемо зі свіжого знімка, а не вивалимо все пропущене
    await clearTaskWatch();
    return [];
  }
  const prev = await loadTaskWatch();
  if (!inWatchHours(s, now, await loadAbsences()) || (prev && Math.abs(now.getTime() - prev.at) < s.view.refreshMinutes * 60_000)) return [];

  const client = await getClient(s);
  const [list, me, statuses] = await Promise.all([getMyTasks(s, true), getMe(s), getStatuses(s)]);
  const closed = new Set(statuses.filter((x) => x.is_closed).map((x) => x.id));
  const mine = await issuesBy(client, 'ids', splitByAssignee(list, me.id).mine.map((i) => i.id));
  const owner = `${s.url}|${me.id}`;
  const old = prev?.owner === owner ? prev : null;

  const blockerIds = new Set(mine.flatMap((i) => [...blockersOf(i), ...(old?.tasks[i.id]?.blockers ?? [])]));
  const blockers = new Map((await issuesBy(client, 'ids', [...blockerIds])).map((i) => [i.id, i]));
  const isOpen = (id: number): boolean => { const b = blockers.get(id); return b !== undefined && !closed.has(b.status.id); };
  const next: TaskWatch = { owner, at: now.getTime(), tasks: {} };
  const remember = (i: Issue, open: number[]): void => { next.tasks[i.id] = { updated: i.updated_on, status: i.status, blockers: open }; };
  for (const i of mine) remember(i, blockersOf(i).filter(isOpen));

  const events: TaskEvent[] = [];
  if (old) {
    // Зникла зі списку відкритих, але досі на мені — її закрили
    const gone = await issuesBy(client, 'ids', Object.keys(old.tasks).map(Number).filter((id) => !next.tasks[id]));
    const changed = [...mine.filter((i) => old.tasks[i.id]?.updated !== i.updated_on), ...gone.filter((i) => i.assigned_to?.id === me.id)];
    const add = (e: TaskEvent | null): void => { if (e) events.push(e); };

    for (const issue of await Promise.all(changed.map((i) => client.issueHistory(i.id)))) {
      add(issueEvent(issue, old.tasks[issue.id], old.at, me.id, s, statuses));
      // Історія свіжіша за список: інакше щойно показане прийшло б ще раз
      const seen = next.tasks[issue.id];
      if (seen) remember(issue, seen.blockers);
    }

    for (const i of s.alerts.tasks.unblocked ? mine : []) {
      const done = next.tasks[i.id]?.blockers.length ? [] : (old.tasks[i.id]?.blockers ?? []).filter((id) => blockers.has(id) && !isOpen(id));
      const by = (await Promise.all(done.map((id) => client.issueHistory(id)))).map((b) => lastChange(b, 'status_id')?.user.id);
      // Блокер закрив я сам — і так знаю
      if (by.some((id) => id !== me.id)) add({ id: i.id, kind: 'unblocked', title: tr('#{0} розблоковано — можна братися', i.id), message: i.subject });
    }
  }
  await saveTaskWatch(next);
  return taskNotifications(events, now.getTime());
}
