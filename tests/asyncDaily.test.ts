import { describe, expect, it } from 'vitest';
import { setLang } from '../lib/i18n';
import { SEPARATOR, buildDaily, dailyItems, isInProgress, issueTitle } from '../lib/asyncDaily';
import { DEFAULT_QUICK_TASKS, isMeetingSubject } from '../lib/quickTasks';
import type { Issue } from '../types/redmine';
import { entry } from './helpers';

const iss = (id: number, subject: string, tracker = 'Feature', project = 'APM solution', status = 'Testing'): Issue => ({
  id, subject, tracker: { id: 2, name: tracker }, project: { id: 1, name: project }, status: { id: 3, name: status }, updated_on: '',
});

const A = iss(56874, 'Code with access to Suppa', 'Feature', "Sainsbury's");
const B = iss(51814, '[P4] StatisticController — integration-тести');
const DAILY = iss(58451, 'Internal Meetings S103', 'Meeting', 'Internal');

describe('isMeetingSubject', () => {
  it('тема з шаблону з будь-яким спринтом / версією, без регістру й зайвих пробілів', () => {
    expect(isMeetingSubject('Internal Meetings S101', DEFAULT_QUICK_TASKS)).toBe(true);
    expect(isMeetingSubject('  internal   meetings s7 ', DEFAULT_QUICK_TASKS)).toBe(true);
    expect(isMeetingSubject('Introduction to Sprint 104', DEFAULT_QUICK_TASKS)).toBe(true);
    expect(isMeetingSubject('Internal Meetings S103 extra', DEFAULT_QUICK_TASKS)).toBe(false);
    expect(isMeetingSubject('Code (Suppa)', DEFAULT_QUICK_TASKS)).toBe(false);
    const ver = [{ ...DEFAULT_QUICK_TASKS[0]!, subject: 'Release {version} (check)' }];
    expect(isMeetingSubject('Release 3.9.96 (check)', ver)).toBe(true);
    expect(isMeetingSubject('Release 3.9.96 check', ver)).toBe(false);
  });
});

describe('dailyItems', () => {
  it('групує записи дня за задачею в порядку створення; коментарі унікальні; мітинги позначені; без задачі — пропуск', () => {
    const e1 = { ...entry('2026-12-01', 1, { issue: B.id, comments: 'тести' }), created_on: '2026-12-01T09:00:00Z' };
    const e2 = { ...entry('2026-12-01', 2, { issue: A.id, comments: 'перевірка' }), created_on: '2026-12-01T08:00:00Z' };
    const e3 = { ...entry('2026-12-01', 0.25, { issue: A.id, comments: ' перевірка ' }), created_on: '2026-12-01T10:00:00Z' };
    const e4 = { ...entry('2026-12-01', 0.5, { issue: A.id, comments: '' }), created_on: '2026-12-01T11:00:00Z' };
    const e5 = { ...entry('2026-12-01', 0.5, { issue: DAILY.id, comments: 'Daily' }), created_on: '2026-12-01T07:00:00Z' };
    const other = [entry('2026-11-30', 3, { issue: A.id }), entry('2026-12-01', 1), entry('2026-12-01', 1, { issue: 999 })];
    const map = new Map([A, B, DAILY].map((i) => [i.id, i]));
    const items = dailyItems([e1, e2, e3, e4, e5, ...other], '2026-12-01', map, DEFAULT_QUICK_TASKS);
    expect(items.map((i) => [i.issue.id, i.hours, i.comments, i.meeting])).toEqual([
      [DAILY.id, 0.5, ['Daily'], true],
      [A.id, 2.75, ['перевірка'], false],
      [B.id, 1, ['тести'], false],
    ]);
  });
});

describe('buildDaily', () => {
  const items = [
    { issue: A, hours: 2, comments: ['не змогла перевірити', 'лист прийшов'], meeting: false },
    { issue: B, hours: 1, comments: [], meeting: false },
  ];
  const plan = [iss(58206, 'Перевірка <PinPad> & роутера', 'Feature', 'APM solution', 'In Progress')];

  it('текст: «Задача / Статус», розділювач, план без статусу', () => {
    const { text } = buildDaily(items, plan, 'https://r.test');
    expect(text).toBe([
      "Задача: Feature #56874: Code with access to Suppa - Sainsbury's - Redmine",
      'Статус: не змогла перевірити; лист прийшов',
      SEPARATOR,
      'Задача: Feature #51814: [P4] StatisticController — integration-тести - APM solution - Redmine',
      'Статус: ',
      SEPARATOR,
      'План на сьогодні: Feature #58206: Перевірка <PinPad> & роутера - APM solution - Redmine',
    ].join('\n'));
  });

  it('HTML: жирні мітки, задачі — посиланнями, екранування', () => {
    const { html } = buildDaily(items.slice(0, 1), plan, 'https://r.test');
    expect(html).toBe([
      "<b>Задача:</b> <a href=\"https://r.test/issues/56874\">Feature #56874: Code with access to Suppa - Sainsbury's - Redmine</a>",
      '<b>Статус:</b> не змогла перевірити; лист прийшов',
      SEPARATOR,
      '<b>План на сьогодні:</b> <a href="https://r.test/issues/58206">Feature #58206: Перевірка &lt;PinPad&gt; &amp; роутера - APM solution - Redmine</a>',
    ].join('<br>'));
    expect(buildDaily([{ ...items[0]!, comments: ['"x"'] }], [], 'u').html).toContain('&quot;x&quot;');
  });

  it('без плану — без хвостового розділювача; лише план — без розділювача; нічого — порожньо', () => {
    expect(buildDaily(items.slice(0, 1), [], 'u').text.endsWith(SEPARATOR)).toBe(false);
    expect(buildDaily([], plan, 'u').text.startsWith('План на сьогодні:')).toBe(true);
    expect(buildDaily([], [], 'u')).toEqual({ text: '', html: '' });
  });

  it('англійською: мітки звіту перекладені', () => {
    setLang('en');
    const { text, html } = buildDaily(items.slice(0, 1), plan, 'https://r.test');
    expect(text.split('\n')).toEqual([
      "Issue: Feature #56874: Code with access to Suppa - Sainsbury's - Redmine",
      'Status: не змогла перевірити; лист прийшов',
      SEPARATOR,
      'Plan for today: Feature #58206: Перевірка <PinPad> & роутера - APM solution - Redmine',
    ]);
    expect(html).toContain('<b>Issue:</b> <a href=');
    expect(html).toContain('<b>Plan for today:</b>');
  });

  it('issueTitle / isInProgress', () => {
    expect(issueTitle(B)).toBe('Feature #51814: [P4] StatisticController — integration-тести - APM solution - Redmine');
    expect(isInProgress(iss(1, 'x', 'Bug', 'P', ' in progress '))).toBe(true);
    expect(isInProgress(iss(1, 'x', 'Bug', 'P', 'Testing'))).toBe(false);
  });
});
