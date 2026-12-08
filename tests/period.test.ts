import { describe, expect, it } from 'vitest';
import { periodFor, shiftAnchor } from '../entrypoints/dashboard/period';
import { DEFAULT_SCHEDULE as S, DEFAULT_VERSION_RULE, ruleVersions, } from '../lib/sprints';

const V = ruleVersions(DEFAULT_VERSION_RULE);

const custom = { from: '2026-11-01', to: '2026-11-15' };

describe('періоди дашборду', () => {
  it('тиждень з понеділка', () => {
    expect(periodFor('week', '2026-12-02', S, V, custom)).toEqual({ from: '2026-11-30', to: '2026-12-06', title: 'Тиждень 30.11 – 06.12' });
  });

  it('спринт', () => {
    expect(periodFor('sprint', '2026-12-02', S, V, custom)).toMatchObject({ from: '2026-11-24', to: '2026-12-07' });
  });

  it('версія 3.9.96 = S102–S104', () => {
    expect(periodFor('version', '2026-12-02', S, V, custom)).toEqual({
      from: '2026-11-10', to: '2026-12-21', title: 'Версія 3.9.96 · S102–S104',
    });
  });

  it('версія не задана — показує спринт', () => {
    expect(periodFor('version', '2026-12-02', S, [], custom)).toMatchObject({ from: '2026-11-24', to: '2026-12-07' });
  });

  it('місяць і діапазон', () => {
    expect(periodFor('month', '2026-12-02', S, V, custom)).toEqual({ from: '2026-12-01', to: '2026-12-31', title: 'Грудень 2026' });
    expect(periodFor('range', '2026-12-02', S, V, custom)).toMatchObject(custom);
  });

  it('стрілки: попередній / наступний період', () => {
    const p = (k: 'week' | 'sprint' | 'version' | 'month', a: string) => periodFor(k, a, S, V, custom);
    expect(p('week', shiftAnchor('week', '2026-12-02', -1, p('week', '2026-12-02'))).from).toBe('2026-11-23');
    expect(p('month', shiftAnchor('month', '2026-12-31', -1, p('month', '2026-12-31'))).from).toBe('2026-11-01');
    expect(p('month', shiftAnchor('month', '2026-01-31', -1, p('month', '2026-01-31'))).from).toBe('2025-12-01');
    expect(p('sprint', shiftAnchor('sprint', '2026-12-02', 1, p('sprint', '2026-12-02'))).from).toBe('2026-12-08');
    expect(p('version', shiftAnchor('version', '2026-12-02', -1, p('version', '2026-12-02'))).title).toContain('3.9.95');
    expect(p('version', shiftAnchor('version', '2026-12-02', 1, p('version', '2026-12-02'))).title).toContain('3.9.97');
    expect(shiftAnchor('range', '2026-12-02', 1, periodFor('range', '2026-12-02', S, V, custom))).toBe('2026-12-02');
  });
});
