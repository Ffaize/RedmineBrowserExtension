import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCHEDULE, DEFAULT_VERSION_RULE, ruleVersions, releaseDate, sprintContext, sprintFor, stageFor, nextVersionName, versionFor,
  versionsFromRedmine, workdayIndexInSprint, type VersionDef,
} from '../lib/sprints';
import { WORKDAYS } from './helpers';

const DEFAULT_VERSIONS = ruleVersions(DEFAULT_VERSION_RULE);

const S = DEFAULT_SCHEDULE;

describe('sprints', () => {
  it('спринт для дати', () => {
    expect(sprintFor('2026-11-10', S)).toEqual({ number: 102, start: '2026-11-10', end: '2026-11-23' });
    expect(sprintFor('2026-12-02', S)).toEqual({ number: 103, start: '2026-11-24', end: '2026-12-07' });
    expect(sprintFor('2026-11-09', S).number).toBe(101);
    expect(sprintFor('2027-01-05', S).number).toBe(106);
    expect(sprintFor('2027-02-01', S)).toMatchObject({ number: 107, end: '2027-02-01' });
  });

  it('версія, стадія і реліз', () => {
    expect(versionFor(103, DEFAULT_VERSIONS)?.name).toBe('3.9.96');
    expect(stageFor('2026-12-02', S, DEFAULT_VERSIONS)).toBe('development');
    expect(stageFor('2026-12-10', S, DEFAULT_VERSIONS)).toBe('stabilization'); // S104
    const v97 = DEFAULT_VERSIONS.find((v) => v.name === '3.9.97')!;
    expect(releaseDate({ ...v97, release: undefined }, S)).toBe('2027-02-02');
  });

  it('винятки: 4- і 2-спринтові версії', () => {
    const versions: VersionDef[] = [
      { name: '3.9.93', firstSprint: 94, lastSprint: 97 },
      { name: '3.9.95', firstSprint: 100, lastSprint: 101 },
    ];
    expect(versionFor(96, versions)?.name).toBe('3.9.93');
    expect(stageFor(sprintFor('2026-10-27', S).start, S, versions)).toBe('stabilization'); // S101
    expect(stageFor('2026-10-13', S, versions)).toBe('development'); // S100
    expect(releaseDate(versions[1]!, S)).toBe('2026-11-10');
  });

  it('день спринту: ср 02.12 — 7 з 10', () => {
    expect(workdayIndexInSprint('2026-12-02', S, WORKDAYS)).toEqual({ index: 7, total: 10 });
    const ctx = sprintContext('2026-12-02', S, DEFAULT_VERSIONS, WORKDAYS);
    expect(ctx.version?.name).toBe('3.9.96');
    expect(ctx.release).toBe('2026-12-22');
  });

  it('після останньої версії — наступні по 3 спринти автоматично', () => {
    expect(versionFor(110, DEFAULT_VERSIONS)).toEqual({ name: '3.9.98', firstSprint: 108, lastSprint: 110 });
    expect(versionFor(111, DEFAULT_VERSIONS)).toEqual({ name: '3.9.99', firstSprint: 111, lastSprint: 113 });
    expect(versionFor(114, DEFAULT_VERSIONS)?.name).toBe('3.9.100');
    // реліз 3.9.98 — наступний день після S110; контекст бачить версію і стадію
    const ctx = sprintContext('2027-03-10', S, DEFAULT_VERSIONS, WORKDAYS); // S110: 02.03–15.03
    expect(ctx).toMatchObject({ version: { name: '3.9.98' }, stage: 'stabilization', release: '2027-03-16' });
    // ручні версії не в порядку — продовжуємо від тієї, що закінчується найпізніше
    const unsorted: VersionDef[] = [
      { name: '4.1', firstSprint: 108, lastSprint: 109 },
      { name: '4.0', firstSprint: 105, lastSprint: 107 },
    ];
    expect(versionFor(110, unsorted)).toEqual({ name: '4.2', firstSprint: 110, lastSprint: 112 });
    // прогалини між заданими версіями не заповнюються
    expect(versionFor(103, [{ name: '1', firstSprint: 100, lastSprint: 101 }, { name: '2', firstSprint: 104, lastSprint: 106 }])).toBeUndefined();
    // назва без числа в кінці — продовжити неможливо
    expect(versionFor(110, [{ name: 'Зима', firstSprint: 105, lastSprint: 107 }])).toBeUndefined();
  });

  it('назва наступної версії', () => {
    expect(nextVersionName('3.9.97')).toBe('3.9.98');
    expect(nextVersionName('3.9.99')).toBe('3.9.100');
    expect(nextVersionName('v2.09', 2)).toBe('v2.11');
    expect(nextVersionName('beta')).toBeUndefined();
  });

  it('версії з Redmine за due_date', () => {
    const v = versionsFromRedmine([
      { name: '3.9.96', due_date: '2026-12-22' },
      { name: '3.9.95', due_date: '2026-11-10' },
      { name: 'backlog', due_date: null },
    ], S);
    expect(v).toEqual([
      { name: '3.9.95', firstSprint: 101, lastSprint: 101, release: '2026-11-10' },
      { name: '3.9.96', firstSprint: 102, lastSprint: 104, release: '2026-12-22' },
    ]);
  });
});
