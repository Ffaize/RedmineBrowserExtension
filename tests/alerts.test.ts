import { describe, expect, it } from 'vitest';
import { computeAlerts, hasDeadlineToday, type AlertToggles } from '../lib/alerts';
import { DEFAULT_RULES } from '../lib/rules';
import type { StatsConfig } from '../lib/stats';
import { at, WORKDAYS } from './helpers';

const cfg: StatsConfig = { normHours: 8, workdays: WORKDAYS, rules: DEFAULT_RULES };
const T: AlertToggles = { monthClose: true, lastDay: true, yesterday: true, monthCloseHours: 24 };

const by = (o: Record<string, number>): Map<string, number> => new Map(Object.entries(o));

describe('alerts', () => {
  it('вчора менше норми → попередження з дедлайном', () => {
    const a = computeAlerts(at('2026-12-02', '10:00'), by({ '2026-12-01': 6 }), cfg, {}, T);
    expect(a).toHaveLength(1);
    expect(a[0]?.level).toBe('warning');
    expect(a[0]?.strong).toBe('Вчора: 6 з 8 год');
    expect(a[0]?.text).toBe('можна до чт, 3 груд.');
  });

  it('закриття місяця має найвищий пріоритет', () => {
    const now = at('2026-12-01', '09:00');
    const a = computeAlerts(now, by({ '2026-11-27': 8, '2026-11-30': 2 }), cfg, {}, T);
    const top = a[0];
    expect(top?.level).toBe('critical');
    expect(top?.strong).toBe('Листопад закривається сьогодні о 12:00');
    expect(top?.missing).toBe(6);
    expect(hasDeadlineToday(a, now)).toBe(true);
    // 30.11 вже в критичному — не дублюється
    expect(a.filter((x) => x.days.some((d) => d.date === '2026-11-30'))).toHaveLength(1);
  });

  it('останній день для дня з нестачею', () => {
    // чт 03.12: день 01.12 можна логувати до кінця 03.12
    const a = computeAlerts(at('2026-12-03', '10:00'), by({ '2026-12-01': 5, '2026-12-02': 8 }), cfg, {}, T);
    expect(a[0]?.level).toBe('urgent');
    expect(a[0]?.strong).toBe('Останній день для вт 01.12');
    expect(a[0]?.missing).toBe(3);
  });

  it('«Це норм» прибирає алерт', () => {
    const a = computeAlerts(at('2026-12-02', '10:00'), by({ '2026-12-01': 4 }), cfg, {
      '2026-12-01': { date: '2026-12-01', reason: 'Неповний день' },
    }, T);
    expect(a).toHaveLength(0);
  });

  it('вимкнені алерти не показуються', () => {
    const a = computeAlerts(at('2026-12-02', '10:00'), by({}), cfg, {}, { ...T, yesterday: false });
    expect(a).toHaveLength(0);
  });

  it('у понеділок «вчора» — це п’ятниця, якщо вона ще відкрита (робочі дні)', () => {
    const rules = { ...DEFAULT_RULES, backMode: 'workdays' as const };
    const a = computeAlerts(at('2026-12-07', '10:00'), by({ '2026-12-03': 8, '2026-12-04': 7 }), { ...cfg, rules }, {}, T);
    expect(a[0]?.strong).toBe('пт 04.12: 7 з 8 год');
  });
});
