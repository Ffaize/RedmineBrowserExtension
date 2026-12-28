/** Які системні сповіщення пора надіслати (чиста функція). */
import { isActiveDay, normFor, previousActiveDay, type Absence } from './absences';
import { computeAlerts, type DayGap } from './alerts';
import {
  atTime, eachDay, endOfWeek, formatDayShort, minDate, monthKey, monthName,
  startOfWeek, todayISO, type ISODate,
} from './dates';
import { daysWord, formatHours } from './format';
import { canLog } from './rules';
import type { OkMarks, Settings } from './settings';
import { streak, type StatsConfig } from './stats';
import { tr } from './i18n';

export interface DueNotification {
  /** Унікальний ключ — надсилається один раз */
  key: string;
  title: string;
  message: string;
}

export function statsConfig(s: Settings, absences: readonly Absence[]): StatsConfig {
  return { normHours: s.normHours, workdays: s.workdays, rules: s.rules, lunch: s.lunch, absences };
}

export function dueNotifications(
  now: Date, byDay: Map<ISODate, number>, s: Settings, ok: OkMarks, bestStreak: number,
  absences: readonly Absence[] = [],
): DueNotification[] {
  const cfg = statsConfig(s, absences);
  const today = todayISO(now);
  const out: DueNotification[] = [];
  // Цілий день відсутній — як вихідний: мовчимо про години (лишається закриття місяця)
  const workday = isActiveDay(today, cfg);
  const todayNorm = normFor(today, cfg);
  const passed = (hhmm: string): boolean => now.getTime() >= atTime(today, hhmm).getTime();

  // Закриття місяця
  if (s.alerts.monthClose) {
    const alerts = computeAlerts(now, byDay, cfg, ok, { ...s.alerts, lastDay: false, yesterday: false });
    for (const a of alerts) {
      // Алерт закриття місяця завжди має хоча б один день (computeAlerts пропускає порожні)
      const key = monthKey((a.days[0] as DayGap).date);
      const closeDay = todayISO(a.deadline) === today;
      const stage = closeDay && passed('09:00') ? 'day' : 'early';
      out.push({
        key: `close:${key}:${stage}`,
        title: tr('{0} закривається', monthName(key)),
        message: `${a.strong.replace(tr('{0} закривається ', monthName(key)), '')} · ${a.text}`,
      });
    }
  }

  // Вранці: вчора (попередній робочий день) не добрав
  if (s.reminders.morning.enabled && workday && passed(s.reminders.morning.time)) {
    const prev = previousActiveDay(today, cfg);
    if (prev && !ok[prev] && canLog(prev, now, s.rules, s.workdays)) {
      const h = byDay.get(prev) ?? 0;
      const norm = normFor(prev, cfg);
      if (h < norm) {
        out.push({
          key: `morning:${today}`,
          title: tr('Не забудь дозалогувати'),
          message: tr('{0}: {1} з {2} год', formatDayShort(prev), formatHours(h), formatHours(norm)),
        });
      }
    }
  }

  // Ввечері: сьогодні менше норми
  if (s.reminders.evening.enabled && workday && !ok[today] && passed(s.reminders.evening.time)) {
    const h = byDay.get(today) ?? 0;
    if (h < todayNorm) {
      out.push({
        key: `evening:${today}`,
        title: tr('Сьогодні менше норми'),
        message: tr('Залоговано {0} з {1} год', formatHours(h), formatHours(todayNorm)),
      });
    }
  }

  // Досягнення
  if (s.alerts.achievements && workday) {
    const h = byDay.get(today) ?? 0;
    if (h >= todayNorm) {
      const st = streak(byDay, today, cfg, ok);
      out.push({
        key: `goal:${today}`,
        title: tr('Норму на сьогодні виконано 🎉'),
        message: st > 1 ? tr('Стрік: {0} {1} поспіль', st, daysWord(st)) : tr('{0} год залоговано', formatHours(h)),
      });
      if (st >= 3 && st > bestStreak) {
        out.push({ key: `record:${st}`, title: tr('Новий рекорд стріку 🔥'), message: tr('{0} {1} поспіль із нормою', st, daysWord(st)) });
      }
      const week = eachDay(startOfWeek(today), minDate(endOfWeek(today), today)).filter((d) => isActiveDay(d, cfg));
      const lastWorkday = eachDay(startOfWeek(today), endOfWeek(today)).filter((d) => isActiveDay(d, cfg)).pop();
      if (lastWorkday === today && week.every((d) => ok[d] || (byDay.get(d) ?? 0) >= normFor(d, cfg))) {
        out.push({ key: `week:${startOfWeek(today)}`, title: tr('Тиждень закрито ✅'), message: tr('Норму виконано за всі робочі дні тижня') });
      }
    }
  }

  return out;
}
