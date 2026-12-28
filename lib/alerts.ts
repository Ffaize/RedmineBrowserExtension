/**
 * Алерти про нестачу годин і їх пріоритет. Чисті функції.
 *
 * 1. critical — місяць закривається менш ніж за N год, у відкритих днях місяця є нестача
 * 2. urgent   — для дня з нестачею сьогодні останній день
 * 3. warning  — попередній робочий день менше норми, ще відкритий
 */
import {
  addDays, eachDay, formatDayHuman, formatDayShort, formatTime, monthKey, monthName,
  monthStart, todayISO, toISO, type ISODate,
} from './dates';
import { isActiveDay, normFor, previousActiveDay } from './absences';
import { formatHours, plural, round2 } from './format';
import { canLog, closeMoment, deadline } from './rules';
import type { StatsConfig } from './stats';
import type { OkMarks } from './settings';
import { tr } from './i18n';

export type AlertLevel = 'critical' | 'urgent' | 'warning';
export type AlertKind = 'monthClose' | 'lastDay' | 'yesterday';

export interface DayGap {
  date: ISODate;
  hours: number;
  missing: number;
}

export interface Alert {
  level: AlertLevel;
  kind: AlertKind;
  /** Дні з нестачею, яких стосується алерт */
  days: DayGap[];
  missing: number;
  deadline: Date;
  /** Короткий текст для рядка в popup */
  text: string;
  /** Жирна частина тексту (для виділення) */
  strong: string;
}

export interface AlertToggles {
  monthClose: boolean;
  lastDay: boolean;
  yesterday: boolean;
  monthCloseHours: number;
}

const PRIORITY: Record<AlertLevel, number> = { critical: 0, urgent: 1, warning: 2 };

function gapFor(date: ISODate, byDay: Map<ISODate, number>, cfg: StatsConfig, ok: OkMarks): DayGap | null {
  if (!isActiveDay(date, cfg) || ok[date]) return null;
  const hours = byDay.get(date) ?? 0;
  const missing = round2(normFor(date, cfg) - hours);
  return missing > 0 ? { date, hours, missing } : null;
}

function whenText(d: Date, now: Date): string {
  const day = toISO(d);
  const today = todayISO(now);
  if (day === today) return tr('сьогодні о {0}', formatTime(d));
  if (day === addDays(today, 1)) return tr('завтра о {0}', formatTime(d));
  return tr('{0} о {1}', formatDayHuman(day), formatTime(d));
}

/**
 * Усі актуальні алерти, від найважливішого.
 * `byDay` має містити години щонайменше за відкриті дні (і поточний/попередній місяць).
 */
export function computeAlerts(
  now: Date, byDay: Map<ISODate, number>, cfg: StatsConfig, ok: OkMarks, toggles: AlertToggles,
): Alert[] {
  const today = todayISO(now);
  const alerts: Alert[] = [];
  const used = new Set<ISODate>();

  // 1. Закриття місяця (поточного або попереднього)
  if (toggles.monthClose) {
    for (const key of [monthKey(addDays(monthStart(monthKey(today)), -1)), monthKey(today)]) {
      const close = closeMoment(key, cfg.rules);
      const left = close.getTime() - now.getTime();
      if (left <= 0 || left > toggles.monthCloseHours * 3_600_000) continue;
      const days = eachDay(monthStart(key), today)
        .filter((d) => monthKey(d) === key && d < today && canLog(d, now, cfg.rules, cfg.workdays))
        .map((d) => gapFor(d, byDay, cfg, ok))
        .filter((g): g is DayGap => g !== null);
      if (days.length === 0) continue;
      const missing = round2(days.reduce((s, g) => s + g.missing, 0));
      days.forEach((g) => used.add(g.date));
      alerts.push({
        level: 'critical',
        kind: 'monthClose',
        days,
        missing,
        deadline: close,
        strong: tr('{0} закривається {1}', monthName(key), whenText(close, now)),
        text: tr('не вистачає {0} год у {1} {2}', formatHours(missing), days.length, plural(days.length, 'дні', 'днях', 'днях')),
      });
    }
  }

  // 2. Останній день для дня з нестачею
  if (toggles.lastDay) {
    for (let i = 1; i <= 31; i++) {
      const d = addDays(today, -i);
      if (used.has(d) || !canLog(d, now, cfg.rules, cfg.workdays)) continue;
      const dl = deadline(d, cfg.rules, cfg.workdays);
      if (toISO(new Date(dl.getTime() - 1)) !== today) continue;
      const g = gapFor(d, byDay, cfg, ok);
      if (!g) continue;
      used.add(d);
      alerts.push({
        level: 'urgent',
        kind: 'lastDay',
        days: [g],
        missing: g.missing,
        deadline: dl,
        strong: tr('Останній день для {0}', formatDayShort(d)),
        text: tr('не вистачає {0} год', formatHours(g.missing)),
      });
    }
  }

  // 3. Попередній робочий день менше норми
  if (toggles.yesterday) {
    const prev = previousActiveDay(today, cfg);
    if (prev && !used.has(prev) && canLog(prev, now, cfg.rules, cfg.workdays)) {
      const g = gapFor(prev, byDay, cfg, ok);
      if (g) {
        const dl = deadline(prev, cfg.rules, cfg.workdays);
        const lastDay = toISO(new Date(dl.getTime() - 1));
        const label = prev === addDays(today, -1) ? tr('Вчора') : formatDayShort(prev);
        alerts.push({
          level: 'warning',
          kind: 'yesterday',
          days: [g],
          missing: g.missing,
          deadline: dl,
          strong: tr('{0}: {1} з {2} год', label, formatHours(g.hours), formatHours(normFor(prev, cfg))),
          text: tr('можна до {0}', formatDayHuman(lastDay)),
        });
      }
    }
  }

  return alerts.sort((a, b) => PRIORITY[a.level] - PRIORITY[b.level] || a.deadline.getTime() - b.deadline.getTime());
}

/** Чи сьогодні дедлайн для якогось дня з нестачею (для помаранчевого бейджа). */
export function hasDeadlineToday(alerts: readonly Alert[], now: Date): boolean {
  const today = todayISO(now);
  return alerts.some((a) => a.level !== 'warning' && toISO(new Date(a.deadline.getTime() - 1)) === today);
}
