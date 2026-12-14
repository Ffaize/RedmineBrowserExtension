/**
 * Звіт AsyncDaily за день у форматі команди: блоки «Задача / Статус / Блокери» + «План на сьогодні».
 * Чисті функції; буфер обміну й чернетка — у UI.
 */
import type { Issue, TimeEntry } from '../types/redmine';
import { round2 } from './format';
import { tr } from './i18n';
import { isMeetingSubject, type QuickTask } from './quickTasks';

export interface DailyItem {
  issue: Issue;
  hours: number;
  /** Унікальні непорожні коментарі записів, у порядку створення */
  comments: string[];
  /** Задача з шаблону мітингів — за замовчуванням не вмикається */
  meeting: boolean;
}

/** Блок задачі у звіті: статус і (необов’язково) блокери. */
export interface DailyBlock {
  issue: Issue;
  status: string;
  blockers: string;
}

/** Рядок плану: задача і що по ній робитиму (може бути порожнім). */
export interface PlanLine {
  issue: Issue;
  text: string;
}

export const SEPARATOR = '---';

/** Задачі дня в порядку першого запису; записи без задачі або з незавантаженою задачею пропускаються. */
export function dailyItems(
  entries: readonly TimeEntry[], date: string, issues: ReadonlyMap<number, Issue>, templates: readonly QuickTask[],
): DailyItem[] {
  const byId = new Map<number, DailyItem>();
  const sorted = entries
    .filter((e) => e.spent_on === date && e.issue)
    .sort((a, b) => a.created_on.localeCompare(b.created_on));
  for (const e of sorted) {
    const id = (e.issue as { id: number }).id;
    const issue = issues.get(id);
    if (!issue) continue;
    let item = byId.get(id);
    if (!item) {
      item = { issue, hours: 0, comments: [], meeting: isMeetingSubject(issue.subject, templates) };
      byId.set(id, item);
    }
    item.hours = round2(item.hours + e.hours);
    const c = e.comments.trim();
    if (c && !item.comments.includes(c)) item.comments.push(c);
  }
  return [...byId.values()];
}

/** Статус за замовчуванням — коментарі записів через «; ». */
export function defaultStatus(it: DailyItem): string {
  return it.comments.join('; ');
}

/** `Feature #56874: Тема - Проєкт - Redmine` — як заголовок сторінки задачі. */
export function issueTitle(i: Issue): string {
  return `${i.tracker.name} #${i.id}: ${i.subject} - ${i.project.name} - Redmine`;
}

/** Задачі «в роботі» для плану на сьогодні. */
export function isInProgress(i: Issue): boolean {
  return i.status.name.trim().toLowerCase() === 'in progress';
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Екранування + переноси рядків у полях стають `<br>`. */
const escLines = (s: string): string => esc(s).replace(/\n/g, '<br>');

/**
 * Текст (для перегляду й простих полів) і HTML (жирні мітки, номер задачі — посиланням):
 * ```
 * Задача: #56874 Тема
 * Статус: …
 * Блокери: …            (лише якщо заповнено)
 * ---
 * План на сьогодні:
 * #58206 Тема — що робитиму
 * ```
 */
export function buildDaily(blocks: readonly DailyBlock[], plan: readonly PlanLine[], baseUrl: string): { text: string; html: string } {
  const ref = (i: Issue): string => `#${i.id} ${i.subject}`;
  const link = (i: Issue): string => `<a href="${esc(`${baseUrl}/issues/${i.id}`)}">#${i.id}</a> ${esc(i.subject)}`;
  const text: string[] = [];
  const html: string[] = [];
  const sep = (): void => {
    if (text.length > 0) { text.push(SEPARATOR); html.push(SEPARATOR); }
  };
  for (const b of blocks) {
    sep();
    const status = b.status.trim();
    text.push(`${tr('Задача:')} ${ref(b.issue)}`, `${tr('Статус:')} ${status}`);
    html.push(`<b>${tr('Задача:')}</b> ${link(b.issue)}`, `<b>${tr('Статус:')}</b> ${escLines(status)}`);
    const blockers = b.blockers.trim();
    if (blockers) {
      text.push(`${tr('Блокери:')} ${blockers}`);
      html.push(`<b>${tr('Блокери:')}</b> ${escLines(blockers)}`);
    }
  }
  if (plan.length > 0) {
    sep();
    text.push(tr('План на сьогодні:'));
    html.push(`<b>${tr('План на сьогодні:')}</b>`);
    for (const p of plan) {
      const what = p.text.trim();
      text.push(what ? `${ref(p.issue)} — ${what}` : ref(p.issue));
      html.push(what ? `${link(p.issue)} — ${escLines(what)}` : link(p.issue));
    }
  }
  return { text: text.join('\n'), html: html.join('<br>') };
}
