import { describe, expect, it } from 'vitest';
import { canLog, closeMoment, deadline, DEFAULT_RULES, openDates, splitHours, type LogRules } from '../lib/rules';
import { at, WORKDAYS } from './helpers';

const R = DEFAULT_RULES;

describe('rules', () => {
  it('закриття місяця — 1 число о 12:00', () => {
    expect(closeMoment('2026-11', R)).toEqual(at('2026-12-01', '12:00'));
    expect(closeMoment('2026-12', R)).toEqual(at('2027-01-01', '12:00'));
  });

  it('ср 02.12: вт і ср відкриті, пн 30.11 закритий (листопад закрито)', () => {
    const now = at('2026-12-02', '10:00');
    expect(canLog('2026-12-02', now, R, WORKDAYS)).toBe(true);
    expect(canLog('2026-12-01', now, R, WORKDAYS)).toBe(true);
    expect(canLog('2026-11-30', now, R, WORKDAYS)).toBe(false);
    expect(canLog('2026-12-03', now, R, WORKDAYS)).toBe(true); // наперед
    expect(openDates(now, R, WORKDAYS)).toEqual(['2026-12-02', '2026-12-01']);
  });

  it('1 грудня: до 12:00 листопад відкритий, після — ні', () => {
    expect(canLog('2026-11-30', at('2026-12-01', '11:59'), R, WORKDAYS)).toBe(true);
    expect(canLog('2026-11-30', at('2026-12-01', '12:00'), R, WORKDAYS)).toBe(false);
    expect(canLog('2026-11-29', at('2026-12-01', '09:00'), R, WORKDAYS)).toBe(true);
    expect(canLog('2026-11-28', at('2026-12-01', '09:00'), R, WORKDAYS)).toBe(false);
  });

  it('дедлайн = min(кінець дня +2, закриття місяця)', () => {
    expect(deadline('2026-12-01', R, WORKDAYS)).toEqual(at('2026-12-04', '00:00'));
    expect(deadline('2026-11-30', R, WORKDAYS)).toEqual(at('2026-12-01', '12:00'));
  });

  it('календарні vs робочі дні', () => {
    const now = at('2026-11-30', '10:00'); // понеділок
    expect(canLog('2026-11-28', now, R, WORKDAYS)).toBe(true); // сб
    expect(canLog('2026-11-27', now, R, WORKDAYS)).toBe(false); // пт — уже закрита
    const W: LogRules = { ...R, backMode: 'workdays' };
    expect(canLog('2026-11-27', now, W, WORKDAYS)).toBe(true);
    expect(canLog('2026-11-26', now, W, WORKDAYS)).toBe(true);
    expect(canLog('2026-11-25', now, W, WORKDAYS)).toBe(false);
  });

  it('розбиття 6 → 4 + 2', () => {
    expect(splitHours(6, 4)).toEqual([4, 2]);
    expect(splitHours(9.5, 4)).toEqual([4, 4, 1.5]);
    expect(splitHours(3, 4)).toEqual([3]);
    expect(splitHours(0, 4)).toEqual([]);
  });
});
