import { describe, expect, it } from 'vitest';
import { badgeText, daysWord, formatHours, formatSigned, parseHours, plural, round2 } from '../lib/format';

describe('format', () => {
  it('години десяткові без зайвого .0 (SPEC: «5.5», не «5.50» / «8.0»)', () => {
    expect(formatHours(8)).toBe('8');
    expect(formatHours(5.5)).toBe('5.5');
    expect(formatHours(0.25)).toBe('0.25');
    expect(formatHours(0)).toBe('0');
    expect(formatHours(0.1 + 0.2)).toBe('0.3');
    expect(formatHours(7.999999)).toBe('8');
  });

  it('round2 без похибок float', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(0.1 + 0.7)).toBe(0.8);
    expect(round2(-1.234)).toBe(-1.23);
  });

  it('різниця зі знаком', () => {
    expect(formatSigned(2)).toBe('+2');
    expect(formatSigned(-1.5)).toBe('−1.5');
    expect(formatSigned(0)).toBe('0');
    expect(formatSigned(0.001)).toBe('0');
  });

  it('бейдж: «5.5», без «.0», не довше 4 символів', () => {
    expect(badgeText(5.5)).toBe('5.5');
    expect(badgeText(8)).toBe('8');
    expect(badgeText(0)).toBe('0');
    // чверті години не округлюються, поки влазять у 4 символи
    expect(badgeText(1.25)).toBe('1.25');
    expect(badgeText(6.75)).toBe('6.75');
    expect(badgeText(12.75)).toBe('12.8');
    expect(badgeText(123.4)).toBe('123');
    for (const h of [0.25, 5.75, 12.75, 99.9, 123.4, 1000]) {
      expect(badgeText(h).length).toBeLessThanOrEqual(4);
      expect(badgeText(h)).not.toMatch(/\.0$/);
    }
  });

  it('множина українською', () => {
    const f = (n: number): string => plural(n, 'день', 'дні', 'днів');
    expect([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 101, 111, 112].map(f)).toEqual([
      'день', 'дні', 'дні', 'днів', 'днів', 'днів', 'днів', 'день', 'дні', 'днів', 'день', 'днів', 'днів',
    ]);
    expect(daysWord(0)).toBe('днів');
  });

  it('парсинг годин: кома, крапка, години:хвилини', () => {
    expect(parseHours('1,5')).toBe(1.5);
    expect(parseHours('1.5')).toBe(1.5);
    expect(parseHours(' 2 ')).toBe(2);
    expect(parseHours('1:30')).toBe(1.5);
    expect(parseHours('0:15')).toBe(0.25);
    expect(parseHours('')).toBeNull();
    expect(parseHours('abc')).toBeNull();
    expect(parseHours('-1')).toBeNull();
    expect(parseHours('Infinity')).toBeNull();
  });
});
