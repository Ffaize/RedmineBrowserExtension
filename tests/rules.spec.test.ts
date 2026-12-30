import { describe, expect, it } from 'vitest';
import { canLog, closeMoment, deadline, DEFAULT_RULES, earliestByBackDays, lastDayByBackDays, openDates, splitHours } from '../lib/rules';
import { at, WORKDAYS } from './helpers';

const R = DEFAULT_RULES;

describe('rules — додаткові сценарії', () => {
  it('майбутні дні відкриті, але у списку дат — лише та, на яку відкрито форму', () => {
    const now = at('2026-12-02', '23:59');
    expect(canLog('2026-12-03', now, R, WORKDAYS)).toBe(true);
    expect(canLog('2027-02-15', now, R, WORKDAYS)).toBe(true);
    expect(openDates(now, R, WORKDAYS, '2026-12-10')).toEqual(['2026-12-10', '2026-12-02', '2026-12-01']);
    // сьогоднішня й закрита минула дата нічого не додають
    expect(openDates(now, R, WORKDAYS, '2026-12-02')).toEqual(['2026-12-02', '2026-12-01']);
    expect(openDates(now, R, WORKDAYS, '2026-11-20')).toEqual(['2026-12-02', '2026-12-01']);
  });

  it('1 число — вихідний: закриття все одно 1-го о 12:00 (SPEC §12)', () => {
    // 01.08.2027 — неділя
    expect(closeMoment('2027-07', R)).toEqual(at('2027-08-01', '12:00'));
    expect(canLog('2027-07-30', at('2027-08-01', '12:01'), R, WORKDAYS)).toBe(false);
  });

  it('грудень закривається 1 січня наступного року', () => {
    expect(closeMoment('2026-12', R)).toEqual(at('2027-01-01', '12:00'));
  });

  it('налаштований день і час закриття', () => {
    const r = { ...R, closeDay: 3, closeTime: '18:30' };
    expect(closeMoment('2026-11', r)).toEqual(at('2026-12-03', '18:30'));
    expect(canLog('2026-11-30', at('2026-12-02', '10:00'), r, WORKDAYS)).toBe(true);
  });

  it('після 12:00 1-го відкритий лише новий місяць', () => {
    expect(openDates(at('2026-12-01', '13:00'), R, WORKDAYS)).toEqual(['2026-12-01']);
    expect(openDates(at('2026-12-01', '11:00'), R, WORKDAYS)).toEqual(['2026-12-01', '2026-11-30', '2026-11-29']);
  });

  it('backDays = 0 — тільки сьогодні', () => {
    const r = { ...R, backDays: 0 };
    expect(openDates(at('2026-12-02'), r, WORKDAYS)).toEqual(['2026-12-02']);
    expect(deadline('2026-12-02', r, WORKDAYS)).toEqual(at('2026-12-03', '00:00'));
  });

  it('робочі дні: у понеділок 2 робочих дні назад — це чт і пт', () => {
    const r = { ...R, backMode: 'workdays' as const };
    expect(earliestByBackDays('2026-11-30', r, WORKDAYS)).toBe('2026-11-26');
    // дедлайн для пт 27.11 — кінець вт 01.12, але листопад закривається раніше
    expect(lastDayByBackDays('2026-11-27', r, WORKDAYS)).toBe('2026-12-01');
    expect(deadline('2026-11-27', r, WORKDAYS)).toEqual(at('2026-12-01', '12:00'));
  });

  it('робочі дні: дедлайн для пт 04.12 — кінець вт 08.12', () => {
    const r = { ...R, backMode: 'workdays' as const };
    expect(deadline('2026-12-04', r, WORKDAYS)).toEqual(at('2026-12-09', '00:00'));
  });

  it('canLog і deadline узгоджені: до дедлайну можна, після — ні', () => {
    for (const date of ['2026-11-27', '2026-11-30', '2026-12-01', '2026-12-04']) {
      for (const mode of ['calendar', 'workdays'] as const) {
        const r = { ...R, backMode: mode };
        const dl = deadline(date, r, WORKDAYS);
        expect(canLog(date, new Date(dl.getTime() - 60_000), r, WORKDAYS)).toBe(true);
        expect(canLog(date, new Date(dl.getTime() + 60_000), r, WORKDAYS)).toBe(false);
      }
    }
  });

  it('розбиття: сума частин дорівнює вхідним годинам, кожна ≤ ліміту', () => {
    for (const h of [0.25, 4, 4.25, 6, 7.75, 12, 13.33]) {
      const parts = splitHours(h, 4);
      expect(parts.every((p) => p > 0 && p <= 4)).toBe(true);
      expect(Math.round(parts.reduce((a, b) => a + b, 0) * 100) / 100).toBe(h);
    }
    expect(splitHours(-1, 4)).toEqual([]);
  });
});
