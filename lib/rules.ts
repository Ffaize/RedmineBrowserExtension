/**
 * Правила логування: які дати відкриті, дедлайни, ліміт на запис, розбиття.
 * Чисті функції, без browser API.
 */
import {
  addDays, addMonths, atTime, endOfDay, isWorkday, monthKey, todayISO,
  type ISODate, type MonthKey, type Workdays,
} from './dates';
import { round2 } from './format';

export interface LogRules {
  /** Максимум годин за один запис */
  maxPerEntry: number;
  /** Скільки днів назад можна логувати */
  backDays: number;
  /** Як рахувати дні назад */
  backMode: 'calendar' | 'workdays';
  /** Число наступного місяця, коли закривається попередній */
  closeDay: number;
  /** Час закриття `HH:MM` */
  closeTime: string;
}

export const DEFAULT_RULES: LogRules = {
  maxPerEntry: 4,
  backDays: 2,
  backMode: 'calendar',
  closeDay: 1,
  closeTime: '12:00',
};

/** Момент, коли місяць `key` закривається: closeDay наступного місяця о closeTime. */
export function closeMoment(key: MonthKey, rules: LogRules): Date {
  const next = addMonths(key, 1);
  const day = Math.min(Math.max(1, Math.floor(rules.closeDay)), 28);
  const iso = `${next}-${String(day).padStart(2, '0')}`;
  return atTime(iso, rules.closeTime);
}

/** Найраніша дата, яку можна логувати сьогодні за правилом «днів назад». */
export function earliestByBackDays(today: ISODate, rules: LogRules, workdays: Workdays): ISODate {
  const n = Math.max(0, Math.floor(rules.backDays));
  if (rules.backMode === 'calendar' || !workdays.some(Boolean)) return addDays(today, -n);
  let d = today;
  let left = n;
  while (left > 0) {
    d = addDays(d, -1);
    if (isWorkday(d, workdays)) left--;
  }
  return d;
}

/** Чи можна логувати на дату `date` у момент `now`. Майбутні дні відкриті завжди (логування наперед — з календаря). */
export function canLog(date: ISODate, now: Date, rules: LogRules, workdays: Workdays): boolean {
  const today = todayISO(now);
  if (date < earliestByBackDays(today, rules, workdays)) return false;
  return now.getTime() < closeMoment(monthKey(date), rules).getTime();
}

/** Останній календарний день, у який ще можна логувати `date` за правилом «днів назад». */
export function lastDayByBackDays(date: ISODate, rules: LogRules, workdays: Workdays): ISODate {
  let last = date;
  for (let i = 1; i <= 62; i++) {
    const t = addDays(date, i);
    if (earliestByBackDays(t, rules, workdays) <= date) last = t;
    else break;
  }
  return last;
}

/** Дедлайн для дати: min(кінець дня (date + backDays), closeMoment(місяць date)). */
export function deadline(date: ISODate, rules: LogRules, workdays: Workdays): Date {
  const byBack = endOfDay(lastDayByBackDays(date, rules, workdays));
  const byMonth = closeMoment(monthKey(date), rules);
  return byBack.getTime() < byMonth.getTime() ? byBack : byMonth;
}

/**
 * Відкриті для логування дати (новіші першими): сьогодні й дні назад.
 * `ahead` — дата, на яку відкрито форму: майбутня (обрана в календарі) теж потрапляє у список.
 */
export function openDates(now: Date, rules: LogRules, workdays: Workdays, ahead?: ISODate): ISODate[] {
  const today = todayISO(now);
  const out: ISODate[] = ahead && ahead > today ? [ahead] : [];
  const from = earliestByBackDays(today, rules, workdays);
  for (let d = today; d >= from; d = addDays(d, -1)) {
    if (canLog(d, now, rules, workdays)) out.push(d);
  }
  return out;
}

/** Розбиття годин на записи не більше `max`: 6 → [4, 2]. */
export function splitHours(hours: number, max: number): number[] {
  const total = round2(hours);
  if (total <= 0) return [];
  if (!(max > 0) || total <= max) return [total];
  const out: number[] = [];
  let left = total;
  while (left > 0) {
    const part = round2(Math.min(max, left));
    out.push(part);
    left = round2(left - part);
  }
  return out;
}

