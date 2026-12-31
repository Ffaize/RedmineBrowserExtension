/**
 * Агрегації записів часу. Чисті функції, без browser API.
 */
import type { TimeEntry } from '../types/redmine';
import {
  addDays, eachDay, endOfWeek, isWorkday, minDate, weeksOfMonth,
  type ISODate, type MonthKey,
} from './dates';
import { absencesOn, isActiveDay, isDayOff, normFor, type Absence, type NormConfig } from './absences';
import { round2 } from './format';
import { tr } from './i18n';
import { canLog, type LogRules } from './rules';
import type { OkMarks } from './settings';

export interface StatsConfig extends NormConfig {
  rules: LogRules;
}

export function sumHours(entries: readonly TimeEntry[]): number {
  return round2(entries.reduce((s, e) => s + e.hours, 0));
}

export function hoursByDay(entries: readonly TimeEntry[]): Map<ISODate, number> {
  const m = new Map<ISODate, number>();
  for (const e of entries) m.set(e.spent_on, round2((m.get(e.spent_on) ?? 0) + e.hours));
  return m;
}

export function entriesByDay(entries: readonly TimeEntry[]): Map<ISODate, TimeEntry[]> {
  const m = new Map<ISODate, TimeEntry[]>();
  for (const e of entries) {
    const list = m.get(e.spent_on);
    if (list) list.push(e);
    else m.set(e.spent_on, [e]);
  }
  for (const list of m.values()) list.sort((a, b) => a.id - b.id);
  return m;
}

export function inRange(entries: readonly TimeEntry[], from: ISODate, to: ISODate): TimeEntry[] {
  return entries.filter((e) => e.spent_on >= from && e.spent_on <= to);
}

/** Норма на день з урахуванням відсутностей і «Це норм»: позначений день не дає нестачі. */
export function dayNorm(date: ISODate, hours: number, cfg: StatsConfig, ok: OkMarks): number {
  const norm = normFor(date, cfg);
  return ok[date] ? Math.min(norm, hours) : norm;
}

export interface DaySummary {
  date: ISODate;
  hours: number;
  norm: number;
  /** Робочий день, у який я працюю (вихідний або відпустка цілий день — false) */
  workday: boolean;
  /** Відсутності в цей день (у вихідний — порожньо) */
  absences: Absence[];
  entries: TimeEntry[];
  /** День закритий для логування */
  closed: boolean;
  /** Позначка «Це норм» */
  ok: boolean;
  /** Нестача (0, якщо норму виконано або позначено) */
  missing: number;
}

export function summarizeDay(
  date: ISODate, byDay: Map<ISODate, TimeEntry[]>, cfg: StatsConfig, ok: OkMarks, now: Date,
): DaySummary {
  const entries = byDay.get(date) ?? [];
  const hours = sumHours(entries);
  const workday = isActiveDay(date, cfg);
  const norm = normFor(date, cfg);
  const isOk = Boolean(ok[date]);
  return {
    date, hours, norm, workday, entries,
    absences: isWorkday(date, cfg.workdays) ? absencesOn(date, cfg.absences ?? []) : [],
    closed: !canLog(date, now, cfg.rules, cfg.workdays),
    ok: isOk,
    missing: workday && !isOk ? round2(Math.max(0, norm - hours)) : 0,
  };
}

export interface WeekSummary {
  from: ISODate;
  to: ISODate;
  total: number;
  norm: number;
  days: DaySummary[];
  /** Максимум шкали смуг: max(норма, найдовший день) */
  scale: number;
}

/** День іде в суми й норму: до сьогодні — завжди, майбутній — лише коли на нього вже залоговано */
function isCounted(date: ISODate, today: ISODate, byDay: ReadonlyMap<ISODate, unknown>): boolean {
  return date <= today || byDay.has(date);
}

/**
 * Тижні місяця для огляду: з понеділка, обрізані межами місяця, новіші зверху (і тижні, і дні),
 * вихідні — завжди. Майбутні дні — лише з записами (залоговано наперед); тижні без жодного дня для показу
 * або лише з порожніми вихідними пропускаються.
 */
export function monthWeeks(
  entries: readonly TimeEntry[], key: MonthKey, today: ISODate, cfg: StatsConfig, ok: OkMarks, now: Date,
): WeekSummary[] {
  return buildWeeks(entries, weeksOfMonth(key), today, cfg, ok, now);
}

/** Те саме для довільного періоду (тижні з понеділка, обрізані межами періоду). */
export function rangeWeeks(
  entries: readonly TimeEntry[], from: ISODate, to: ISODate, today: ISODate, cfg: StatsConfig, ok: OkMarks, now: Date,
): WeekSummary[] {
  const ranges: { from: ISODate; to: ISODate }[] = [];
  for (let start = from; start <= to;) {
    const end = endOfWeek(start);
    ranges.push({ from: start, to: end < to ? end : to });
    start = addDays(end, 1);
  }
  return buildWeeks(entries, ranges, today, cfg, ok, now);
}

function buildWeeks(
  entries: readonly TimeEntry[], ranges: { from: ISODate; to: ISODate }[], today: ISODate, cfg: StatsConfig, ok: OkMarks, now: Date,
): WeekSummary[] {
  const byDay = entriesByDay(entries);
  const weeks: WeekSummary[] = [];
  for (const w of ranges) {
    // Новіші дні зверху; вихідні показуються завжди (без логів — спокійним рядком, не як нестача)
    const days = eachDay(w.from, w.to)
      .filter((d) => isCounted(d, today, byDay))
      .map((d) => summarizeDay(d, byDay, cfg, ok, now))
      .reverse();
    // Тиждень лише з вихідними без логів — порожня картка не потрібна
    if (!days.some((d) => d.workday || d.hours > 0 || d.absences.length > 0)) continue;
    const total = round2(days.reduce((s, d) => s + d.hours, 0));
    const norm = round2(days.reduce((s, d) => s + dayNorm(d.date, d.hours, cfg, ok), 0));
    const scale = Math.max(cfg.normHours, ...days.map((d) => d.hours), 0.01);
    weeks.push({ from: w.from, to: w.to, total, norm, days, scale });
  }
  return weeks.reverse();
}

export interface GroupRow {
  key: string;
  label: string;
  hours: number;
  count: number;
}

function groupBy(
  entries: readonly TimeEntry[], keyOf: (e: TimeEntry) => string, labelOf: (e: TimeEntry) => string,
): GroupRow[] {
  const m = new Map<string, GroupRow>();
  for (const e of entries) {
    const key = keyOf(e);
    const row = m.get(key);
    if (row) {
      row.hours = round2(row.hours + e.hours);
      row.count++;
    } else m.set(key, { key, label: labelOf(e), hours: round2(e.hours), count: 1 });
  }
  return [...m.values()].sort((a, b) => b.hours - a.hours || a.label.localeCompare(b.label));
}

export function byProject(entries: readonly TimeEntry[]): GroupRow[] {
  return groupBy(entries, (e) => String(e.project.id), (e) => e.project.name);
}

export function byActivity(entries: readonly TimeEntry[]): GroupRow[] {
  return groupBy(entries, (e) => String(e.activity.id), (e) => e.activity.name);
}

export const NO_ISSUE_KEY = 'none';
export const NO_ISSUE_LABEL = 'Без задачі';

/** Групування за задачею; записи без задачі — окремим рядком «Без задачі». */
export function byIssue(entries: readonly TimeEntry[]): GroupRow[] {
  return groupBy(
    entries,
    (e) => (e.issue ? String(e.issue.id) : NO_ISSUE_KEY),
    (e) => (e.issue ? `#${e.issue.id}` : tr(NO_ISSUE_LABEL)),
  );
}

/**
 * Стрік: кількість поспіль робочих днів із виконаною нормою (або «Це норм»),
 * рахуючи назад від сьогодні. Відпустка пропускається, як вихідний. Сьогодні враховується, лише якщо норму вже виконано.
 */
export function streak(
  byDay: Map<ISODate, number>, today: ISODate, cfg: StatsConfig, ok: OkMarks, limitDays = 400,
): number {
  if (!cfg.workdays.some(Boolean)) return 0;
  let count = 0;
  let d = today;
  const met = (date: ISODate): boolean => Boolean(ok[date]) || (byDay.get(date) ?? 0) >= normFor(date, cfg);
  if (isActiveDay(d, cfg) && met(d)) count++;
  for (let i = 0; i < limitDays; i++) {
    d = addDays(d, -1);
    if (!isActiveDay(d, cfg)) continue;
    if (!met(d)) break;
    count++;
  }
  return count;
}

/** Найдовший стрік у періоді. */
export function bestStreak(
  byDay: Map<ISODate, number>, from: ISODate, to: ISODate, cfg: StatsConfig, ok: OkMarks,
): number {
  let best = 0;
  let cur = 0;
  for (const d of eachDay(from, to)) {
    if (!isActiveDay(d, cfg)) continue;
    if (ok[d] || (byDay.get(d) ?? 0) >= normFor(d, cfg)) {
      cur++;
      best = Math.max(best, cur);
    } else cur = 0;
  }
  return best;
}

export interface PeriodKpis {
  total: number;
  /** Норма до сьогодні (включно) і за дні, залоговані наперед */
  norm: number;
  /** Повна норма до сьогодні (включно) і за дні, залоговані наперед: норма робочих днів мінус відсутності, без урахування «Це норм» */
  fullNorm: number;
  /** Повна норма за весь період (усі робочі дні мінус відсутності), без урахування «Це норм» */
  periodNorm: number;
  diff: number;
  avgPerWorkday: number;
  workdays: number;
  daysWithoutLogs: number;
  streak: number;
  bestStreak: number;
}

/**
 * KPI за період. Норма рахується до сьогодні й за майбутні дні з записами; «дні без логів» — робочі дні до вчора
 * з 0 год без позначки «Це норм».
 */
export function periodKpis(
  entries: readonly TimeEntry[], from: ISODate, to: ISODate, today: ISODate, cfg: StatsConfig, ok: OkMarks,
  allEntries: readonly TimeEntry[] = entries,
): PeriodKpis {
  const list = inRange(entries, from, to);
  const byDay = hoursByDay(list);
  const total = sumHours(list);
  const end = minDate(to, today);
  let norm = 0;
  let fullNorm = 0;
  let workdays = 0;
  let without = 0;
  // Максимум за період
  let periodNorm = 0;
  for (const d of eachDay(from, to)) {
    const full = normFor(d, cfg);
    periodNorm += full;
    if (!isCounted(d, today, byDay)) continue;
    const h = byDay.get(d) ?? 0;
    norm += dayNorm(d, h, cfg, ok);
    // Позначки «Це норм» повну норму не зменшують, відсутності — так
    fullNorm += full;
    if (!isActiveDay(d, cfg)) continue;
    workdays++;
    if (d < today && h === 0 && !ok[d]) without++;
  }
  norm = round2(norm);
  const allByDay = hoursByDay(allEntries);
  return {
    total,
    norm,
    fullNorm: round2(fullNorm),
    periodNorm: round2(periodNorm),
    diff: round2(total - norm),
    avgPerWorkday: workdays ? round2(total / workdays) : 0,
    workdays,
    daysWithoutLogs: without,
    streak: streak(allByDay, today, cfg, ok),
    bestStreak: from <= end ? bestStreak(allByDay, from, end, cfg, ok) : 0,
  };
}

/** Найчастіші значення годин у записах. */
export function frequentHours(entries: readonly TimeEntry[], n: number): number[] {
  const m = new Map<number, number>();
  for (const e of entries) {
    const h = round2(e.hours);
    m.set(h, (m.get(h) ?? 0) + 1);
  }
  return [...m.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, n)
    .map(([h]) => h)
    .sort((a, b) => a - b);
}

/** Унікальні задачі з записів, від найновіших. */
export function recentIssueIds(entries: readonly TimeEntry[]): number[] {
  const sorted = [...entries].sort(
    (a, b) => b.spent_on.localeCompare(a.spent_on) || b.updated_on.localeCompare(a.updated_on),
  );
  const out: number[] = [];
  for (const e of sorted) if (e.issue && !out.includes(e.issue.id)) out.push(e.issue.id);
  return out;
}

/** Години за задачею в конкретний день. */
export function issueHoursOnDay(entries: readonly TimeEntry[], date: ISODate): Map<number, number> {
  const m = new Map<number, number>();
  for (const e of entries) {
    if (e.spent_on !== date || !e.issue) continue;
    m.set(e.issue.id, round2((m.get(e.issue.id) ?? 0) + e.hours));
  }
  return m;
}

/** Останній день до `today` (строго), у який є записи. */
export function lastDayWithEntries(entries: readonly TimeEntry[], today: ISODate): ISODate | null {
  let best: ISODate | null = null;
  for (const e of entries) if (e.spent_on < today && (best === null || e.spent_on > best)) best = e.spent_on;
  return best;
}

export type HeatLevel = 'none' | 'zero' | 'low' | 'full' | 'ok' | 'off' | 'future';

/** Рівень клітинки хітмапу; відпустку видно й наперед. */
export function heatLevel(date: ISODate, hours: number, today: ISODate, cfg: StatsConfig, ok: OkMarks): HeatLevel {
  if (isDayOff(date, cfg)) return hours > 0 ? 'full' : 'off';
  if (date > today) return 'future';
  if (ok[date]) return 'ok';
  if (!isWorkday(date, cfg.workdays)) return hours > 0 ? 'full' : 'none';
  if (hours >= normFor(date, cfg)) return 'full';
  if (hours > 0) return 'low';
  return date === today ? 'none' : 'zero';
}
