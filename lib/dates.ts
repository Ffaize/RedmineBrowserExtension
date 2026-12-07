/**
 * Робота з датами у форматі ISO `YYYY-MM-DD` у локальному часі.
 * Тиждень починається з понеділка. Індекс дня тижня: 0 = Пн … 6 = Нд.
 */
import { getLang } from './i18n';

export type ISODate = string;
/** `YYYY-MM` */
export type MonthKey = string;
/** Робочі дні Пн..Нд */
export type Workdays = readonly boolean[];

const pad = (n: number): string => String(n).padStart(2, '0');

export function toISO(d: Date): ISODate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseISO(iso: ISODate): Date {
  const [y = 1970, m = 1, d = 1] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function isISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return toISO(parseISO(value)) === value;
}

export function todayISO(now: Date = new Date()): ISODate {
  return toISO(now);
}

export function addDays(iso: ISODate, n: number): ISODate {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

/** Кількість днів від a до b (b - a). */
export function diffDays(a: ISODate, b: ISODate): number {
  const ms = Date.UTC(...ymd(b)) - Date.UTC(...ymd(a));
  return Math.round(ms / 86_400_000);
}

function ymd(iso: ISODate): [number, number, number] {
  const [y = 1970, m = 1, d = 1] = iso.split('-').map(Number);
  return [y, m - 1, d];
}

/** 0 = Пн … 6 = Нд */
export function weekdayIndex(iso: ISODate): number {
  return (parseISO(iso).getDay() + 6) % 7;
}

export function startOfWeek(iso: ISODate): ISODate {
  return addDays(iso, -weekdayIndex(iso));
}

export function endOfWeek(iso: ISODate): ISODate {
  return addDays(startOfWeek(iso), 6);
}

export function monthKey(iso: ISODate): MonthKey {
  return iso.slice(0, 7);
}

export function monthStart(key: MonthKey): ISODate {
  return `${key}-01`;
}

export function monthEnd(key: MonthKey): ISODate {
  const [y = 1970, m = 1] = key.split('-').map(Number);
  return toISO(new Date(y, m, 0));
}

export function addMonths(key: MonthKey, n: number): MonthKey {
  const [y = 1970, m = 1] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function eachDay(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function isWorkday(iso: ISODate, workdays: Workdays): boolean {
  return workdays[weekdayIndex(iso)] === true;
}

export function workdaysBetween(from: ISODate, to: ISODate, workdays: Workdays): ISODate[] {
  return eachDay(from, to).filter((d) => isWorkday(d, workdays));
}

/** Попередній робочий день (строго до `iso`). */
export function previousWorkday(iso: ISODate, workdays: Workdays): ISODate | null {
  if (!workdays.some(Boolean)) return null;
  let d = addDays(iso, -1);
  while (!isWorkday(d, workdays)) d = addDays(d, -1);
  return d;
}

export interface DateRange {
  from: ISODate;
  to: ISODate;
}

/** Тижні місяця з понеділка, обрізані межами місяця. */
export function weeksOfMonth(key: MonthKey): DateRange[] {
  const first = monthStart(key);
  const last = monthEnd(key);
  const out: DateRange[] = [];
  let start = first;
  while (start <= last) {
    const end = endOfWeek(start);
    out.push({ from: start, to: end < last ? end : last });
    start = addDays(end, 1);
  }
  return out;
}

export function minDate(a: ISODate, b: ISODate): ISODate {
  return a < b ? a : b;
}

/** Хвилини від півночі для `HH:MM`. */
export function parseTime(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return NaN;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return NaN;
  return h * 60 + min;
}

/** Date для дати + часу `HH:MM` у локальному часі. */
export function atTime(iso: ISODate, hhmm: string): Date {
  const d = parseISO(iso);
  const minutes = parseTime(hhmm);
  d.setMinutes(Number.isNaN(minutes) ? 0 : minutes);
  return d;
}

/** Мітка: кінець дня (00:00 наступного дня). */
export function endOfDay(iso: ISODate): Date {
  return parseISO(addDays(iso, 1));
}

const WD_SHORT = {
  uk: ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'],
  en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
} as const;
const MONTHS = {
  uk: [
    'Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень',
    'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень',
  ],
  en: [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ],
} as const;
const MONTHS_GEN = {
  uk: [
    'січ.', 'лют.', 'бер.', 'квіт.', 'трав.', 'черв.',
    'лип.', 'серп.', 'вер.', 'жовт.', 'лист.', 'груд.',
  ],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
} as const;
const WD_LABELS = {
  uk: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'],
  en: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
} as const;

export function weekdayShort(iso: ISODate): string {
  return WD_SHORT[getLang()][weekdayIndex(iso)] ?? '';
}

/** Короткі назви днів Пн..Нд поточною мовою. */
export function weekdayLabels(): readonly string[] {
  return WD_LABELS[getLang()];
}

/** `30.11` */
export function formatDM(iso: ISODate): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
}

/** `30.11.2026` */
export function formatDMY(iso: ISODate): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
}

/** `пн 30.11` */
export function formatDayShort(iso: ISODate): string {
  return `${weekdayShort(iso)} ${formatDM(iso)}`;
}

/** `чт, 3 груд.` */
export function formatDayHuman(iso: ISODate): string {
  const m = Number(iso.slice(5, 7)) - 1;
  return `${weekdayShort(iso)}, ${Number(iso.slice(8, 10))} ${MONTHS_GEN[getLang()][m] ?? ''}`;
}

export function monthName(key: MonthKey): string {
  return MONTHS[getLang()][Number(key.slice(5, 7)) - 1] ?? '';
}

/** `Грудень 2026` */
export function monthTitle(key: MonthKey): string {
  return `${monthName(key)} ${key.slice(0, 4)}`;
}

/** `ДД.ММ.РРРР` → ISO; null, якщо формат невірний. */
export function parseDMY(value: string): ISODate | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value.trim());
  if (!m) return null;
  const iso = `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
  return isISODate(iso) ? iso : null;
}

/** `HH:MM` з Date */
export function formatTime(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
