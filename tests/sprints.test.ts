import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCHEDULE, DEFAULT_VERSION_RULE, ruleVersions, releaseDate, sprintContext, sprintFor, stageFor, versionFor,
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
