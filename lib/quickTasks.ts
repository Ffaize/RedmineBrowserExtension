/**
 * Шаблони мітингів: підстановка змінних у тему задачі, що спитати, видимість.
 * Чисті функції.
 */
import { parseTime, weekdayIndex, type ISODate } from './dates';
import { round2 } from './format';
import { tr } from './i18n';

export type QuickVisibility =
  | { kind: 'always' }
  | { kind: 'firstDays'; days: number }
  | { kind: 'lastDays'; days: number }
  | { kind: 'weekdays'; days: number[] };

export interface QuickTask {
  id: string;
  name: string;
  /** Тема задачі в Redmine зі змінними {sprint}, {sprint+1}, {sprint-1}, {version} */
  subject: string;
  /** null — спитати */
  hours: number | null;
  /** '' — спитати */
  comment: string;
  /** Назва трекера (необов'язково) — звужує пошук задачі */
  trackerName: string;
  /** Ідентифікатор проєкту (необов'язково) */
  projectId: string;
  /** Активність; null — остання / за замовчуванням */
  activityId: number | null;
  /** 'range' — питати інтервал з–до */
  mode: 'simple' | 'range';
  visibility: QuickVisibility;
  enabled: boolean;
}

export type MissingField = 'hours' | 'comment' | 'range';

export const DEFAULT_QUICK_TASKS: QuickTask[] = [
  qt('daily', 'Дейлі', 'Internal Meetings S{sprint}', 0.5, 'Daily'),
  qt('demo', 'Демо', 'Internal Demo S{sprint}', 1, 'Sprint demo'),
  qt('planning', 'Планування', 'Internal Planning S{sprint}', null, 'Sprint planning'),
  qt('intro', 'Інтро до наступного спринту', 'Introduction to Sprint {sprint+1}', 0.5, ''),
  qt('retro', 'Ретро попереднього спринту', 'Retrospective S{sprint-1}', 1, 'Retrospective'),
  {
    ...qt('alert', 'Повітряна тривога', 'Air raid alert S{sprint}', null, 'Повітряна тривога'),
    trackerName: 'Operational Activity',
    mode: 'range',
  },
];

function qt(id: string, name: string, subject: string, hours: number | null, comment: string): QuickTask {
  return {
    id, name, subject, hours, comment,
    trackerName: '', projectId: '', activityId: null, mode: 'simple',
    visibility: { kind: 'always' }, enabled: true,
  };
}

export interface SubjectContext {
  sprint: number;
  version?: string;
}

/** `Retrospective S{sprint-1}` + sprint 103 → `Retrospective S102`. */
export function renderSubject(template: string, ctx: SubjectContext): string {
  return template.replace(/\{\s*(sprint|version)\s*(?:([+-])\s*(\d+))?\s*\}/g, (_m, name: string, sign?: string, num?: string) => {
    if (name === 'version') return ctx.version ?? '';
    const delta = sign && num ? (sign === '-' ? -Number(num) : Number(num)) : 0;
    return String(ctx.sprint + delta);
  });
}

/** Що треба спитати перед логуванням. Порожній масив — логування в 1 клік. */
export function missingFields(t: QuickTask): MissingField[] {
  const out: MissingField[] = [];
  if (t.mode === 'range') out.push('range');
  else if (t.hours === null || !(t.hours > 0)) out.push('hours');
  if (t.comment.trim() === '') out.push('comment');
  return out;
}

export function isOneClick(t: QuickTask): boolean {
  return missingFields(t).length === 0;
}

export interface VisibilityContext {
  date: ISODate;
  /** Номер робочого дня у спринті з 1 */
  workdayIndex: number;
  workdayTotal: number;
}

export function isVisible(t: QuickTask, ctx: VisibilityContext): boolean {
  if (!t.enabled) return false;
  const v = t.visibility;
  switch (v.kind) {
    case 'always':
      return true;
    case 'firstDays':
      return ctx.workdayIndex >= 1 && ctx.workdayIndex <= v.days;
    case 'lastDays':
      return ctx.workdayIndex > ctx.workdayTotal - v.days;
    case 'weekdays':
      return v.days.includes(weekdayIndex(ctx.date));
  }
}

/** Години з інтервалу `HH:MM`–`HH:MM`; null, якщо невалідно. */
export function rangeHours(from: string, to: string): number | null {
  const a = parseTime(from);
  const b = parseTime(to);
  if (Number.isNaN(a) || Number.isNaN(b) || b <= a) return null;
  return round2((b - a) / 60);
}

/**
 * Чи тема задачі — один із шаблонів мітингів (з будь-яким спринтом / версією).
 * `Internal Meetings S{sprint}` збігається з `Internal Meetings S101`, `internal  meetings s7`.
 */
export function isMeetingSubject(subject: string, templates: readonly QuickTask[]): boolean {
  const norm = (s: string): string => s.trim().replace(/\s+/g, ' ');
  return templates.some((t) => {
    const parts = norm(t.subject).split(/\{\s*(?:sprint|version)\s*(?:[+-]\s*\d+)?\s*\}/);
    const body = parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\w.]+');
    return new RegExp(`^${body}$`, 'i').test(norm(subject));
  });
}

/** Пошук задачі з точною темою (без урахування регістру й зайвих пробілів). */
export function matchIssueBySubject<T extends { subject: string; updated_on?: string }>(
  issues: readonly T[], subject: string,
): T | undefined {
  const norm = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase();
  const target = norm(subject);
  return issues
    .filter((i) => norm(i.subject) === target)
    .sort((a, b) => (b.updated_on ?? '').localeCompare(a.updated_on ?? ''))[0];
}

/** Підпис: що буде залоговано або що спитаємо. */
export function describeTask(t: QuickTask): string {
  const missing = missingFields(t);
  // нічого не бракує ⇒ години задані (інакше було б 'hours' або 'range')
  if (missing.length === 0) return tr('{0} год · «{1}»', t.hours as number, t.comment);
  const parts: string[] = [];
  if (missing.includes('range')) parts.push(tr('спитає з–до'));
  if (missing.includes('hours')) parts.push(tr('спитає години'));
  if (missing.includes('comment')) parts.push(tr('спитає коментар'));
  const known: string[] = [];
  if (t.mode !== 'range' && t.hours) known.push(tr('{0} год', t.hours));
  if (t.comment) known.push(`«${t.comment}»`);
  return [...known, ...parts].join(' · ');
}

export function newQuickTaskId(): string {
  return `qt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
