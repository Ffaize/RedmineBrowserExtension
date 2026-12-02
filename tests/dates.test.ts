import { describe, expect, it } from 'vitest';
import {
  addDays, addMonths, diffDays, endOfWeek, isISODate, isWorkday, monthEnd, parseDMY, parseTime,
  previousWorkday, startOfWeek, weekdayIndex, weeksOfMonth, workdaysBetween, formatDayHuman, monthTitle,
} from '../lib/dates';
import { WORKDAYS } from './helpers';

describe('dates', () => {
  it('тиждень з понеділка', () => {
    expect(weekdayIndex('2026-11-30')).toBe(0); // пн
    expect(weekdayIndex('2026-12-06')).toBe(6); // нд
    expect(startOfWeek('2026-12-02')).toBe('2026-11-30');
    expect(startOfWeek('2026-12-06')).toBe('2026-11-30');
    expect(endOfWeek('2026-11-30')).toBe('2026-12-06');
  });

  it('межі місяця', () => {
    expect(monthEnd('2026-02')).toBe('2026-02-28');
    expect(monthEnd('2028-02')).toBe('2028-02-29');
    expect(monthEnd('2026-12')).toBe('2026-12-31');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
  });

  it('тижні місяця обрізані межами', () => {
    const w = weeksOfMonth('2026-12');
    expect(w[0]).toEqual({ from: '2026-12-01', to: '2026-12-06' });
    expect(w[w.length - 1]).toEqual({ from: '2026-12-28', to: '2026-12-31' });
    expect(w).toHaveLength(5);
  });

  it('робочі дні в діапазоні', () => {
    expect(workdaysBetween('2026-11-30', '2026-12-06', WORKDAYS)).toHaveLength(5);
    expect(isWorkday('2026-12-05', WORKDAYS)).toBe(false);
    expect(previousWorkday('2026-11-30', WORKDAYS)).toBe('2026-11-27');
  });

  it('арифметика й парсинг', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(diffDays('2026-11-10', '2026-12-02')).toBe(22);
    expect(diffDays('2026-03-28', '2026-03-30')).toBe(2); // перехід на літній час
    expect(isISODate('2026-02-30')).toBe(false);
    expect(parseDMY('10.11.2026')).toBe('2026-11-10');
    expect(parseDMY('31.02.2026')).toBeNull();
    expect(parseTime('17:30')).toBe(1050);
    expect(Number.isNaN(parseTime('25:00'))).toBe(true);
  });

  it('форматування', () => {
    expect(formatDayHuman('2026-12-03')).toBe('чт, 3 груд.');
    expect(monthTitle('2026-12')).toBe('Грудень 2026');
  });
});
