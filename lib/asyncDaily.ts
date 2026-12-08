/**
 * Звіт AsyncDaily за день: задачі з коментарями записів + план (задачі In Progress).
 * Чисті функції; буфер обміну — у UI.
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

export const SEPARATOR = '------------';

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

/** `Feature #56874: Тема - Проєкт - Redmine` — як заголовок сторінки задачі. */
export function issueTitle(i: Issue): string {
  return `${i.tracker.name} #${i.id}: ${i.subject} - ${i.project.name} - Redmine`;
}

/** Задачі «в роботі» для плану на сьогодні. */
export function isInProgress(i: Issue): boolean {
  return i.status.name.trim().toLowerCase() === 'in progress';
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Текст (для перегляду й простих полів) і HTML (жирні мітки, задачі — посиланнями). */
export function buildDaily(items: readonly DailyItem[], plan: readonly Issue[], baseUrl: string): { text: string; html: string } {
  const url = (i: Issue): string => `${baseUrl}/issues/${i.id}`;
  const link = (i: Issue): string => `<a href="${esc(url(i))}">${esc(issueTitle(i))}</a>`;
  const text: string[] = [];
  const html: string[] = [];
  items.forEach((it, n) => {
    if (n > 0) { text.push(SEPARATOR); html.push(SEPARATOR); }
    const status = it.comments.join('; ');
    text.push(`${tr('Задача:')} ${issueTitle(it.issue)}`, `${tr('Статус:')} ${status}`);
    html.push(`<b>${tr('Задача:')}</b> ${link(it.issue)}`, `<b>${tr('Статус:')}</b> ${esc(status)}`);
  });
  if (plan.length > 0) {
    if (items.length > 0) { text.push(SEPARATOR); html.push(SEPARATOR); }
    text.push(`${tr('План на сьогодні:')} ${plan.map(issueTitle).join('; ')}`);
    html.push(`<b>${tr('План на сьогодні:')}</b> ${plan.map(link).join('; ')}`);
  }
  return { text: text.join('\n'), html: html.join('<br>') };
}
