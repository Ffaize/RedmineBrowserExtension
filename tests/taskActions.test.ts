import { describe, expect, it } from 'vitest';
import type { Issue } from '../types/redmine';
import {
  ActionError, DEFAULT_ACTIONS, MrNotFoundError, hasManualMr, mrAnswerKey, actionInputs, appendLines, askToInput, blockedReason, buildUpdate, describeAction, describeText,
  describeValue, fieldLabel, findCustomField, groupIssues, inputDefault, isActionAvailable, needsForm, needsMr, pendingInputs, ChooseUserError, TEAM_PRESET,
  newActionId, normName, normalizeActions, parseInputs, renderValue, unappliedChanges, viaStatus,
  type ResolveContext, type TaskAction,
} from '../lib/taskActions';
import { TEAM_ACTIONS } from './fakeTasks';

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

const TPL = { sprint: 103, version: '3.9.96' };

const ctx = (over: Partial<ResolveContext> = {}): ResolveContext => ({
  me: { id: 5, name: 'Іван Петренко' },
  statuses: STATUSES,
  allowed: null,
  members: [{ id: 5, name: 'Іван Петренко' }, { id: 7, name: 'Vlad Gorshkov' }],
  versions: [{ id: 30, name: '3.9.96' }],
  priorities: [{ id: 2, name: 'Normal' }, { id: 3, name: 'High' }],
  answers: {},
  mrLinks: [],
  tpl: TPL,
  ...over,
});

const ISSUE = task(58666, [1, 'PortX'], 2, undefined, { custom_fields: CF });
const act = (changes: TaskAction['changes'], over: Partial<TaskAction> = {}): TaskAction => ({
  id: 'x', name: 'X', icon: 'flag', type: 'update', fromStatuses: [], confirm: false, enabled: true, changes, ...over,
});
const [START, REVIEW, TESTING] = TEAM_ACTIONS as [TaskAction, TaskAction, TaskAction];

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

describe('стандартні екшени', () => {
  it('«Ready for testing» доступний і з Code Review Approved', () => {
    const from = (status: string): string[] => DEFAULT_ACTIONS.filter((a) => a.type === 'update' && isActionAvailable(a, status)).map((a) => a.id);
    expect(from('Code Review')).toEqual(['testing']);
    expect(from('Code Review Approved')).toEqual(['testing']);
    expect(from('Closed')).toEqual([]);
  });

  it('лише статуси й виконавець — без вгаданих кастомних полів і людей', () => {
    const custom = DEFAULT_ACTIONS.flatMap((a) => a.changes).filter((c) => c.field.kind === 'custom' || c.value.kind === 'user');
    expect(custom).toEqual([]);
    expect(DEFAULT_ACTIONS.map((a) => describeAction(a))).toEqual([
      'Призначено → я · Статус → In Progress', 'Статус → Code Review', 'Статус → Ready for testing', 'відкриває форму логування часу',
    ]);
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

  it('форма потрібна при confirm або {input}; MR — при mrLinks чи {input;type:mr}', () => {
    expect(needsForm(START, ISSUE)).toBe(false);
    expect(needsForm(REVIEW, ISSUE)).toBe(false);
    expect(needsForm(TESTING, ISSUE)).toBe(true);
    expect(needsForm(act([], { confirm: true }), ISSUE)).toBe(true);
    expect(needsForm(act([{ field: { kind: 'std', field: 'notes' }, value: { kind: 'value', value: 'MR: {input;type:mr}' } }]), ISSUE)).toBe(true);
    expect(needsMr(REVIEW)).toBe(true);
    expect(needsMr(START)).toBe(false);
    const log = DEFAULT_ACTIONS[3] as TaskAction;
    expect(log.type).toBe('log');
    expect(needsForm({ ...log, confirm: true }, ISSUE)).toBe(false);
    expect(isActionAvailable(log, 'Будь-який')).toBe(true);
  });

  it('describeAction/Value — людською мовою, плейсхолдери як ‹тип›', () => {
    expect(describeAction(START)).toBe('Призначено → я · Reviewer → Vlad Gorshkov · Developer → я · Статус → In Progress');
    expect(describeAction(TESTING)).toBe('Статус → Ready for testing · Server version → ‹версія› · Parcel locker version → ‹версія›');
    expect(describeValue({ kind: 'value', value: '' })).toBe('(порожньо)');
    expect(describeValue({ kind: 'value', value: 'Зібрано в {input;type:version}, S{input;type:sprint}' })).toBe('Зібрано в ‹версія›, S‹спринт›');
    expect(describeText('{input;type:mr} і {input}')).toBe('‹MR› і ‹текст›');
    expect(describeValue({ kind: 'mrLinks' })).toBe('посилання на MR');
    expect(describeValue({ kind: 'clear' })).toBe('очистити');
    expect(fieldLabel({ kind: 'std', field: 'doneRatio' })).toBe('% виконання');
    expect(normName('In-Progress ')).toBe('inprogress');
  });

  it('newActionId унікальний', () => {
    expect(newActionId()).not.toBe(newActionId());
  });
});

describe('{input…}', () => {
  it('parseInputs: тип, default з дужками всередині, невідомий тип → text, чужі й незакриті дужки', () => {
    const text = 'A {input;type:version} B {input;type:text;default:S{sprint}} {inputs} {input;type:wat;bad} {input';
    const toks = parseInputs(text);
    expect(toks.map((t) => [t.type, t.default])).toEqual([['version', null], ['text', 'S{sprint}'], ['text', null]]);
    expect(text.slice(toks[0]?.start, toks[0]?.end)).toBe('{input;type:version}');
    expect(parseInputs('без плейсхолдерів')).toEqual([]);
  });

  it('inputDefault: версія з крапкою, спринт, MR, default; без контексту — порожньо', () => {
    const [ver, spr, mr, txt, def] = parseInputs('{input;type:version}{input;type:sprint}{input;type:mr}{input}{input;default:v{version}}');
    const full = { tpl: TPL, mrLinks: ['m1', 'm2'] };
    const none = { tpl: null, mrLinks: [] };
    expect([ver, spr, mr, txt, def].map((t) => inputDefault(t as NonNullable<typeof t>, full))).toEqual(['3.9.96.', '103', 'm1\nm2', '', 'v3.9.96']);
    expect([ver, spr, def].map((t) => inputDefault(t as NonNullable<typeof t>, none))).toEqual(['', '', 'v{version}']);
    expect(inputDefault(ver as NonNullable<typeof ver>, { tpl: { sprint: 1 }, mrLinks: [] })).toBe('');
  });

  it('renderValue: текст довкола лишається, відповіді обрізаються, без відповіді — default', () => {
    const c = { tpl: TPL, mrLinks: [] };
    expect(renderValue('Зібрано в {input;type:version} (S{sprint})', 2, { '2:0': ' 3.9.96.15 ' }, c)).toBe('Зібрано в 3.9.96.15 (S103)');
    expect(renderValue('{input;type:version}/{input;type:sprint}', 0, {}, c)).toBe('3.9.96./103');
    expect(renderValue('просто текст', 0, {}, c)).toBe('просто текст');
  });

  it('actionInputs: ключі «зміна:номер», підписи з номером, якщо в значенні кілька', () => {
    const a = act([
      { field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'New' } },
      { field: { kind: 'custom', name: 'Build' }, value: { kind: 'value', value: '{input;type:version} / {input;type:sprint}' } },
      { field: { kind: 'std', field: 'notes' }, value: { kind: 'value', value: '{input}' } },
      { field: { kind: 'custom', name: 'R' }, value: { kind: 'me' } },
    ]);
    expect(actionInputs(a).map((i) => [i.key, i.label, i.token.type])).toEqual([
      ['1:0', 'Build (1)', 'version'], ['1:1', 'Build (2)', 'sprint'], ['2:0', 'Коментар', 'text'],
    ]);
  });

  it('askToInput: старий «спитати» → плейсхолдер', () => {
    expect(askToInput('{version}.')).toBe('{input;type:version}');
    expect(askToInput('')).toBe('{input;type:text}');
    expect(askToInput('S{sprint}')).toBe('{input;type:text;default:S{sprint}}');
  });
});

describe('buildUpdate — екшени команди', () => {
  it('«Взяти в роботу»: я, рев’юер Vlad, девелопер я, In Progress', () => {
    const p = buildUpdate(ISSUE, START, ctx());
    expect(p.update).toEqual({
      assigned_to_id: 5, status_id: 3,
      custom_fields: [{ id: 11, value: '7' }, { id: 12, value: '5' }],
    });
    expect(p.changes.map((c) => `${c.label}=${c.to}`)).toEqual([
      'Призначено=Іван Петренко', 'Reviewer=Vlad Gorshkov', 'Developer=Іван Петренко', 'Статус=In Progress',
    ]);
    expect(p.changes.map((c) => c.key)).toEqual(['assignee', 11, 12, 'status']);
    expect(p.warnings).toEqual([]);
  });

  it('рев’юер за іменем у будь-якому порядку слів; за id — навіть якщо ім’я змінилось', () => {
    const p = buildUpdate(ISSUE, act([{ field: { kind: 'custom', name: 'Reviewer' }, value: { kind: 'user', name: 'gorshkov vlad' } }]), ctx());
    expect(p.update.custom_fields).toEqual([{ id: 11, value: '7' }]);
    const byId = buildUpdate(ISSUE, act([{ field: { kind: 'std', field: 'assignee' }, value: { kind: 'user', name: 'Старе ім’я', id: 7 } }]), ctx());
    expect(byId.update).toEqual({ assigned_to_id: 7 });
  });

  it('«На код-рев’ю»: дописує нові MR з нового рядка, наявні не дублює', () => {
    const p = buildUpdate(ISSUE, REVIEW, ctx({ mrLinks: ['https://gl/mr/1', 'https://gl/mr/2'] }));
    expect(p.update).toEqual({ status_id: 4, custom_fields: [{ id: 13, value: 'https://gl/mr/1\nhttps://gl/mr/2' }] });
    expect(p.changes[1]).toEqual({ key: 13, label: 'PR||MR', to: 'https://gl/mr/1\nhttps://gl/mr/2' });
  });

  it('MR не знайдено: без ручного вводу — MrNotFoundError; вручну — посилання з рядків; порожньо — лише статус', () => {
    const empty = { ...ISSUE, custom_fields: CF.map((f) => (f.id === 13 ? { ...f, value: '' } : f)) };
    expect(() => buildUpdate(empty, REVIEW, ctx())).toThrow(MrNotFoundError);
    expect(() => buildUpdate(empty, REVIEW, ctx())).toThrow('MR для #58666 не знайдено — встав посилання вручну');
    // Поле вже заповнене — вручну не питаємо
    const kept = buildUpdate(ISSUE, REVIEW, ctx());
    expect(kept.update).toEqual({ status_id: 4 });
    expect(kept.warnings).toEqual([]);
    const manual = buildUpdate(ISSUE, REVIEW, ctx({ answers: { [mrAnswerKey(1)]: ' https://gl/mr/5\n\nhttps://gl/mr/6 ' } }));
    expect(manual.update.custom_fields).toEqual([{ id: 13, value: 'https://gl/mr/1\nhttps://gl/mr/5\nhttps://gl/mr/6' }]);
    expect(manual.changes[1]?.to).toBe('https://gl/mr/5\nhttps://gl/mr/6');
    const none = buildUpdate(ISSUE, REVIEW, ctx({ answers: { '1:mr': '  ' } }));
    expect(none.update).toEqual({ status_id: 4 });
    expect(none.warnings).toEqual(['MR не знайдено']);
    expect(hasManualMr({ '1:mr': '' })).toBe(true);
    expect(hasManualMr({ '1:0': 'x' })).toBe(false);
    const dup = buildUpdate(ISSUE, REVIEW, ctx({ mrLinks: ['https://gl/mr/1'] }));
    expect(dup.update).toEqual({ status_id: 4 });
    expect(dup.warnings).toEqual(['MR уже є в полі «PR||MR»']);
  });

  it('«Ready for testing»: версії з форми; без відповіді — поточна версія з крапкою', () => {
    const p = buildUpdate(ISSUE, TESTING, ctx({ answers: { '1:0': ' 3.9.96.15 ' } }));
    expect(p.update).toEqual({ status_id: 5, custom_fields: [{ id: 14, value: '3.9.96.15' }, { id: 15, value: '3.9.96.' }] });
    const empty = buildUpdate(ISSUE, TESTING, ctx({ answers: { '1:0': '', '2:0': '' } }));
    expect(empty.changes[1]).toMatchObject({ label: 'Server version', to: '(порожньо)' });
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

  it('кастомне значення з підстановкою; без спринту — як є', () => {
    const p = buildUpdate(ISSUE, act([{ field: { kind: 'custom', name: 'parcel locker VERSION' }, value: { kind: 'value', value: 'S{sprint}' } }]), ctx());
    expect(p.update.custom_fields).toEqual([{ id: 15, value: 'S103' }]);
    const noTpl = buildUpdate(ISSUE, act([{ field: { kind: 'custom', name: 'Reviewer' }, value: { kind: 'value', value: '{version}' } }]), ctx({ tpl: null }));
    expect(noTpl.update.custom_fields).toEqual([{ id: 11, value: '{version}' }]);
  });

  it('стандартні: призначено (значення/очистити), %, версія (значення/очистити), пріоритет, коментар з {input}', () => {
    const p = buildUpdate(ISSUE, act([
      { field: { kind: 'std', field: 'assignee' }, value: { kind: 'value', value: 'Vlad Gorshkov' } },
      { field: { kind: 'std', field: 'doneRatio' }, value: { kind: 'value', value: '47' } },
      { field: { kind: 'std', field: 'fixedVersion' }, value: { kind: 'value', value: '{version}' } },
      { field: { kind: 'std', field: 'priority' }, value: { kind: 'value', value: 'high' } },
      { field: { kind: 'std', field: 'notes' }, value: { kind: 'value', value: 'Готово в {input;type:version}' } },
    ]), ctx({ answers: { '4:0': '3.9.96.7' } }));
    expect(p.update).toEqual({ assigned_to_id: 7, done_ratio: 50, fixed_version_id: 30, priority_id: 3, notes: 'Готово в 3.9.96.7' });
    expect(p.changes.map((c) => c.to)).toEqual(['Vlad Gorshkov', '50%', '3.9.96', 'High', 'Готово в 3.9.96.7']);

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

  it('кастомне поле: за id, часткова назва («Reviewer» → «Code Reviewer»), кілька кандидатів — не вгадує', () => {
    const fields = [{ id: 21, name: 'Code Reviewer', value: '' }, { id: 22, name: 'Server version', value: '' }, { id: 23, name: 'Locker version', value: '' }];
    expect(findCustomField(fields, { name: 'Перейменоване', id: 22 })?.id).toBe(22);
    expect(findCustomField(fields, { name: 'Reviewer' })?.id).toBe(21);
    expect(findCustomField(fields, { name: 'version' })).toBeUndefined();
    expect(findCustomField(fields, { name: '!!' })).toBeUndefined();
  });

  it('поля немає в задачі — пропускається з попередженням, решта екшену працює', () => {
    const p = buildUpdate(ISSUE, act([
      { field: { kind: 'custom', name: 'QA' }, value: { kind: 'me' } },
      { field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'In Progress' } },
    ]), ctx());
    expect(p.update).toEqual({ status_id: 3 });
    expect(p.warnings).toEqual(['Поле «QA» пропущено — його немає в задачі #58666']);
    const noFields = buildUpdate({ ...ISSUE, custom_fields: undefined }, act([{ field: { kind: 'custom', name: 'Reviewer' }, value: { kind: 'me' } }]), ctx());
    expect(noFields.changes).toEqual([]);
  });

  it('воркфлоу: заборонений перехід — помилка до запису; поточний статус чи дозволений — ок', () => {
    const toReview = act([{ field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'Code Review' } }]);
    expect(() => buildUpdate(ISSUE, toReview, ctx({ allowed: [{ id: 3, name: 'In Progress' }] })))
      .toThrow('Redmine не дозволяє перехід «To Do» → «Code Review»');
    expect(buildUpdate(ISSUE, toReview, ctx({ allowed: [{ id: 4, name: 'Code Review' }] })).update).toEqual({ status_id: 4 });
    const same = act([{ field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'To Do' } }]);
    expect(buildUpdate(ISSUE, same, ctx({ allowed: [] })).update).toEqual({ status_id: 2 });
  });

  it('помилки: немає статусу / користувача / % поза межами / MR у стандартне поле', () => {
    const run = (a: TaskAction): unknown => buildUpdate(ISSUE, a, ctx());
    expect(() => run(act([{ field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'Done' } }]))).toThrow('Статус «Done» не знайдено');
    expect(() => run(act([{ field: { kind: 'custom', name: 'Reviewer' }, value: { kind: 'user', name: 'Хтось' } }]))).toThrow('Користувача «Хтось» немає серед учасників проєкту');
    expect(() => run(act([{ field: { kind: 'std', field: 'doneRatio' }, value: { kind: 'value', value: '120' } }]))).toThrow('% виконання — число від 0 до 100');
    expect(() => run(act([{ field: { kind: 'std', field: 'notes' }, value: { kind: 'mrLinks' } }]))).toThrow(ActionError);
  });
});

describe('blockedReason', () => {
  const issue = task(1, [1, 'P'], 2);
  it('блокує лише відомий заборонений перехід', () => {
    expect(blockedReason(START, issue, STATUSES, [{ id: 4, name: 'Code Review' }])).toBe('Redmine не дозволяє перехід «To Do» → «In Progress»');
    expect(blockedReason(START, issue, STATUSES, [{ id: 3, name: 'In Progress' }])).toBeNull();
    expect(blockedReason(START, issue, STATUSES, null)).toBeNull();
    expect(blockedReason(START, issue, STATUSES, undefined)).toBeNull();
    // без зміни статусу, статус з {input}, невідомий статус, той самий статус
    expect(blockedReason(act([]), issue, STATUSES, [])).toBeNull();
    expect(blockedReason(act([{ field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: '{input}' } }]), issue, STATUSES, [])).toBeNull();
    expect(blockedReason(act([{ field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'Nope' } }]), issue, STATUSES, [])).toBeNull();
    expect(blockedReason(act([{ field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'to do' } }]), issue, STATUSES, [])).toBeNull();
  });
});

describe('проміжний статус', () => {
  const issue = task(1, [1, 'P'], 2);
  const a: TaskAction = { ...START, via: 'Code Review' };

  it('діє лише коли прямий перехід заборонений, а проміжний дозволений', () => {
    const review = { id: 4, name: 'Code Review' };
    expect(viaStatus(a, issue, STATUSES, [review])).toEqual(review);
    expect(blockedReason(a, issue, STATUSES, [review])).toBeNull();
    expect(viaStatus(a, issue, STATUSES, [{ id: 3, name: 'In Progress' }])).toBeNull();
    expect(viaStatus(a, issue, STATUSES, [{ id: 1, name: 'New' }])).toBeNull();
    expect(blockedReason(a, issue, STATUSES, [])).toBe('Redmine не дозволяє перехід «To Do» → «In Progress»');
  });
});

describe('unappliedChanges', () => {
  it('порівнює заплановане з перечитаною задачею', () => {
    const plan = buildUpdate(ISSUE, act([
      { field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'In Progress' } },
      { field: { kind: 'std', field: 'assignee' }, value: { kind: 'me' } },
      { field: { kind: 'std', field: 'doneRatio' }, value: { kind: 'value', value: '50' } },
      { field: { kind: 'std', field: 'fixedVersion' }, value: { kind: 'value', value: '3.9.96' } },
      { field: { kind: 'std', field: 'priority' }, value: { kind: 'value', value: 'High' } },
      { field: { kind: 'std', field: 'notes' }, value: { kind: 'value', value: 'ok' } },
      { field: { kind: 'custom', name: 'Testers' }, value: { kind: 'me' } },
      { field: { kind: 'custom', name: 'Links' }, value: { kind: 'value', value: 'x\r\ny' } },
    ]), ctx());
    const ok: Issue = {
      ...ISSUE, status: { id: 3, name: 'In Progress' }, assigned_to: { id: 5, name: 'I' }, done_ratio: 50,
      fixed_version: { id: 30, name: '3.9.96' }, priority: { id: 3, name: 'High' },
      custom_fields: [{ id: 16, name: 'Testers', value: ['5'] }, { id: 17, name: 'Links', value: 'x\ny' }],
    };
    expect(unappliedChanges(plan, ok)).toEqual([]);
    expect(unappliedChanges(plan, { ...ISSUE, custom_fields: undefined })).toEqual([
      'Статус', 'Призначено', '% виконання', 'Версія', 'Пріоритет', 'Testers', 'Links',
    ]);
    const cleared = buildUpdate(ISSUE, act([
      { field: { kind: 'std', field: 'assignee' }, value: { kind: 'clear' } },
      { field: { kind: 'std', field: 'fixedVersion' }, value: { kind: 'clear' } },
    ]), ctx());
    expect(unappliedChanges(cleared, ISSUE)).toEqual([]);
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

  it('відкидає биті записи й зміни, підставляє дефолти; «спитати» → {input}; id полів і людей зберігаються', () => {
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
          { field: { kind: 'custom', name: 'R', id: 11 }, value: { kind: 'user', name: 'V', id: 7 } },
          { field: { kind: 'custom', name: 'R', id: -1 }, value: { kind: 'user', name: 'V', id: 'x' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'ask', default: 1 } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'ask', default: '{version}.' } },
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
          { field: { kind: 'custom', name: 'R', id: 11 }, value: { kind: 'user', name: 'V', id: 7 } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'user', name: 'V' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'value', value: '{input;type:text}' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'value', value: '{input;type:version}' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'me' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'mrLinks' } },
          { field: { kind: 'custom', name: 'R' }, value: { kind: 'clear' } },
        ],
      },
      { id: 'b', name: 'B', icon: 'test', type: 'log', fromStatuses: [], changes: [], confirm: true, enabled: true },
    ]);
  });
});

describe('заповнені поля не питаються', () => {
  const ask = { kind: 'value' as const, value: '{input;type:text}' };
  const a = act([
    { field: { kind: 'custom', name: 'PR||MR' }, value: ask },
    { field: { kind: 'std', field: 'fixedVersion' }, value: ask },
    { field: { kind: 'custom', name: 'Server version' }, value: ask },
  ]);

  it('заповнене кастомне поле й версія — ні у формі, ні в оновленні', () => {
    const issue = { ...ISSUE, fixed_version: { id: 30, name: '3.9.96' } };
    expect(pendingInputs(a, issue).map((i) => i.change)).toEqual([2]);
    expect(buildUpdate(issue, a, ctx({ answers: { '2:0': '1.0' } })).update).toEqual({ custom_fields: [{ id: 14, value: '1.0' }] });
    expect(needsForm(act([a.changes[0]!]), issue)).toBe(false);
  });
});

describe('виконавець з поля задачі', () => {
  const a = act([{ field: { kind: 'std', field: 'assignee' }, value: { kind: 'field', name: 'Testers' } }]);
  const withTesters = (value: string | string[]): Issue => ({ ...ISSUE, custom_fields: [{ id: 16, name: 'Testers', value }] });

  it('одна людина — призначається; кілька — вибір', () => {
    expect(buildUpdate(withTesters(['7']), a, ctx()).update).toEqual({ assigned_to_id: 7 });
    expect(() => buildUpdate(withTesters(['7', '5']), a, ctx())).toThrow(ChooseUserError);
    expect(buildUpdate(withTesters(['7', '5']), a, ctx({ answers: { '0:who': '5' } })).update).toEqual({ assigned_to_id: 5 });
  });

  it('поля немає чи порожнє — попередження; не для виконавця — помилка; опис', () => {
    expect(buildUpdate(withTesters(''), a, ctx()).warnings).toEqual(['Поле «Testers» порожнє — виконавця не змінено']);
    expect(buildUpdate({ ...ISSUE, custom_fields: [] }, a, ctx()).warnings).toEqual(['Поле «Testers» пропущено — його немає в задачі #58666']);
    const bad = act([{ field: { kind: 'custom', name: 'Developer' }, value: { kind: 'field', name: 'Testers' } }]);
    expect(() => buildUpdate(ISSUE, bad, ctx())).toThrow(ActionError);
    expect(describeValue({ kind: 'field', name: 'Testers' })).toBe('з поля «Testers»');
  });
});

describe('задача без кастомних полів', () => {
  const bare = task(1, [1, 'PortX'], 2);

  it('поле вводу питається; виконавця з поля не чіпаємо, з попередженням', () => {
    const a = act([
      { field: { kind: 'custom', name: 'Server version' }, value: { kind: 'value', value: '{input;type:text}' } },
      { field: { kind: 'std', field: 'assignee' }, value: { kind: 'field', name: 'Testers' } },
    ]);
    expect(pendingInputs(a, bare)).toHaveLength(1);
    expect(buildUpdate(bare, a, ctx()).warnings).toHaveLength(2);
  });
});

describe('набір «Команда»', () => {
  const byId = (id: string): TaskAction => TEAM_PRESET.find((a) => a.id === id) as TaskAction;
  const versions = [{ id: 30, name: '3.9.96' }, { id: 31, name: 'APM - 3.9.94' }];
  const issue: Issue = { ...ISSUE, custom_fields: [{ id: 1, name: 'Developer', value: '' }, { id: 2, name: 'Dev Estimate', value: '' }, { id: 3, name: 'QA', value: '7' }] };
  const statuses = [...STATUSES, { id: 9, name: 'In Progress' }];

  it('«Взяти в роботу»: версія — точна, за закінченням назви, порожня не чіпається, невідома — помилка', () => {
    const a = byId('team-start');
    const run = (ver: string) => buildUpdate(issue, a, ctx({ statuses, versions, answers: { '2:0': '4', '3:0': ver } })).update;
    expect(run('3.9.96').fixed_version_id).toBe(30);
    expect(run('3.9.94').fixed_version_id).toBe(31);
    expect(run('')).not.toHaveProperty('fixed_version_id');
    expect(() => run('1.0')).toThrow(ActionError);
    expect(run('').custom_fields).toEqual([{ id: 1, value: '5' }, { id: 2, value: '4' }]);
  });

  it('«Ready for testing» призначає людину з QA', () => {
    const p = buildUpdate(issue, byId('team-testing'), ctx());
    expect(p.update).toEqual({ status_id: 5, assigned_to_id: 7 });
  });
});

describe('версія без значення', () => {
  it('порожнє значення без поля вводу — помилка «не знайдено»', () => {
    const a = act([{ field: { kind: 'std', field: 'fixedVersion' }, value: { kind: 'value', value: '' } }]);
    expect(() => buildUpdate(ISSUE, a, ctx())).toThrow(ActionError);
  });
});
