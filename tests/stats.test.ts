import { describe, expect, it } from 'vitest';
import {
  byActivity, byIssue, byProject, frequentHours, hoursByDay, monthWeeks, periodKpis, streak, NO_ISSUE_LABEL,
  type StatsConfig,
} from '../lib/stats';
import { DEFAULT_RULES } from '../lib/rules';
import { at, entry, WORKDAYS } from './helpers';

const cfg: StatsConfig = { normHours: 8, workdays: WORKDAYS, rules: DEFAULT_RULES };

const entries = [
  entry('2026-11-30', 4, { issue: 1 }),
  entry('2026-11-30', 4, { issue: 2, project: [2, 'Atlas CRM'], activity: [10, 'Testing'] }),
  entry('2026-12-01', 6, { issue: 1 }),
  entry('2026-12-01', 0.5, {}),
  entry('2026-12-02', 2, { issue: 3 }),
];

describe('stats', () => {
  it('суми по днях', () => {
    const m = hoursByDay(entries);
    expect(m.get('2026-11-30')).toBe(8);
    expect(m.get('2026-12-01')).toBe(6.5);
  });

  it('групування по проєктах, активностях, задачах і «Без задачі»', () => {
    expect(byProject(entries)[0]).toMatchObject({ label: 'PortX', hours: 12.5 });
    expect(byActivity(entries).map((r) => r.label)).toEqual(['Development', 'Testing']);
    const issues = byIssue(entries);
    expect(issues[0]).toMatchObject({ label: '#1', hours: 10 });
    expect(issues.find((r) => r.label === NO_ISSUE_LABEL)?.hours).toBe(0.5);
  });

  it('KPI: норма до сьогодні, різниця, дні без логів з «Це норм»', () => {
    const list = [...entries, entry('2026-11-27', 8)];
    const k = periodKpis(list, '2026-11-23', '2026-12-06', '2026-12-02', cfg, {});
    // робочі дні 23.11..02.12 = 8 → норма 64
    expect(k.norm).toBe(64);
    expect(k.total).toBe(24.5);
    expect(k.daysWithoutLogs).toBe(4); // 23, 24, 25, 26
    const ok = periodKpis(list, '2026-11-23', '2026-12-06', '2026-12-02', cfg, {
      '2026-11-23': { date: '2026-11-23', reason: 'Відгул' },
    });
    expect(ok.daysWithoutLogs).toBe(3);
    expect(ok.norm).toBe(56);
  });

  it('стрік: сьогодні рахується, лише якщо норму виконано', () => {
    const list = [entry('2026-11-26', 8), entry('2026-11-27', 8), entry('2026-11-30', 8), entry('2026-12-01', 8)];
    const by = hoursByDay(list);
    expect(streak(by, '2026-12-02', cfg, {})).toBe(4);
    by.set('2026-12-02', 8);
    expect(streak(by, '2026-12-02', cfg, {})).toBe(5);
    by.set('2026-11-30', 7);
    expect(streak(by, '2026-12-02', cfg, {})).toBe(2);
    expect(streak(by, '2026-12-02', cfg, { '2026-11-30': { date: '2026-11-30', reason: 'Інше' } })).toBe(5);
  });

  it('тижні місяця: новіші зверху, без майбутніх днів, вихідні лише з логами', () => {
    const list = [...entries, entry('2026-12-05', 1)];
    const w = monthWeeks(list, '2026-12', '2026-12-05', cfg, {}, at('2026-12-05'));
    expect(w).toHaveLength(1);
    expect(w[0]!.days.map((d) => d.date)).toEqual([
      '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05',
    ]);
    expect(w[0]!.total).toBe(9.5);
    expect(w[0]!.days[0]!.closed).toBe(true);
    expect(w[0]!.days[4]!.closed).toBe(false);
  });

  it('найчастіші години', () => {
    expect(frequentHours(entries, 2)).toEqual([0.5, 4]);
    expect(frequentHours([entry('2026-12-01', 1), entry('2026-12-01', 1), entry('2026-12-01', 2)], 1)).toEqual([1]);
  });
});
