import { describe, expect, it } from 'vitest';
import { computeAlerts, hasDeadlineToday, type Alert, type AlertToggles } from '../lib/alerts';
import { DEFAULT_RULES } from '../lib/rules';
import type { StatsConfig } from '../lib/stats';
import { at, WORKDAYS } from './helpers';

const cfg: StatsConfig = { normHours: 8, workdays: WORKDAYS, rules: DEFAULT_RULES };
const T: AlertToggles = { monthClose: true, lastDay: true, yesterday: true, monthCloseHours: 24 };
const by = (o: Record<string, number>): Map<string, number> => new Map(Object.entries(o));
const line = (a: Alert | undefined): string => (a ? `${a.strong} · ${a.text}` : '');

describe('alerts — тексти з SPEC §5', () => {
  it('№3: «Вчора: 6 з 8 год · можна до чт, 3 груд.»', () => {
    const a = computeAlerts(at('2026-12-02', '10:00'), by({ '2026-12-01': 6 }), cfg, {}, T);
    expect(line(a[0])).toBe('Вчора: 6 з 8 год · можна до чт, 3 груд.');
  });

  it('№2: «Останній день для пн 30.11 · не вистачає 2 год»', () => {
    // backDays 2: пн 30.11 можна логувати до кінця ср 02.12; закриття місяця вимкнено пізнім днем
    const rules = { ...DEFAULT_RULES, closeDay: 5 };
    const a = computeAlerts(at('2026-12-02', '10:00'), by({ '2026-11-30': 6, '2026-12-01': 8 }), { ...cfg, rules }, {}, T);
    expect(line(a[0])).toBe('Останній день для пн 30.11 · не вистачає 2 год');
  });

  it('№1: «Листопад закривається сьогодні о 12:00 · не вистачає 8 год у 2 днях»', () => {
    const rules = { ...DEFAULT_RULES, backDays: 5 };
    const a = computeAlerts(at('2026-12-01', '09:00'), by({ '2026-11-26': 4, '2026-11-27': 8, '2026-11-30': 4 }), { ...cfg, rules }, {}, T);
    expect(a[0]?.level).toBe('critical');
    expect(line(a[0])).toBe('Листопад закривається сьогодні о 12:00 · не вистачає 8 год у 2 днях');
  });

  it('«закривається завтра о 12:00», коли до закриття < 24 год', () => {
    const rules = { ...DEFAULT_RULES, backDays: 4 };
    const a = computeAlerts(at('2026-11-30', '14:00'), by({ '2026-11-26': 8, '2026-11-27': 2 }), { ...cfg, rules }, {}, T);
    expect(a[0]?.strong).toBe('Листопад закривається завтра о 12:00');
    expect(a[0]?.text).toBe('не вистачає 6 год у 1 дні');
  });
});

describe('alerts — пріоритет і поведінка', () => {
  it('за > 24 год до закриття критичного алерту немає', () => {
    const rules = { ...DEFAULT_RULES, backDays: 5 };
    const a = computeAlerts(at('2026-11-30', '11:00'), by({ '2026-11-27': 2 }), { ...cfg, rules }, {}, T);
    expect(a.some((x) => x.level === 'critical')).toBe(false);
  });

  it('після закриття місяця закриті дні не дають алертів', () => {
    const a = computeAlerts(at('2026-12-01', '12:00'), by({}), cfg, {}, { ...T, yesterday: true });
    expect(a.every((x) => !x.days.some((d) => d.date < '2026-12-01'))).toBe(true);
  });

  it('порядок: critical → urgent → warning', () => {
    // чт 03.12: 01.12 — останній день (urgent), 02.12 — вчора (warning)
    const a = computeAlerts(at('2026-12-03', '10:00'), by({ '2026-12-01': 7, '2026-12-02': 5 }), cfg, {}, T);
    expect(a.map((x) => x.level)).toEqual(['urgent', 'warning']);
  });

  it('один день не дублюється в кількох алертах', () => {
    const a = computeAlerts(at('2026-12-03', '10:00'), by({ '2026-12-01': 0 }), cfg, {}, T);
    const days = a.flatMap((x) => x.days.map((d) => d.date));
    expect(new Set(days).size).toBe(days.length);
  });

  it('вихідні з нестачею не дають алертів', () => {
    const a = computeAlerts(at('2026-12-07', '10:00'), by({ '2026-12-04': 8 }), cfg, {}, T);
    expect(a).toHaveLength(0);
  });

  it('норма виконана — алертів немає', () => {
    const a = computeAlerts(at('2026-12-03', '10:00'), by({ '2026-12-01': 8, '2026-12-02': 9 }), cfg, {}, T);
    expect(a).toHaveLength(0);
  });

  it('кожен тип алерту вимикається окремо', () => {
    const now = at('2026-12-03', '10:00');
    const b = by({ '2026-12-01': 7, '2026-12-02': 5 });
    expect(computeAlerts(now, b, cfg, {}, { ...T, lastDay: false }).map((x) => x.kind)).toEqual(['yesterday']);
    expect(computeAlerts(now, b, cfg, {}, { ...T, yesterday: false }).map((x) => x.kind)).toEqual(['lastDay']);
  });

  it('«Це норм» для одного з днів прибирає його з критичного алерту', () => {
    const rules = { ...DEFAULT_RULES, backDays: 5 };
    const a = computeAlerts(at('2026-12-01', '09:00'), by({ '2026-11-27': 8, '2026-11-26': 4, '2026-11-30': 4 }), { ...cfg, rules }, {
      '2026-11-30': { date: '2026-11-30', reason: 'Відгул' },
    }, T);
    expect(a[0]?.days.map((d) => d.date)).toEqual(['2026-11-26']);
    expect(a[0]?.missing).toBe(4);
  });
});

describe('hasDeadlineToday — помаранчевий бейдж лише якщо дедлайн СЬОГОДНІ', () => {
  it('дедлайн сьогодні (останній день) → true', () => {
    const now = at('2026-12-03', '10:00');
    expect(hasDeadlineToday(computeAlerts(now, by({ '2026-12-01': 5, '2026-12-02': 8 }), cfg, {}, T), now)).toBe(true);
  });

  it('закриття місяця завтра о 12:00 → сьогодні ще не дедлайн', () => {
    const rules = { ...DEFAULT_RULES, backDays: 4 };
    const now = at('2026-11-30', '14:00');
    const alerts = computeAlerts(now, by({ '2026-11-26': 8, '2026-11-27': 2 }), { ...cfg, rules }, {}, T);
    expect(alerts[0]?.level).toBe('critical');
    expect(hasDeadlineToday(alerts, now)).toBe(false);
  });

  it('закриття місяця сьогодні о 12:00 → true', () => {
    const now = at('2026-12-01', '09:00');
    expect(hasDeadlineToday(computeAlerts(now, by({ '2026-11-30': 2 }), cfg, {}, T), now)).toBe(true);
  });

  it('лише «вчора менше норми» → false', () => {
    const now = at('2026-12-02', '10:00');
    expect(hasDeadlineToday(computeAlerts(now, by({ '2026-12-01': 2 }), cfg, {}, T), now)).toBe(false);
  });
});
