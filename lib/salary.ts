/**
 * Приблизна зарплата за місяць: ставка в $ × залоговані години × курс НБУ на останній день місяця (на руки).
 * Аванс — частина окладу за робочі дні першої половини місяця мінус податки; решта — друга виплата.
 * Чисті функції, без I/O. Суми ніде не зберігаються: рахуються щоразу з налаштувань.
 */
import { absencesOn, isActiveDay, type Absence } from './absences';
import { addMonths, eachDay, isWorkday, minDate, monthEnd, monthKey, monthStart, type ISODate, type MonthKey } from './dates';
import { round2 } from './format';
import { getLang } from './i18n';
import type { OkMarks } from './settings';
import { dayNorm, hoursByDay, type StatsConfig } from './stats';
import type { TimeEntry } from '../types/redmine';

export interface SalarySettings {
  /** Ставка на руки, $ за годину; 0 — розрахунок вимкнено */
  rate: number;
  /** Оклад до податків, грн; 0 — без авансу */
  base: number;
  /** Податки з окладу, % (лише для авансу) */
  tax: number;
}

export const DEFAULT_SALARY: SalarySettings = { rate: 0, base: 0, tax: 23 };

/** Останній день місяця, роботу за який покриває аванс. */
const ADVANCE_DAY = 15;

export interface SalaryEstimate {
  /** Залоговано за місяць */
  hours: number;
  /** Залоговане + норма днів, що лишились (з сьогоднішнім) */
  forecastHours: number;
  earned: number;
  forecast: number;
  advance: number;
  /** Друга виплата: прогноз мінус аванс */
  rest: number;
  /** Календарні дні відпустки в місяці, з вихідними */
  vacationDays: number;
  /** Місяць минув: прогноз = залоговане */
  over: boolean;
}

/** На яку дату брати курс: останній день місяця, а поки він не настав — сьогодні. */
export function salaryRateDate(month: MonthKey, today: ISODate): ISODate {
  return minDate(monthEnd(month), today);
}

export function estimateSalary(
  entries: readonly TimeEntry[], month: MonthKey, today: ISODate, cfg: StatsConfig, ok: OkMarks, s: SalarySettings, usd: number,
): SalaryEstimate {
  const byDay = hoursByDay(entries);
  let hours = 0;
  let forecastHours = 0;
  let workdays = 0;
  let advanceDays = 0;
  for (const d of eachDay(monthStart(month), monthEnd(month))) {
    const h = byDay.get(d) ?? 0;
    hours += h;
    forecastHours += d < today ? h : Math.max(h, dayNorm(d, h, cfg, ok));
    if (!isWorkday(d, cfg.workdays)) continue;
    workdays++;
    if (Number(d.slice(8)) <= ADVANCE_DAY && isActiveDay(d, cfg)) advanceDays++;
  }
  const pay = (h: number): number => round2(h * s.rate * usd);
  const forecast = pay(forecastHours);
  // Без робочих днів advanceDays теж 0
  const advance = round2(((s.base * advanceDays) / Math.max(1, workdays)) * (1 - s.tax / 100));
  return {
    hours: round2(hours),
    forecastHours: round2(forecastHours),
    earned: pay(hours),
    forecast,
    advance,
    rest: Math.max(0, round2(forecast - advance)),
    vacationDays: vacationDays(month, cfg.absences ?? []),
    over: monthEnd(month) < today,
  };
}

/** Календарні дні відпустки в місяці (вихідні всередині теж); частина дня відпусткою не вважається. */
export function vacationDays(month: MonthKey, absences: readonly Absence[]): number {
  return eachDay(monthStart(month), monthEnd(month))
    .filter((d) => absencesOn(d, absences).some((a) => a.kind === 'vacation' && a.part === 'day')).length;
}

/** 12 місяців перед місяцем відпустки; поточний і майбутні не беремо — вони ще не закінчились. */
export function averageMonths(month: MonthKey, today: ISODate): MonthKey[] {
  const end = month < monthKey(today) ? month : monthKey(today);
  return Array.from({ length: 12 }, (_, i) => addMonths(end, i - 12));
}

export interface MonthPay {
  month: MonthKey;
  hours: number;
  /** Курс на останній день місяця */
  usd: number;
}

/**
 * Середньоденна на руки: зароблене за місяці / їх календарні дні. Місяці до першого запису (ще не працював) не рахуються,
 * дні минулих відпусток — теж: за них платили окремо. null — записів немає.
 */
export function averageDaily(history: readonly MonthPay[], absences: readonly Absence[], rate: number): number | null {
  const first = history.findIndex((m) => m.hours > 0);
  if (first < 0) return null;
  let money = 0;
  let days = 0;
  for (const m of history.slice(first)) {
    money += m.hours * rate * m.usd;
    days += Number(monthEnd(m.month).slice(8)) - vacationDays(m.month, absences);
  }
  return round2(money / Math.max(1, days));
}

/** `12 345 грн`; exact — з копійками. */
export function formatMoney(n: number, exact = false): string {
  const digits = exact ? 2 : 0;
  const en = getLang() === 'en';
  const num = n.toLocaleString(en ? 'en-US' : 'uk-UA', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return en ? `${num} UAH` : `${num} грн`;
}
