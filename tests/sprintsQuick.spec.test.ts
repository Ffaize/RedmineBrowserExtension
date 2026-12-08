import { describe, expect, it } from 'vitest';
import { DEFAULT_SCHEDULE as S, DEFAULT_VERSION_RULE, releaseDate, ruleVersions, sprintByNumber, sprintContext, sprintFor, stageFor, versionFor } from '../lib/sprints';
import { addDays } from '../lib/dates';
import {
  DEFAULT_QUICK_TASKS, describeTask, isVisible, missingFields, newQuickTaskId, rangeHours, renderSubject, type QuickTask,
} from '../lib/quickTasks';
import { WORKDAYS } from './helpers';

const V = ruleVersions(DEFAULT_VERSION_RULE);

describe('спринти — документ «Version Releases»', () => {
  it('межі спринтів 100–107 (вт–пн, 14 днів), S106–S107 у 2027', () => {
    const expected: [number, string, string][] = [
      [100, '2026-10-13', '2026-10-26'], [101, '2026-10-27', '2026-11-09'], [102, '2026-11-10', '2026-11-23'],
      [103, '2026-11-24', '2026-12-07'], [104, '2026-12-08', '2026-12-21'], [105, '2026-12-22', '2027-01-04'],
      [106, '2027-01-05', '2027-01-18'], [107, '2027-01-19', '2027-02-01'],
    ];
    for (const [n, start, end] of expected) {
      expect(sprintByNumber(n, S)).toEqual({ number: n, start, end });
      expect(sprintFor(start, S).number).toBe(n);
      expect(sprintFor(end, S).number).toBe(n);
    }
  });

  it('реліз — наступний день після останнього спринту версії', () => {
    for (const v of V) {
      expect(releaseDate(v, S)).toBe(addDays(sprintByNumber(v.lastSprint, S).end, 1));
    }
    expect(sprintContext('2026-12-21', S, V, WORKDAYS).release).toBe('2026-12-22');
  });

  it('стабілізація: S104 для 3.9.96, S107 для 3.9.97; S105 — розробка', () => {
    expect(stageFor('2026-12-15', S, V)).toBe('stabilization');
    expect(stageFor('2027-01-25', S, V)).toBe('stabilization');
    expect(stageFor('2026-12-23', S, V)).toBe('development');
    // за правилом версії йдуть далі самі: 3.9.98 = S108–S110, S110 — стабілізація
    expect(versionFor(108, V)).toEqual({ name: '3.9.98', firstSprint: 108, lastSprint: 110 });
    expect(stageFor('2027-02-10', S, V)).toBe('development');
    expect(stageFor('2027-03-10', S, V)).toBe('stabilization');
    expect(stageFor('2027-02-10', S, [])).toBeUndefined();
  });

  it('день спринту: перший робочий день — 1; вихідні — номер попереднього робочого', () => {
    expect(sprintContext('2026-11-24', S, V, WORKDAYS).workdayIndex).toBe(1);
    expect(sprintContext('2026-11-29', S, V, WORKDAYS).workdayIndex).toBe(4);
    expect(sprintContext('2026-12-07', S, V, WORKDAYS)).toMatchObject({ workdayIndex: 10, workdayTotal: 10 });
  });

  it('інша тривалість спринту', () => {
    const s7 = { ...S, lengthDays: 7 };
    expect(sprintFor('2026-11-17', s7).number).toBe(103);
    expect(sprintFor('2026-11-09', s7).number).toBe(101);
  });
});

describe('шаблони мітингів', () => {
  const t = (id: string): QuickTask => DEFAULT_QUICK_TASKS.find((x) => x.id === id) as QuickTask;

  it('дефолтні шаблони зі SPEC §8 на S103', () => {
    const subj = DEFAULT_QUICK_TASKS.map((x) => renderSubject(x.subject, { sprint: 103, version: '3.9.96' }));
    expect(subj).toEqual([
      'Internal Meetings S103', 'Internal Demo S103', 'Internal Planning S103',
      'Introduction to Sprint 104', 'Retrospective S102', 'Air raid alert S103',
    ]);
    expect(t('alert').trackerName).toBe('Operational Activity');
    expect(DEFAULT_QUICK_TASKS.map((x) => missingFields(x))).toEqual([[], [], ['hours'], ['comment'], [], ['range']]);
  });

  it('невідомі змінні лишаються як є; {version} без версії — порожньо', () => {
    expect(renderSubject('X {foo} {sprint}', { sprint: 1 })).toBe('X {foo} 1');
    expect(renderSubject('R {version}', { sprint: 1 })).toBe('R ');
  });

  it('години 0 — питати години; режим інтервалу ігнорує години', () => {
    expect(missingFields({ ...t('daily'), hours: 0 })).toEqual(['hours']);
    expect(missingFields({ ...t('daily'), mode: 'range', hours: 1 })).toEqual(['range']);
    expect(missingFields({ ...t('daily'), hours: null, comment: '  ' })).toEqual(['hours', 'comment']);
  });

  it('підпис: що буде залоговано або що спитає', () => {
    expect(describeTask(t('intro'))).toBe('0.5 год · спитає коментар');
    expect(describeTask(t('alert'))).toBe('«Повітряна тривога» · спитає з–до');
  });


  it('видимість «останні N днів» і дні тижня', () => {
    const last = { ...t('demo'), visibility: { kind: 'lastDays' as const, days: 2 } };
    expect([8, 9, 10].map((i) => isVisible(last, { date: '2026-12-07', workdayIndex: i, workdayTotal: 10 }))).toEqual([false, true, true]);
    const wd = { ...t('demo'), visibility: { kind: 'weekdays' as const, days: [0, 4] } };
    expect(isVisible(wd, { date: '2026-11-30', workdayIndex: 5, workdayTotal: 10 })).toBe(true);
    expect(isVisible(wd, { date: '2026-12-01', workdayIndex: 6, workdayTotal: 10 })).toBe(false);
  });

  it('інтервал: через північ і невалідний час — null', () => {
    expect(rangeHours('23:00', '01:00')).toBeNull();
    expect(rangeHours('10:00', 'abc')).toBeNull();
    expect(rangeHours('09:00', '09:20')).toBe(0.33);
  });

  it('ідентифікатори шаблонів унікальні', () => {
    const ids = new Set(Array.from({ length: 50 }, () => newQuickTaskId()));
    expect(ids.size).toBe(50);
  });
});
