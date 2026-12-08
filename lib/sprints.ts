/**
 * Спринти і версії за розкладом: опорний спринт + тривалість.
 * Версія = кілька спринтів, останній — стабілізація; реліз — наступний день після останнього спринту.
 * Вручну задається правило (назва першої версії, її перший спринт, спринтів у версії) — решта версій рахується.
 */
import { addDays, diffDays, workdaysBetween, type ISODate, type Workdays } from './dates';

export interface SprintSchedule {
  anchorSprint: number;
  /** Дата початку опорного спринту */
  anchorStart: ISODate;
  lengthDays: number;
}

export interface VersionDef {
  name: string;
  firstSprint: number;
  lastSprint: number;
  /** Дата релізу; якщо не задано — наступний день після останнього спринту */
  release?: ISODate;
}

export interface Sprint {
  number: number;
  start: ISODate;
  end: ISODate;
}

export type Stage = 'development' | 'stabilization';

export const DEFAULT_SCHEDULE: SprintSchedule = {
  anchorSprint: 102,
  anchorStart: '2026-11-10',
  lengthDays: 14,
};

/** Правило версій: від версії `name` зі спринту `firstSprint` кожна наступна — через `sprintsPerVersion` спринтів, останнє число назви +1. */
export interface VersionRule {
  name: string;
  firstSprint: number;
  sprintsPerVersion: number;
}

export const DEFAULT_VERSION_RULE: VersionRule = { name: '3.9.96', firstSprint: 102, sprintsPerVersion: 3 };

/** Скільки версій рахувати назад і вперед від опорної */
const RULE_BACK = 50;
const RULE_AHEAD = 100;

/**
 * Версії за правилом: 3.9.96 (S102–104) → 3.9.97 (S105–107) → … → 3.9.100; назад — до 3.9.0 або спринту 1.
 * Назва без числа в кінці — лише сама опорна версія.
 */
export function ruleVersions(rule: VersionRule): VersionDef[] {
  const per = Math.max(1, Math.floor(rule.sprintsPerVersion));
  const m = /^(.*?)(\d+)$/.exec(rule.name.trim());
  const at = (k: number): VersionDef => {
    const firstSprint = rule.firstSprint + k * per;
    return { name: m ? `${m[1]}${Number(m[2]) + k}` : rule.name.trim(), firstSprint, lastSprint: firstSprint + per - 1 };
  };
  if (!m) return [at(0)];
  const out: VersionDef[] = [];
  for (let k = -Math.min(RULE_BACK, Number(m[2])); k <= RULE_AHEAD; k++) {
    const v = at(k);
    if (v.firstSprint >= 1) out.push(v);
  }
  return out;
}

/** Правило з колишнього ручного списку: остання версія списку стає опорною. */
export function ruleFromVersions(list: readonly VersionDef[]): VersionRule | null {
  const last = list[list.length - 1];
  if (!last || !last.name.trim()) return null;
  return { name: last.name.trim(), firstSprint: last.firstSprint, sprintsPerVersion: Math.max(1, last.lastSprint - last.firstSprint + 1) };
}

export function sprintByNumber(n: number, s: SprintSchedule): Sprint {
  const len = Math.max(1, Math.floor(s.lengthDays));
  const start = addDays(s.anchorStart, (n - s.anchorSprint) * len);
  return { number: n, start, end: addDays(start, len - 1) };
}

export function sprintFor(date: ISODate, s: SprintSchedule): Sprint {
  const len = Math.max(1, Math.floor(s.lengthDays));
  const offset = Math.floor(diffDays(s.anchorStart, date) / len);
  return sprintByNumber(s.anchorSprint + offset, s);
}

/** Типова версія: 2 спринти розробки + 1 стабілізація. */
export const SPRINTS_PER_VERSION = 3;

/** Назва через `steps` версій: збільшує останнє число (3.9.97 → 3.9.98, 3.9.99 → 3.9.100); без числа в кінці — undefined. */
export function nextVersionName(name: string, steps = 1): string | undefined {
  const m = /^(.*?)(\d+)$/.exec(name);
  if (!m) return undefined;
  // обидві групи обов'язкові в регулярці, тож при збігу завжди рядки
  const [, prefix, num] = m as unknown as [string, string, string];
  return prefix + String(Number(num) + steps).padStart(num.length, '0');
}

/**
 * Версія для спринту. Явно задані версії мають пріоритет; після останньої з них версії
 * продовжуються автоматично по SPRINTS_PER_VERSION спринтів з наступним номером і релізом
 * наступного дня після останнього спринту. Прогалини між заданими версіями не заповнюються.
 */
export function versionFor(sprint: number, versions: readonly VersionDef[]): VersionDef | undefined {
  const found = versions.find((v) => sprint >= v.firstSprint && sprint <= v.lastSprint);
  if (found || versions.length === 0) return found;
  const last = versions.reduce((a, b) => (b.lastSprint > a.lastSprint ? b : a));
  if (sprint <= last.lastSprint) return undefined;
  const steps = Math.ceil((sprint - last.lastSprint) / SPRINTS_PER_VERSION);
  const name = nextVersionName(last.name, steps);
  if (name === undefined) return undefined;
  const firstSprint = last.lastSprint + (steps - 1) * SPRINTS_PER_VERSION + 1;
  return { name, firstSprint, lastSprint: firstSprint + SPRINTS_PER_VERSION - 1 };
}

export function releaseDate(v: VersionDef, s: SprintSchedule): ISODate {
  return v.release ?? addDays(sprintByNumber(v.lastSprint, s).end, 1);
}

export function stageFor(date: ISODate, s: SprintSchedule, versions: readonly VersionDef[]): Stage | undefined {
  const sp = sprintFor(date, s);
  const v = versionFor(sp.number, versions);
  if (!v) return undefined;
  return sp.number === v.lastSprint && v.lastSprint > v.firstSprint ? 'stabilization' : 'development';
}

/** Номер робочого дня в спринті (з 1) і кількість робочих днів. */
export function workdayIndexInSprint(
  date: ISODate, s: SprintSchedule, workdays: Workdays,
): { index: number; total: number } {
  const sp = sprintFor(date, s);
  const all = workdaysBetween(sp.start, sp.end, workdays);
  const index = all.filter((d) => d <= date).length;
  return { index, total: all.length };
}

export interface SprintContext {
  sprint: Sprint;
  version?: VersionDef;
  stage?: Stage;
  workdayIndex: number;
  workdayTotal: number;
  release?: ISODate;
}

export function sprintContext(
  date: ISODate, s: SprintSchedule, versions: readonly VersionDef[], workdays: Workdays,
): SprintContext {
  const sprint = sprintFor(date, s);
  const version = versionFor(sprint.number, versions);
  const { index, total } = workdayIndexInSprint(date, s, workdays);
  return {
    sprint,
    version,
    stage: stageFor(date, s, versions),
    workdayIndex: index,
    workdayTotal: total,
    release: version ? releaseDate(version, s) : undefined,
  };
}

/**
 * Версії з Redmine: ім'я + due_date → визначаємо спринти за датою релізу.
 * Версія охоплює спринти від наступного після попередньої версії до спринту, що закінчується перед релізом.
 */
export function versionsFromRedmine(
  list: readonly { name: string; due_date?: string | null }[], s: SprintSchedule,
): VersionDef[] {
  const dated = list
    .filter((v): v is { name: string; due_date: string } => typeof v.due_date === 'string' && v.due_date !== '')
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  const out: VersionDef[] = [];
  let prevLast: number | null = null;
  for (const v of dated) {
    const last = sprintFor(addDays(v.due_date, -1), s).number;
    const first = prevLast === null ? last : prevLast + 1;
    if (first <= last) out.push({ name: v.name, firstSprint: first, lastSprint: last, release: v.due_date });
    prevLast = last;
  }
  return out;
}
