import { describe, expect, it } from 'vitest';
import {
  bestStreak, byIssue, dayNorm, entriesByDay, heatLevel, hoursByDay, inRange, issueHoursOnDay,
  lastDayWithEntries, monthWeeks, periodKpis, recentIssueIds, streak, summarizeDay, sumHours, type StatsConfig,
} from '../lib/stats';
import { DEFAULT_RULES } from '../lib/rules';
import { at, entry, WORKDAYS } from './helpers';

const cfg: StatsConfig = { normHours: 8, workdays: WORKDAYS, rules: DEFAULT_RULES };
const OK = { '2026-12-01': { date: '2026-12-01', reason: 'Відгул' } };

describe('stats — додаткові сценарії', () => {
  it('суми без похибок float', () => {
    expect(sumHours([entry('2026-12-01', 0.1), entry('2026-12-01', 0.2)])).toBe(0.3);
    expect(hoursByDay([entry('2026-12-01', 0.1), entry('2026-12-01', 0.2)]).get('2026-12-01')).toBe(0.3);
  });

  it('inRange включає межі', () => {
    const list = [entry('2026-11-30', 1), entry('2026-12-01', 1), entry('2026-12-02', 1)];
    expect(inRange(list, '2026-11-30', '2026-12-01')).toHaveLength(2);
  });

  it('записи дня відсортовані за id', () => {
    const a = entry('2026-12-01', 1);
    const b = entry('2026-12-01', 2);
    expect(entriesByDay([b, a]).get('2026-12-01')?.map((e) => e.id)).toEqual([a.id, b.id]);
  });

  it('норма дня: вихідний 0; «Це норм» — не більше залогованого', () => {
    expect(dayNorm('2026-12-05', 0, cfg, {})).toBe(0);
    expect(dayNorm('2026-12-01', 3, cfg, OK)).toBe(3);
    expect(dayNorm('2026-12-01', 10, cfg, OK)).toBe(8);
  });

  it('summarizeDay: нестача, «Це норм», закритість', () => {
    const byDay = entriesByDay([entry('2026-11-30', 5)]);
    const d = summarizeDay('2026-11-30', byDay, cfg, {}, at('2026-12-02'));
    expect(d).toMatchObject({ hours: 5, missing: 3, closed: true, workday: true, ok: false });
    expect(summarizeDay('2026-12-01', byDay, cfg, OK, at('2026-12-02'))).toMatchObject({ missing: 0, ok: true, closed: false });
    expect(summarizeDay('2026-12-05', byDay, cfg, {}, at('2026-12-06')).missing).toBe(0);
  });

  it('тижні: тиждень повністю в майбутньому не показується; минулий місяць — усі тижні', () => {
    expect(monthWeeks([], '2026-12', '2026-12-02', cfg, {}, at('2026-12-02')).map((w) => w.from)).toEqual(['2026-12-01']);
    const nov = monthWeeks([], '2026-11', '2026-12-02', cfg, {}, at('2026-12-02'));
    expect(nov.map((w) => [w.from, w.to])).toEqual([
      ['2026-11-30', '2026-11-30'], ['2026-11-23', '2026-11-29'], ['2026-11-16', '2026-11-22'],
      ['2026-11-09', '2026-11-15'], ['2026-11-02', '2026-11-08'],
    ]);
    // 01.11 — неділя без логів: порожньої картки тижня бути не повинно
  });

  it('тижні й KPI: майбутній день із записами показується й рахується, порожні майбутні — ні', () => {
    const list = [entry('2026-12-02', 8), entry('2026-12-04', 6), entry('2026-12-10', 8), entry('2026-12-12', 1)];
    const w = monthWeeks(list, '2026-12', '2026-12-02', cfg, {}, at('2026-12-02'));
    expect(w.map((x) => [x.from, x.days.map((d) => d.date), x.total, x.max])).toEqual([
      ['2026-12-07', ['2026-12-12', '2026-12-10'], 9, 40],
      ['2026-12-01', ['2026-12-04', '2026-12-02', '2026-12-01'], 14, 32],
    ]);
    // норма: 01, 02, 04 і 10 грудня; субота 12.12 — без норми
    expect(periodKpis(list, '2026-12-01', '2026-12-31', '2026-12-02', cfg, {}))
      .toMatchObject({ total: 23, norm: 32, fullNorm: 32, periodNorm: 184, workdays: 4, daysWithoutLogs: 1 });
  });

  it('тиждень: максимум = усі робочі дні тижня в межах місяця × норма, шкала = max(норма, найдовший день)', () => {
    const w = monthWeeks([entry('2026-12-01', 10), entry('2026-12-02', 2)], '2026-12', '2026-12-02', cfg, {}, at('2026-12-02'))[0];
    expect(w?.max).toBe(32); // вт 01.12 – пт 04.12
    expect(w?.total).toBe(12);
    expect(w?.scale).toBe(10);
  });

  it('максимум тижня не зменшують неповні дні, відсутності й «Це норм»', () => {
    const list = [entry('2026-12-28', 8), entry('2026-12-29', 5), entry('2026-12-30', 8), entry('2026-12-31', 4)];
    const half = { id: 'a', kind: 'vacation' as const, part: 'afternoon' as const, from: '2026-12-31', to: '2026-12-31', start: '', end: '', note: '' };
    const ok = { '2026-12-29': { date: '2026-12-29', reason: 'Це норм' } };
    const w = monthWeeks(list, '2026-12', '2026-12-31', { ...cfg, absences: [half] }, ok, at('2026-12-31'))[0];
    expect(w).toMatchObject({ from: '2026-12-28', to: '2026-12-31', total: 25, max: 32 });
  });

  it('byIssue: «Без задачі» окремо, навіть якщо кілька проєктів', () => {
    const rows = byIssue([entry('2026-12-01', 1, { project: [1, 'A'] }), entry('2026-12-01', 2, { project: [2, 'B'] })]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ label: 'Без задачі', hours: 3, count: 2 });
  });

  it('стрік: вихідні пропускаються, «Це норм» рахується, ранній вихід якщо робочих днів немає', () => {
    const by = hoursByDay([entry('2026-12-03', 8), entry('2026-12-04', 8)]);
    expect(streak(by, '2026-12-06', cfg, {})).toBe(2); // нд: пт, чт
    expect(streak(by, '2026-12-07', cfg, {})).toBe(2); // пн ще не закрито — не обриває
    expect(streak(by, '2026-12-08', cfg, {})).toBe(0); // пн 07 без норми
    expect(streak(by, '2026-12-08', cfg, { '2026-12-07': { date: '2026-12-07', reason: 'Інше' } })).toBe(3);
    expect(streak(by, '2026-12-06', { ...cfg, workdays: [false, false, false, false, false, false, false] }, {})).toBe(0);
  });

  it('найкращий стрік у періоді', () => {
    const by = hoursByDay([entry('2026-11-30', 8), entry('2026-12-01', 8), entry('2026-12-03', 8)]);
    expect(bestStreak(by, '2026-11-30', '2026-12-04', cfg, {})).toBe(2);
    expect(bestStreak(by, '2026-11-30', '2026-12-04', cfg, { '2026-12-02': { date: '2026-12-02', reason: 'x' } })).toBe(4);
  });

  it('KPI: період у майбутньому — нулі; сьогодні не рахується в «днях без логів»', () => {
    const k = periodKpis([], '2027-01-01', '2027-01-31', '2026-12-02', cfg, {});
    expect(k).toMatchObject({ total: 0, norm: 0, workdays: 0, daysWithoutLogs: 0, avgPerWorkday: 0, bestStreak: 0 });
    expect(periodKpis([], '2026-12-02', '2026-12-02', '2026-12-02', cfg, {}).daysWithoutLogs).toBe(0);
  });

  it('KPI: логи у вихідні додаються до суми, але не до норми', () => {
    const k = periodKpis([entry('2026-12-05', 3)], '2026-11-30', '2026-12-06', '2026-12-07', cfg, {});
    expect(k.total).toBe(3);
    expect(k.norm).toBe(40);
    expect(k.diff).toBe(-37);
  });

  it('KPI: periodNorm — норма за весь період, включно з днями після сьогодні', () => {
    // грудень 2026: 23 робочі дні; сьогодні 09.12 → до сьогодні 7 робочих днів
    const k = periodKpis([entry('2026-12-01', 8)], '2026-12-01', '2026-12-31', '2026-12-09', cfg, {});
    expect(k.norm).toBe(56);
    expect(k.periodNorm).toBe(184);
    // «Це норм» з 4 год зменшує норму до сьогодні, але не повну норму місяця
    const ok = { '2026-12-02': { date: '2026-12-02', reason: 'x' } };
    const k2 = periodKpis([entry('2026-12-02', 4)], '2026-12-01', '2026-12-31', '2026-12-09', cfg, ok);
    expect(k2.norm).toBe(52);
    expect(k2.periodNorm).toBe(184);
    // повна норма до сьогодні «Це норм» теж не зменшує: 7 робочих днів × 8
    expect(k.fullNorm).toBe(56);
    expect(k2.fullNorm).toBe(56);
    expect(periodKpis([], '2027-01-01', '2027-01-31', '2026-12-02', cfg, {}).fullNorm).toBe(0);
    // період у майбутньому: до сьогодні 0, але повна норма видна
    expect(periodKpis([], '2027-01-01', '2027-01-31', '2026-12-02', cfg, {}).periodNorm).toBe(168);
  });

  it('нещодавні задачі: унікальні, новіші першими, без «без задачі»', () => {
    expect(recentIssueIds([
      entry('2026-11-30', 1, { issue: 1 }), entry('2026-12-02', 1, { issue: 2 }), entry('2026-12-01', 1, { issue: 1 }), entry('2026-12-02', 1),
    ])).toEqual([2, 1]);
  });

  it('години за задачею у день, остання активність, останній день з логами', () => {
    const list = [entry('2026-12-02', 1, { issue: 5 }), entry('2026-12-02', 0.5, { issue: 5 }), entry('2026-12-01', 2, { issue: 5, activity: [11, 'Review'] })];
    expect(issueHoursOnDay(list, '2026-12-02').get(5)).toBe(1.5);
    expect(lastDayWithEntries(list, '2026-12-02')).toBe('2026-12-01');
    expect(lastDayWithEntries(list, '2026-12-01')).toBeNull();
  });

  it('хітмап (SPEC §9): 0 — червоний, < норми — жовтий, ≥ — зелений, «Це норм» — окремо', () => {
    expect(heatLevel('2026-12-01', 0, '2026-12-02', cfg, {})).toBe('zero');
    expect(heatLevel('2026-12-01', 3, '2026-12-02', cfg, {})).toBe('low');
    expect(heatLevel('2026-12-01', 8, '2026-12-02', cfg, {})).toBe('full');
    expect(heatLevel('2026-12-01', 0, '2026-12-02', cfg, OK)).toBe('ok');
    expect(heatLevel('2026-12-03', 0, '2026-12-02', cfg, {})).toBe('future');
    expect(heatLevel('2026-12-05', 0, '2026-12-07', cfg, {})).toBe('none');
    expect(heatLevel('2026-12-02', 0, '2026-12-02', cfg, {})).toBe('none');
  });
});
