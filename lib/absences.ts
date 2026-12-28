/**
 * Відсутності (відпустка, лікарняний, «мене не буде до обіду» тощо) і норма дня з їх урахуванням.
 * Чисті функції, без browser API.
 */
import { addDays, diffDays, eachDay, formatDM, isISODate, isWorkday, parseTime, previousWorkday, type DateRange, type ISODate, type Workdays } from './dates';
import { round2 } from './format';
import { tr } from './i18n';

export const ABSENCE_KINDS = ['vacation', 'sick', 'dayoff', 'holiday', 'other'] as const;
export type AbsenceKind = (typeof ABSENCE_KINDS)[number];

export const ABSENCE_PARTS = ['day', 'morning', 'afternoon', 'hours'] as const;
export type AbsencePart = (typeof ABSENCE_PARTS)[number];

/** Тексти перекладаються через `tr()` у місці показу. */
export const KIND_LABELS: Record<AbsenceKind, string> = {
  vacation: 'Відпустка', sick: 'Лікарняний', dayoff: 'Відгул', holiday: 'Свято', other: 'Інше',
};
/** Для вузької клітинки календаря */
export const KIND_SHORT: Record<AbsenceKind, string> = {
  vacation: 'відп.', sick: 'лік.', dayoff: 'відгул', holiday: 'свято', other: 'нема',
};
export const PART_LABELS: Record<AbsencePart, string> = {
  day: 'Цілий день', morning: 'До обіду', afternoon: 'Після обіду', hours: 'Години',
};

export interface Absence {
  id: string;
  kind: AbsenceKind;
  part: AbsencePart;
  from: ISODate;
  /** Останній день включно; кілька днів — лише для `day` */
  to: ISODate;
  /** `HH:MM`, лише для `hours` */
  start: string;
  end: string;
  note: string;
}

export interface Lunch {
  /** `HH:MM`; однаковий час — без обіду */
  from: string;
  to: string;
}

export const DEFAULT_LUNCH: Lunch = { from: '13:00', to: '14:00' };

export interface NormConfig {
  normHours: number;
  workdays: Workdays;
  absences?: readonly Absence[];
  lunch?: Lunch;
}

/** Найдовша відсутність, днів: недописаний рік у полі дати не має ставати періодом у тисячі років. */
export const MAX_ABSENCE_DAYS = 366;

/** Чи правильно заповнено: дні по порядку, час «з» раніше за «до». */
export function isValidAbsence(a: Absence): boolean {
  if (!isISODate(a.from) || !isISODate(a.to) || a.to < a.from || diffDays(a.from, a.to) >= MAX_ABSENCE_DAYS) return false;
  return a.part !== 'hours' || parseTime(a.start) < parseTime(a.end);
}

/** Збережене значення → список відсутностей; зіпсовані записи відкидаються. */
export function normalizeAbsences(raw: unknown): Absence[] {
  if (!Array.isArray(raw)) return [];
  const out: Absence[] = [];
  for (const item of raw as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const r = item as Record<string, unknown>;
    const text = (k: string): string => (typeof r[k] === 'string' ? r[k] : '');
    const kind = ABSENCE_KINDS.find((k) => k === r.kind);
    const part = ABSENCE_PARTS.find((p) => p === r.part);
    if (!kind || !part || !text('id')) continue;
    const a: Absence = {
      id: text('id'), kind, part, from: text('from'), to: text('to'), start: text('start'), end: text('end'), note: text('note'),
    };
    if (isValidAbsence(a)) out.push(a);
  }
  return out;
}

export function absencesOn(date: ISODate, list: readonly Absence[]): Absence[] {
  return list.filter((a) => a.from <= date && date <= a.to);
}

/**
 * На скільки годин відсутності зменшують норму дня (не більше самої норми).
 * Пів дня — половина норми; проміжок «з–до» — його тривалість без обіду. Спільний час рахується один раз.
 */
export function absentHours(date: ISODate, cfg: NormConfig): number {
  const list = absencesOn(date, cfg.absences ?? []);
  if (list.some((a) => a.part === 'day')) return cfg.normHours;
  const lunch = cfg.lunch ?? DEFAULT_LUNCH;
  const lunchFrom = parseTime(lunch.from);
  const lunchTo = parseTime(lunch.to);
  const morning = list.some((a) => a.part === 'morning');
  const afternoon = list.some((a) => a.part === 'afternoon');
  // Проміжок усередині вже відміченої половини дня вдруге не віднімається
  const ranges = list
    .filter((a) => a.part === 'hours')
    .map((a) => ({
      from: Math.max(parseTime(a.start), morning ? lunchTo : 0),
      to: Math.min(parseTime(a.end), afternoon ? lunchFrom : 24 * 60),
    }))
    .sort((a, b) => a.from - b.from);
  let minutes = 0;
  let counted = 0; // до якої хвилини вже пораховано
  for (const r of ranges) {
    const from = Math.max(r.from, counted);
    if (r.to <= from) continue;
    const lunchPart = Math.max(0, Math.min(r.to, lunchTo) - Math.max(from, lunchFrom));
    minutes += r.to - from - lunchPart;
    counted = r.to;
  }
  const halves = (Number(morning) + Number(afternoon)) * (cfg.normHours / 2);
  return round2(Math.min(cfg.normHours, halves + minutes / 60));
}

/** Норма мінус відсутності, без огляду на вихідні (скільки варто залогувати на обрану дату). */
export function normAfterAbsences(date: ISODate, cfg: NormConfig): number {
  return round2(cfg.normHours - absentHours(date, cfg));
}

/** Норма дня: 0 у вихідний, інакше повна мінус відсутності. */
export function normFor(date: ISODate, cfg: NormConfig): number {
  return isWorkday(date, cfg.workdays) ? normAfterAbsences(date, cfg) : 0;
}

/** Робочий день, у який мене немає цілком. */
export function isDayOff(date: ISODate, cfg: NormConfig): boolean {
  const absent = absentHours(date, cfg);
  return isWorkday(date, cfg.workdays) && absent > 0 && absent >= cfg.normHours;
}

/** Робочий день, у який я хоч трохи працюю: відпустка поводиться як вихідний. */
export function isActiveDay(date: ISODate, cfg: NormConfig): boolean {
  return isWorkday(date, cfg.workdays) && !isDayOff(date, cfg);
}

/** Попередній день, коли я працював (строго до `date`), — повз вихідні й відпустку. */
export function previousActiveDay(date: ISODate, cfg: NormConfig): ISODate | null {
  let d = previousWorkday(date, cfg.workdays);
  while (d !== null && isDayOff(d, cfg)) d = previousWorkday(d, cfg.workdays);
  return d;
}

/** Дні → періоди поспіль (не довші за найдовшу відсутність), за порядком. */
export function dateRuns(dates: readonly ISODate[]): DateRange[] {
  const out: DateRange[] = [];
  for (const d of [...new Set(dates)].sort()) {
    const last = out[out.length - 1];
    if (last && addDays(last.to, 1) === d && diffDays(last.from, d) < MAX_ABSENCE_DAYS) last.to = d;
    else out.push({ from: d, to: d });
  }
  return out;
}

/** `05.12, 14.12 – 16.12` */
export function datesText(dates: readonly ISODate[]): string {
  return dateRuns(dates).map((r) => (r.from === r.to ? formatDM(r.from) : `${formatDM(r.from)} – ${formatDM(r.to)}`)).join(', ');
}

/**
 * Відсутність за зразком на всі вибрані дні. Цілі дні поспіль — один період (вихідні всередині теж);
 * частина дня — окрема позначка на кожен робочий день.
 */
export function absencesFor(sample: Absence, dates: readonly ISODate[], workdays: Workdays): Absence[] {
  const work = dates.filter((d) => isWorkday(d, workdays));
  const ranges = sample.part === 'day' ? dateRuns(dates) : (work.length ? work : dates).map((d) => ({ from: d, to: d }));
  return ranges.map((r) => ({ ...sample, ...r, id: crypto.randomUUID() }));
}

/** Прибирає відсутності з вибраних днів: довший період коротшає або ділиться, решта його днів лишається. */
export function cutAbsences(list: readonly Absence[], dates: readonly ISODate[], workdays: Workdays): Absence[] {
  const cut = new Set(dates);
  return list.flatMap((a) => {
    const days = eachDay(a.from, a.to);
    const left = days.filter((d) => !cut.has(d));
    if (left.length === days.length) return [a];
    return dateRuns(left)
      // Шматок лише з вихідних ні на що не впливає і в календарі не видний
      .filter((r) => eachDay(r.from, r.to).some((d) => isWorkday(d, workdays)))
      .map((r, i) => ({ ...a, ...r, id: i === 0 ? a.id : crypto.randomUUID() }));
  });
}

/** `Відпустка · 28.12 – 10.01`, `Лікарняний · до обіду`, `Інше · 14:00–16:30` (з коментарем, якщо є). */
export function absenceText(a: Absence): string {
  const when = a.part === 'hours' ? `${a.start}–${a.end}`
    : a.part === 'day' && a.from !== a.to ? `${formatDM(a.from)} – ${formatDM(a.to)}`
      : tr(PART_LABELS[a.part]).toLowerCase();
  return [tr(KIND_LABELS[a.kind]), when, a.note].filter(Boolean).join(' · ');
}
