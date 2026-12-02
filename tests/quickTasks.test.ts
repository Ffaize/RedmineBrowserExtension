import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QUICK_TASKS, describeTask, isOneClick, isVisible, matchIssueBySubject, missingFields, rangeHours,
  renderSubject, type QuickTask,
} from '../lib/quickTasks';

const byId = (id: string): QuickTask => {
  const t = DEFAULT_QUICK_TASKS.find((x) => x.id === id);
  if (!t) throw new Error(id);
  return t;
};

describe('quickTasks', () => {
  it('підстановка {sprint±1} і {version}', () => {
    const ctx = { sprint: 103, version: '3.9.96' };
    expect(renderSubject('Internal Meetings S{sprint}', ctx)).toBe('Internal Meetings S103');
    expect(renderSubject('Introduction to Sprint {sprint+1}', ctx)).toBe('Introduction to Sprint 104');
    expect(renderSubject('Retrospective S{sprint-1}', ctx)).toBe('Retrospective S102');
    expect(renderSubject('Release {version} / S{ sprint + 2 }', ctx)).toBe('Release 3.9.96 / S105');
  });

  it('що спитати', () => {
    expect(isOneClick(byId('daily'))).toBe(true);
    expect(missingFields(byId('planning'))).toEqual(['hours']);
    expect(missingFields(byId('intro'))).toEqual(['comment']);
    expect(missingFields(byId('alert'))).toEqual(['range']);
    expect(describeTask(byId('daily'))).toBe('0.5 год · «Daily»');
    expect(describeTask(byId('planning'))).toBe('«Sprint planning» · спитає години');
  });

  it('видимість «перші N днів»', () => {
    const t: QuickTask = { ...byId('planning'), visibility: { kind: 'firstDays', days: 2 } };
    const ctx = { date: '2026-11-24', workdayTotal: 10 };
    expect(isVisible(t, { ...ctx, workdayIndex: 1 })).toBe(true);
    expect(isVisible(t, { ...ctx, workdayIndex: 2 })).toBe(true);
    expect(isVisible(t, { ...ctx, workdayIndex: 3 })).toBe(false);
    const last: QuickTask = { ...t, visibility: { kind: 'lastDays', days: 1 } };
    expect(isVisible(last, { ...ctx, workdayIndex: 10 })).toBe(true);
    expect(isVisible(last, { ...ctx, workdayIndex: 9 })).toBe(false);
    expect(isVisible({ ...t, enabled: false, visibility: { kind: 'always' } }, { ...ctx, workdayIndex: 1 })).toBe(false);
    const wd: QuickTask = { ...t, visibility: { kind: 'weekdays', days: [1] } }; // вівторок
    expect(isVisible(wd, { ...ctx, workdayIndex: 1 })).toBe(true);
  });

  it('інтервал з–до', () => {
    expect(rangeHours('10:15', '11:00')).toBe(0.75);
    expect(rangeHours('11:00', '10:00')).toBeNull();
  });

  it('пошук задачі за точною темою', () => {
    const issues = [
      { id: 1, subject: 'Internal Meetings S1030', updated_on: '2026-12-01' },
      { id: 2, subject: 'internal meetings  S103', updated_on: '2026-11-01' },
      { id: 3, subject: 'Internal Meetings S103', updated_on: '2026-12-01' },
    ];
    expect(matchIssueBySubject(issues, 'Internal Meetings S103')?.id).toBe(3);
    expect(matchIssueBySubject(issues, 'Nope')).toBeUndefined();
  });
});
