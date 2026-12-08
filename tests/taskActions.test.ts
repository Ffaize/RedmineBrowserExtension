import { describe, expect, it } from 'vitest';
import type { Issue } from '../types/redmine';
import {
  ActionError, DEFAULT_ACTIONS, appendLines, askDefault, askedChanges, buildUpdate, describeAction, describeValue,
  fieldLabel, groupIssues, isActionAvailable, needsForm, needsMr, newActionId, normName, normalizeActions,
  type ResolveContext, type TaskAction,
} from '../lib/taskActions';

const STATUSES = [
  { id: 1, name: 'New' }, { id: 2, name: 'To Do' }, { id: 3, name: 'In Progress' },
  { id: 4, name: 'Code Review' }, { id: 5, name: 'Ready for testing' },
];

function task(id: number, project: [number, string], status: number, updated = '2026-12-01T10:00:00Z', extra: Partial<Issue> = {}): Issue {
  return {
    id, subject: `Task ${id}`, project: { id: project[0], name: project[1] }, tracker: { id: 2, name: 'Feature' },
    status: STATUSES.find((s) => s.id === status) ?? { id: status, name: `S${status}` }, updated_on: updated, ...extra,
  };
}

const CF = [
  { id: 11, name: 'Reviewer', value: '' },
  { id: 12, name: 'Developer', value: '' },
  { id: 13, name: 'PR||MR', value: 'https://gl/mr/1' },
  { id: 14, name: 'Server version', value: '' },
  { id: 15, name: 'Parcel locker version', value: null },
  { id: 16, name: 'Testers', value: ['7'], multiple: true },
  { id: 17, name: 'Links', value: ['a', 'b'] },
];

const ctx = (over: Partial<ResolveContext> = {}): ResolveContext => ({
  me: { id: 5, name: 'Іван Петренко' },
  statuses: STATUSES,
  members: [{ id: 5, name: 'Іван Петренко' }, { id: 7, name: 'Vlad Gorshkov' }],
  versions: [{ id: 30, name: '3.9.96' }],
  priorities: [{ id: 2, name: 'Normal' }, { id: 3, name: 'High' }],
  asked: {},
  mrLinks: [],
  tpl: { sprint: 103, version: '3.9.96' },
  ...over,
});

const ISSUE = task(58666, [1, 'PortX'], 2, undefined, { custom_fields: CF });
const act = (changes: TaskAction['changes'], over: Partial<TaskAction> = {}): TaskAction => ({
  id: 'x', name: 'X', icon: 'flag', type: 'update', fromStatuses: [], confirm: false, enabled: true, changes, ...over,
});

describe('groupIssues', () => {
  it('групує за проєктом (за назвою), всередині — за порядком статусів Redmine, потім новіші', () => {
    const list = [
      task(1, [2, 'Zeta'], 3),
      task(2, [1, 'Alpha'], 4),
      task(3, [1, 'Alpha'], 2, '2026-12-01T10:00:00Z'),
      task(4, [1, 'Alpha'], 2, '2026-12-02T10:00:00Z'),
      task(5, [1, 'Alpha'], 99),
    ];
    const g = groupIssues(list, STATUSES);
    expect(g.map((x) => x.project.name)).toEqual(['Alpha', 'Zeta']);
    expect(g[0]?.issues.map((i) => i.id)).toEqual([4, 3, 2, 5]);
  });
});

describe('доступність і опис', () => {
  it('за статусом без урахування регістру й пробілів; порожньо — будь-який; вимкнений — ні', () => {
    const a = act([], { fromStatuses: ['In Progress'] });
    expect(isActionAvailable(a, 'InProgress')).toBe(true);
    expect(isActionAvailable(a, 'in-progress')).toBe(true);
    expect(isActionAvailable(a, 'To Do')).toBe(false);
    expect(isActionAvailable(act([]), 'Будь-що')).toBe(true);
    expect(isActionAvailable(act([], { enabled: false }), 'New')).toBe(false);
  });

  it('форма потрібна при confirm або «спитати»; MR — при mrLinks', () => {
    const [start, review, testing] = DEFAULT_ACTIONS as [TaskAction, TaskAction, TaskAction];
    expect(needsForm(start)).toBe(false);
    expect(needsForm(review)).toBe(false);
    expect(needsForm(testing)).toBe(true);
    expect(needsForm(act([], { confirm: true }))).toBe(true);
    expect(askedChanges(testing)).toEqual([1, 2]);
    expect(needsMr(review)).toBe(true);
    expect(needsMr(start)).toBe(false);
    const log = DEFAULT_ACTIONS[3] as TaskAction;
    expect(log.type).toBe('log');
    expect(needsForm({ ...log, confirm: true })).toBe(false);
    expect(describeAction(log)).toBe('відкриває форму логування часу');
    expect(isActionAvailable(log, 'Будь-який')).toBe(true);
  });

  it('describeAction/Value — людською мовою', () => {
    expect(describeAction(DEFAULT_ACTIONS[0] as TaskAction)).toBe('Призначено → я · Reviewer → Vlad Gorshkov · Developer → я · Статус → In Progress');
    expect(describeValue({ kind: 'value', value: '' })).toBe('(порожньо)');
    expect(describeValue({ kind: 'ask', default: '' })).toBe('спитати');
    expect(describeValue({ kind: 'ask', default: '{version}.' })).toBe('спитати ({version}.)');
    expect(describeValue({ kind: 'mrLinks' })).toBe('посилання на MR');
    expect(describeValue({ kind: 'clear' })).toBe('очистити');
    expect(fieldLabel({ kind: 'std', field: 'doneRatio' })).toBe('% виконання');
    expect(normName('In-Progress ')).toBe('inprogress');
  });

  it('askDefault підставляє версію; без спринту — як є', () => {
    expect(askDefault({ kind: 'ask', default: '{version}.' }, { sprint: 103, version: '3.9.96' })).toBe('3.9.96.');
    expect(askDefault({ kind: 'ask', default: '{version}.' }, null)).toBe('{version}.');
  });

  it('newActionId унікальний', () => {
    expect(newActionId()).not.toBe(newActionId());
  });
});

describe('buildUpdate — пресети', () => {
  it('«Взяти в роботу»: я, рев’юер Vlad, девелопер я, In Progress', () => {
    const p = buildUpdate(ISSUE, DEFAULT_ACTIONS[0] as TaskAction, ctx());
    expect(p.update).toEqual({
      assigned_to_id: 5, status_id: 3,
      custom_fields: [{ id: 11, value: '7' }, { id: 12, value: '5' }],
    });
    expect(p.changes.map((c) => `${c.label}=${c.to}`)).toEqual([
      'Призначено=Іван Петренко', 'Reviewer=Vlad Gorshkov', 'Developer=Іван Петренко', 'Статус=In Progress',
    ]);
    expect(p.warnings).toEqual([]);
  });

  it('рев’юер за іменем у будь-якому порядку слів', () => {
    const p = buildUpdate(ISSUE, act([{ field: { kind: 'custom', name: 'Reviewer' }, value: { kind: 'user', name: 'gorshkov vlad' } }]), ctx());
    expect(p.update.custom_fields).toEqual([{ id: 11, value: '7' }]);
  });

  it('«На код-рев’ю»: дописує нові MR з нового рядка, наявні не дублює', () => {
    const p = buildUpdate(ISSUE, DEFAULT_ACTIONS[1] as TaskAction, ctx({ mrLinks: ['https://gl/mr/1', 'https://gl/mr/2'] }));
    expect(p.update).toEqual({ status_id: 4, custom_fields: [{ id: 13, value: 'https://gl/mr/1\nhttps://gl/mr/2' }] });
    expect(p.changes[1]).toEqual({ label: 'PR||MR', to: 'https://gl/mr/1\nhttps://gl/mr/2' });
  });

  it('MR не знайдено / вже є — статус міняється, поле ні, є попередження', () => {
    const none = buildUpdate(ISSUE, DEFAULT_ACTIONS[1] as TaskAction, ctx());
    expect(none.update).toEqual({ status_id: 4 });
    expect(none.warnings).toEqual(['Відкритих MR не знайдено']);
    const dup = buildUpdate(ISSUE, DEFAULT_ACTIONS[1] as TaskAction, ctx({ mrLinks: ['https://gl/mr/1'] }));
    expect(dup.update).toEqual({ status_id: 4 });
    expect(dup.warnings).toEqual(['MR уже є в полі «PR||MR»']);
  });

  it('«Ready for testing»: версії з форми; без відповіді — дефолт з {version}', () => {
    const t = DEFAULT_ACTIONS[2] as TaskAction;
    const p = buildUpdate(ISSUE, t, ctx({ asked: { 1: ' 3.9.96.15 ' } }));
    expect(p.update).toEqual({ status_id: 5, custom_fields: [{ id: 14, value: '3.9.96.15' }, { id: 15, value: '3.9.96.' }] });
    const empty = buildUpdate(ISSUE, t, ctx({ asked: { 1: '', 2: '' } }));
    expect(empty.changes[1]).toEqual({ label: 'Server version', to: '(порожньо)' });
  });
});

describe('buildUpdate — поля і значення', () => {
  it('multiple-поле — масив; очищення — порожній масив; масив у значенні — через рядки', () => {
    const p = buildUpdate(ISSUE, act([
      { field: { kind: 'custom', name: 'Testers' }, value: { kind: 'me' } },
      { field: { kind: 'custom', name: 'Links' }, value: { kind: 'mrLinks' } },
      { field: { kind: 'custom', name: 'Parcel locker version' }, value: { kind: 'mrLinks' } },
    ]), ctx({ mrLinks: ['c'] }));
    expect(p.update.custom_fields).toEqual([{ id: 16, value: ['5'] }, { id: 17, value: 'a\nb\nc' }, { id: 15, value: 'c' }]);
    const cleared = buildUpdate(ISSUE, act([{ field: { kind: 'custom', name: 'Testers' }, value: { kind: 'clear' } }]), ctx());
    expect(cleared.update.custom_fields).toEqual([{ id: 16, value: [] }]);
    expect(cleared.changes[0]?.to).toBe('(очищено)');
  });

  it('кастомне значення з підстановкою; поле без значення — порожній рядок', () => {
    const p = buildUpdate(ISSUE, act([{ field: { kind: 'custom', name: 'parcel locker VERSION' }, value: { kind: 'value', value: 'S{sprint}' } }]), ctx());
    expect(p.update.custom_fields).toEqual([{ id: 15, value: 'S103' }]);
    const noTpl = buildUpdate(ISSUE, act([{ field: { kind: 'custom', name: 'Reviewer' }, value: { kind: 'value', value: '{version}' } }]), ctx({ tpl: null }));
    expect(noTpl.update.custom_fields).toEqual([{ id: 11, value: '{version}' }]);
  });

  it('стандартні: призначено (значення/очистити), %, версія (значення/очистити), пріоритет, коментар', () => {
    const p = buildUpdate(ISSUE, act([
      { field: { kind: 'std', field: 'assignee' }, value: { kind: 'value', value: 'Vlad Gorshkov' } },
      { field: { kind: 'std', field: 'doneRatio' }, value: { kind: 'value', value: '47' } },
      { field: { kind: 'std', field: 'fixedVersion' }, value: { kind: 'value', value: '{version}' } },
      { field: { kind: 'std', field: 'priority' }, value: { kind: 'value', value: 'high' } },
      { field: { kind: 'std', field: 'notes' }, value: { kind: 'ask', default: 'Готово' } },
    ]), ctx());
    expect(p.update).toEqual({ assigned_to_id: 7, done_ratio: 50, fixed_version_id: 30, priority_id: 3, notes: 'Готово' });
    expect(p.changes.map((c) => c.to)).toEqual(['Vlad Gorshkov', '50%', '3.9.96', 'High', 'Готово']);

    const clear = buildUpdate(ISSUE, act([
      { field: { kind: 'std', field: 'assignee' }, value: { kind: 'clear' } },
      { field: { kind: 'std', field: 'fixedVersion' }, value: { kind: 'clear' } },
      { field: { kind: 'std', field: 'notes' }, value: { kind: 'value', value: '' } },
      { field: { kind: 'std', field: 'doneRatio' }, value: { kind: 'value', value: '' } },
    ]), ctx());
    expect(clear.update).toEqual({ assigned_to_id: '', fixed_version_id: '', done_ratio: 0 });
    expect(clear.changes.map((c) => c.to)).toEqual(['(нікого)', '(без версії)', '0%']);
  });

  it('призначено: користувач за іменем або id; статус за id', () => {
    const p = buildUpdate(ISSUE, act([
      { field: { kind: 'std', field: 'assignee' }, value: { kind: 'user', name: '7' } },
      { field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: '5' } },
    ]), ctx());
    expect(p.update).toEqual({ assigned_to_id: 7, status_id: 5 });
  });

  it('кастомне поле: часткова назва («Reviewer» → «Code Reviewer»), кілька кандидатів — не вгадує', () => {
    const issue = { ...ISSUE, custom_fields: [{ id: 21, name: 'Code Reviewer', value: '' }, { id: 22, name: 'Server version', value: '' }, { id: 23, name: 'Locker version', value: '' }] };
    const p = buildUpdate(issue, act([{ field: { kind: 'custom', name: 'Reviewer' }, value: { kind: 'me' } }]), ctx());
    expect(p.update.custom_fields).toEqual([{ id: 21, value: '5' }]);
    expect(() => buildUpdate(issue, act([{ field: { kind: 'custom', name: 'version' }, value: { kind: 'me' } }]), ctx())).toThrow('Поля задачі: Code Reviewer, Server version, Locker version');
    expect(() => buildUpdate(issue, act([{ field: { kind: 'custom', name: '!!' }, value: { kind: 'me' } }]), ctx())).toThrow('немає поля');
  });

  it('помилки: немає статусу / користувача / поля / % поза межами / MR у стандартне поле', () => {
    const run = (a: TaskAction): unknown => buildUpdate(ISSUE, a, ctx());
    expect(() => run(act([{ field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'Done' } }]))).toThrow('Статус «Done» не знайдено');
    expect(() => run(act([{ field: { kind: 'custom', name: 'Reviewer' }, value: { kind: 'user', name: 'Хтось' } }]))).toThrow('Користувача «Хтось» немає серед учасників проєкту');
    expect(() => run(act([{ field: { kind: 'custom', name: 'QA' }, value: { kind: 'me' } }], { name: 'Тест' }))).toThrow('У задачі #58666 немає поля «QA» — перевір екшен «Тест» у налаштуваннях. Поля задачі: Reviewer, Developer, PR||MR');
    expect(() => run(act([{ field: { kind: 'std', field: 'doneRatio' }, value: { kind: 'value', value: '120' } }]))).toThrow('% виконання — число від 0 до 100');
    expect(() => run(act([{ field: { kind: 'std', field: 'notes' }, value: { kind: 'mrLinks' } }]))).toThrow(ActionError);
    expect(() => buildUpdate({ ...ISSUE, custom_fields: undefined }, act([{ field: { kind: 'custom', name: 'Reviewer' }, value: { kind: 'me' } }]), ctx())).toThrow('немає поля');
  });
});

describe('appendLines', () => {
  it('порожнє поле, CRLF, дублікати', () => {
    expect(appendLines('', ['a', 'a'])).toBe('a');
    expect(appendLines('a\r\n\r\nb ', ['b', 'c'])).toBe('a\nb\nc');
    expect(appendLines('a', ['a'])).toBeNull();
  });
});

describe('normalizeActions', () => {
  it('не масив → стандартні', () => {
    expect(normalizeActions(undefined)).toBe(DEFAULT_ACTIONS);
  });

  it('відкидає биті записи й зміни, підставляє дефолти', () => {
    const out = normalizeActions([
      null,
      { name: 'без id' },
      {
        id: 'a', name: 5, icon: 'rocket', fromStatuses: ['New', 3], confirm: 'yes', enabled: false,
        changes: [
          null,
          { field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'Done' } },
          { field: { kind: 'std', field: 'nope' }, value: { kind: 'me' } },
          { field: { kind: 'custom', name: ' ' }, value: { kind: 'me' } },
          { field: 'x', value: { kind: 'me' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'user', name: 'V' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'ask', default: 1 } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'me' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'mrLinks' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'clear' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'bad' } },
          { field: { kind: 'custom', name: 'R' }, value: 'x' },
        ],
      },
      { id: 'b', name: 'B', icon: 'test', type: 'log', fromStatuses: 'New', changes: 'x', confirm: true },
    ]);
    expect(out).toEqual([
      {
        id: 'a', name: '', icon: 'play', type: 'update', fromStatuses: ['New'], confirm: false, enabled: false,
        changes: [
          { field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'Done' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'user', name: 'V' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'ask', default: '' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'me' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'mrLinks' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'clear' } },
        ],
      },
      { id: 'b', name: 'B', icon: 'test', type: 'log', fromStatuses: [], changes: [], confirm: true, enabled: true },
    ]);
  });
});
