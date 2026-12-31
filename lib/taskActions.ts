/**
 * Таски на мені й екшени над ними (чисті функції, без I/O).
 *
 * Екшен = іконка + «з яких статусів» + список змін «поле → значення».
 * Поля й користувачі зберігаються з id із Redmine (вибір зі списку в налаштуваннях) і назвою — запасний пошук.
 * Статуси, версії, пріоритети — назвами, id знаходяться під час запуску.
 *
 * У текстових значеннях працюють плейсхолдери:
 * - `{version}`, `{sprint}`, `{sprint±N}` — підставляються мовчки;
 * - `{input;type:version|sprint|text|mr;default:…}` — поле вводу у формі перед запуском,
 *   заповнене поточною версією / спринтом / default / посиланнями на MR; текст довкола лишається як є.
 *   Якщо кастомне поле чи версія в задачі вже заповнені — не питаємо й не чіпаємо.
 */
import type { CustomFieldValue, IdName, Issue, IssueStatus, IssueUpdate } from '../types/redmine';
import { renderSubject, type SubjectContext } from './quickTasks';
import { diffDays, todayISO, type ISODate } from './dates';
import { tr } from './i18n';

export type StdField = 'status' | 'assignee' | 'doneRatio' | 'fixedVersion' | 'priority' | 'notes';

/** Кастомне поле: id з Redmine (надійно), назва — для показу й запасного пошуку. */
export type FieldRef = { kind: 'std'; field: StdField } | { kind: 'custom'; name: string; id?: number };

export type ValueSpec =
  /** Текст; для статусу/пріоритету/версії/виконавця — назва, яку знайду за списком. Може містити {input…} */
  | { kind: 'value'; value: string }
  /** Користувач (для кастомних полів типу «користувач»): id з Redmine, ім'я — запасний пошук */
  | { kind: 'user'; name: string; id?: number }
  | { kind: 'me' }
  /** Виконавець — людина з кастомного поля самої задачі (напр. тестувальник) */
  | { kind: 'field'; name: string; id?: number }
  /** Посилання на відкриті MR у GitLab, з нового рядка до наявних */
  | { kind: 'mrLinks' }
  | { kind: 'clear' };

export interface FieldChange {
  field: FieldRef;
  value: ValueSpec;
}

export const ACTION_ICONS = ['play', 'review', 'test', 'log', 'check', 'pause', 'send', 'flag', 'undo'] as const;
export type ActionIcon = (typeof ACTION_ICONS)[number];

export interface TaskAction {
  id: string;
  name: string;
  icon: ActionIcon;
  /** update — змінює поля задачі; log — відкриває форму логування часу на задачу */
  type: 'update' | 'log';
  /** Назви статусів, з яких доступний екшен; порожньо — з будь-якого */
  fromStatuses: string[];
  changes: FieldChange[];
  /** Проміжний статус, коли воркфлоу не пускає в цільовий напряму (Backlog → Todo → In Progress) */
  via?: string;
  /** Перед запуском показати, що зміниться */
  confirm: boolean;
  enabled: boolean;
}

export const STD_FIELD_LABELS: Record<StdField, string> = {
  status: 'Статус',
  assignee: 'Призначено',
  doneRatio: '% виконання',
  fixedVersion: 'Версія',
  priority: 'Пріоритет',
  notes: 'Коментар',
};

const std = (field: StdField): FieldRef => ({ kind: 'std', field });

/**
 * Стандартні екшени — лише переходи статусів і виконавець: кастомні поля в кожному Redmine свої,
 * тож їх користувач додає сам, вибираючи зі списку полів свого Redmine.
 */
export const DEFAULT_ACTIONS: TaskAction[] = [
  {
    id: 'start', name: 'Взяти в роботу', icon: 'play', type: 'update', fromStatuses: ['New', 'To Do'], confirm: false, enabled: true,
    changes: [
      { field: std('assignee'), value: { kind: 'me' } },
      { field: std('status'), value: { kind: 'value', value: 'In Progress' } },
    ],
  },
  {
    id: 'review', name: 'На код-рев’ю', icon: 'review', type: 'update', fromStatuses: ['In Progress'], confirm: false, enabled: true,
    changes: [{ field: std('status'), value: { kind: 'value', value: 'Code Review' } }],
  },
  {
    id: 'testing', name: 'Ready for testing', icon: 'test', type: 'update', fromStatuses: ['Code Review', 'Code Review Approved'], confirm: false, enabled: true,
    changes: [{ field: std('status'), value: { kind: 'value', value: 'Ready for testing' } }],
  },
  { id: 'log', name: 'Залогувати час', icon: 'log', type: 'log', fromStatuses: [], changes: [], confirm: false, enabled: true },
];

const status = (value: string): FieldChange => ({ field: std('status'), value: { kind: 'value', value } });
const custom = (name: string, value: ValueSpec): FieldChange => ({ field: { kind: 'custom', name }, value });
const ask = (type: InputType, def?: string): ValueSpec => ({ kind: 'value', value: def ? `{input;type:${type};default:${def}}` : `{input;type:${type}}` });
const fromField = (name: string): FieldChange => ({ field: std('assignee'), value: { kind: 'field', name } });

const teamAction = (id: string, name: string, icon: ActionIcon, fromStatuses: string[], changes: FieldChange[]): TaskAction =>
  ({ id, name, icon, type: 'update', fromStatuses, changes, confirm: false, enabled: true });

/** Набір під воркфлоу команди (кнопка «Команда»): поля шукаються за назвою в задачі. */
export const TEAM_PRESET: TaskAction[] = [
  { ...teamAction('team-start', 'Взяти в роботу', 'play', ['Todo', 'To Do', 'Backlog', 'Reopened', 'Code Review Feedback', 'On hold', 'QA Blocked'], [
    { field: std('assignee'), value: { kind: 'me' } },
    custom('Developer', { kind: 'me' }),
    custom('Dev Estimate', ask('text')),
    { field: std('fixedVersion'), value: ask('version', '{version}') },
    status('In Progress'),
  ]), via: 'Todo' },
  teamAction('team-review', 'На код-рев’ю', 'review', ['In Progress'], [status('Code Review'), custom('PRs || MRs', { kind: 'mrLinks' })]),
  teamAction('team-approve', 'Рев’ю пройдено', 'check', ['Code Review'], [status('Code Review Approved')]),
  teamAction('team-feedback', 'Є зауваження', 'undo', ['Code Review'], [
    status('Code Review Feedback'), fromField('Developer'), { field: std('notes'), value: ask('text') },
  ]),
  teamAction('team-testing', 'Ready for testing', 'test', ['Code Review Approved'], [
    status('Ready for testing'), fromField('QA'), custom('Deployed Version', ask('version')),
  ]),
  teamAction('team-hold', 'На паузу', 'pause', ['In Progress', 'Code Review'], [status('On hold'), { field: std('notes'), value: ask('text') }]),
  DEFAULT_ACTIONS[3] as TaskAction,
];

/** Швидка дія на задачах не на мені: виконавець — я, статус — To Do. Вбудована, у налаштуваннях її немає. */
export const takeAction = (): TaskAction => ({
  id: 'take-self', name: tr('Взяти на себе'), icon: 'flag', type: 'update', fromStatuses: [], confirm: false, enabled: true,
  changes: [
    { field: std('assignee'), value: { kind: 'me' } },
    { field: std('status'), value: { kind: 'value', value: 'To Do' } },
  ],
});

/** Текст тосту після екшену: що змінилось і попередження. */
export function planSummary(issueId: number, name: string, plan: UpdatePlan): string {
  const links = (to: string): string => {
    const n = to.split('\n').length;
    return n > 1 ? tr('{0} посилання', n) : to;
  };
  const done = plan.changes.length
    ? `#${issueId} · ${name}: ${plan.changes.map((c) => `${c.label} → ${links(c.to)}`).join(', ')}`
    : tr('#{0} · {1}: змінювати нічого', issueId, name);
  return [done, ...plan.warnings].join(' · ');
}

/** «In Progress» = «InProgress» = «in-progress». */
export function normName(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

const sameName = (a: string, b: string): boolean => normName(a) === normName(b);

/** Ім'я користувача без урахування порядку слів: «Vlad Gorshkov» = «Gorshkov Vlad». */
export function sameUser(a: string, b: string): boolean {
  const words = (s: string): string => s.split(/\s+/).map(normName).filter(Boolean).sort().join(' ');
  return words(a) === words(b);
}

export function fieldLabel(f: FieldRef): string {
  return f.kind === 'std' ? tr(STD_FIELD_LABELS[f.field]) : f.name;
}

export function isActionAvailable(a: TaskAction, statusName: string): boolean {
  return a.enabled && (a.fromStatuses.length === 0 || a.fromStatuses.some((s) => sameName(s, statusName)));
}

// ── Плейсхолдери {input…} ───────────────────────────────────

export const INPUT_TYPES = ['version', 'sprint', 'text', 'mr'] as const;
export type InputType = (typeof INPUT_TYPES)[number];

export const INPUT_LABELS: Record<InputType, string> = { version: 'версія', sprint: 'спринт', text: 'текст', mr: 'MR' };

export interface InputToken {
  type: InputType;
  /** null — значення за типом */
  default: string | null;
  start: number;
  end: number;
}

/** Плейсхолдер для вставки в значення. */
export const inputToken = (type: InputType): string => `{input;type:${type}}`;

/** Знаходить `{input;…}` у тексті; дужки всередині default (напр. `{version}`) враховуються. */
export function parseInputs(text: string): InputToken[] {
  const out: InputToken[] = [];
  let from = 0;
  for (;;) {
    const start = text.indexOf('{input', from);
    if (start < 0) return out;
    let depth = 0;
    let end = -1;
    for (let j = start; j < text.length; j++) {
      if (text[j] === '{') depth++;
      else if (text[j] === '}' && --depth === 0) { end = j + 1; break; }
    }
    if (end < 0) return out;
    const [head, ...params] = text.slice(start + 1, end - 1).split(';');
    from = end;
    if ((head as string /* split дає хоча б один елемент */).trim() !== 'input') continue;
    let type: InputType = 'text';
    let def: string | null = null;
    for (const p of params) {
      const k = p.indexOf(':');
      const key = p.slice(0, k).trim();
      const val = p.slice(k + 1);
      if (key === 'type' && INPUT_TYPES.includes(val.trim() as InputType)) type = val.trim() as InputType;
      if (key === 'default') def = val;
    }
    out.push({ type, default: def, start, end });
  }
}

export interface InputContext {
  tpl: SubjectContext | null;
  mrLinks: string[];
}

const fillTpl = (s: string, tpl: SubjectContext | null): string => (tpl ? renderSubject(s, tpl) : s);

/** Що стоїть у полі вводу спочатку: default, інакше поточна версія з крапкою (дописати збірку) / спринт / MR. */
export function inputDefault(t: InputToken, ctx: InputContext): string {
  if (t.default !== null) return fillTpl(t.default, ctx.tpl);
  switch (t.type) {
    case 'version': return ctx.tpl?.version ? `${ctx.tpl.version}.` : '';
    case 'sprint': return ctx.tpl ? String(ctx.tpl.sprint) : '';
    case 'mr': return ctx.mrLinks.join('\n');
    case 'text': return '';
  }
}

/** Текст значення з підставленими відповідями (ключ `${зміна}:${номер}`) і {version}/{sprint}. */
export function renderValue(text: string, change: number, answers: Record<string, string>, ctx: InputContext): string {
  let out = '';
  let pos = 0;
  parseInputs(text).forEach((t, ti) => {
    out += fillTpl(text.slice(pos, t.start), ctx.tpl) + (answers[`${change}:${ti}`] ?? inputDefault(t, ctx)).trim();
    pos = t.end;
  });
  return out + fillTpl(text.slice(pos), ctx.tpl);
}

export interface ActionInput {
  /** `${зміна}:${номер}` */
  key: string;
  change: number;
  label: string;
  token: InputToken;
}

/** Усі поля вводу екшену в порядку змін. */
export function actionInputs(a: TaskAction): ActionInput[] {
  return a.changes.flatMap((c, ci) => {
    if (c.value.kind !== 'value') return [];
    const toks = parseInputs(c.value.value);
    return toks.map((token, ti) => ({
      key: `${ci}:${ti}`, change: ci, token,
      label: toks.length > 1 ? `${fieldLabel(c.field)} (${ti + 1})` : fieldLabel(c.field),
    }));
  });
}

/** Значення питається у формі, а поле вже заповнене — не питаємо й не чіпаємо. */
export function keepsValue(c: FieldChange, issue: Issue): boolean {
  if (c.value.kind !== 'value' || parseInputs(c.value.value).length === 0) return false;
  if (c.field.kind === 'std') return c.field.field === 'fixedVersion' && issue.fixed_version !== undefined;
  const field = findCustomField(issue.custom_fields ?? [], c.field);
  return field !== undefined && customValue(field).trim() !== '';
}

/** Поля вводу, які справді треба заповнити для цієї задачі. */
export function pendingInputs(a: TaskAction, issue: Issue): ActionInput[] {
  // change — індекс у a.changes, звідки поле вводу й узяте
  return actionInputs(a).filter((i) => !keepsValue(a.changes[i.change] as FieldChange, issue));
}

export function needsForm(a: TaskAction, issue: Issue): boolean {
  if (a.type === 'log') return false;
  return a.confirm || pendingInputs(a, issue).length > 0;
}

/** Чи треба шукати MR перед запуском (режим «посилання на MR»). */
export function needsMr(a: TaskAction): boolean {
  return a.changes.some((c) => c.value.kind === 'mrLinks');
}

/** Значення для показу: плейсхолдери → ‹версія›. */
export function describeText(text: string): string {
  let out = '';
  let pos = 0;
  for (const t of parseInputs(text)) {
    out += `${text.slice(pos, t.start)}‹${tr(INPUT_LABELS[t.type])}›`;
    pos = t.end;
  }
  return out + text.slice(pos);
}

export function describeValue(v: ValueSpec): string {
  switch (v.kind) {
    case 'value': return v.value ? describeText(v.value) : tr('(порожньо)');
    case 'user': return v.name;
    case 'me': return tr('я');
    case 'field': return tr('з поля «{0}»', v.name);
    case 'mrLinks': return tr('посилання на MR');
    case 'clear': return tr('очистити');
  }
}

export function describeAction(a: TaskAction): string {
  if (a.type === 'log') return tr('відкриває форму логування часу');
  return a.changes.map((c) => `${fieldLabel(c.field)} → ${describeValue(c.value)}`).join(' · ');
}

// ── Список тасок ────────────────────────────────────────────

export interface ProjectGroup {
  project: IdName;
  issues: Issue[];
}

/** Фільтр списку: назви, бо в різних проєктах id версій різні; '' — будь-що. */
export interface TaskFilter {
  tracker: string;
  status: string;
  version: string;
}
export const NO_FILTER: TaskFilter = { tracker: '', status: '', version: '' };
/** Значення «без версії» (назвою версії бути не може — Redmine обрізає пробіли). */
export const NO_VERSION = ' ';

const filterValue = (i: Issue, key: keyof TaskFilter): string => (key === 'version' ? i.fixed_version?.name ?? NO_VERSION : i[key].name);

export const filterSize = (f: TaskFilter): number => Object.values(f).filter(Boolean).length;

export const matchesFilter = (i: Issue, f: TaskFilter): boolean =>
  (Object.keys(NO_FILTER) as (keyof TaskFilter)[]).every((k) => !f[k] || f[k] === filterValue(i, k));

/** Варіанти поля з наявних задач; вибране лишається у списку, навіть коли таких задач уже немає. */
export function filterOptions(issues: Issue[], key: keyof TaskFilter, selected: string): string[] {
  return [...new Set([...issues.map((i) => filterValue(i, key)), ...(selected ? [selected] : [])])]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** Скільки днів без жодної зміни в Redmine — уже «залежана». */
export const STALE_DAYS = 7;

/** Днів без руху; null — ще не залежана. */
export function staleDays(issue: Issue, today: ISODate): number | null {
  const days = diffDays(todayISO(new Date(issue.updated_on)), today);
  return days >= STALE_DAYS ? days : null;
}

/** Групи за проєктом (за назвою), усередині — за порядком статусів Redmine, потім новіші зверху. */
export function groupIssues(issues: Issue[], statuses: IssueStatus[]): ProjectGroup[] {
  const pos = new Map(statuses.map((s, i) => [s.id, i]));
  const rank = (i: Issue): number => pos.get(i.status.id) ?? statuses.length;
  const groups = new Map<number, ProjectGroup>();
  for (const i of issues) {
    const g = groups.get(i.project.id) ?? { project: i.project, issues: [] };
    g.issues.push(i);
    groups.set(i.project.id, g);
  }
  const out = [...groups.values()].sort((a, b) => a.project.name.localeCompare(b.project.name));
  for (const g of out) g.issues.sort((a, b) => rank(a) - rank(b) || b.updated_on.localeCompare(a.updated_on));
  return out;
}

/** На кому зараз м’яч: work — роблю я, wait — чекає на інших (рев’ю, тест, блокер), next — ще не почато. */
export type TaskStage = 'work' | 'wait' | 'next';

/** Етап за назвою статусу — статуси в кожному Redmine свої. */
export function taskStage(status: string): TaskStage {
  const n = normName(status);
  // «Reopened», «Rejected» і подібні знову на мені, тож до «Далі» — лише невідоме й нове
  if (/review|test|qa|feedback|block|hold|wait|verif|рев|тест|перевір|очіку|чека|заблок/.test(n)) return 'wait';
  if (/progress|doing|develop|working|reopen|reject|робот|викону|розроб|поверн/.test(n)) return 'work';
  return 'next';
}

/** Групи за етапом (порожні пропускаються); усередині — за порядком статусів Redmine, потім новіші зверху. */
export function groupByStage(issues: Issue[], statuses: IssueStatus[]): { stage: TaskStage; issues: Issue[] }[] {
  const pos = new Map(statuses.map((s, i) => [s.id, i]));
  const rank = (i: Issue): number => pos.get(i.status.id) ?? statuses.length;
  const sorted = [...issues].sort((a, b) => rank(a) - rank(b) || b.updated_on.localeCompare(a.updated_on));
  return (['work', 'wait', 'next'] as const)
    .map((stage) => ({ stage, issues: sorted.filter((i) => taskStage(i.status.name) === stage) }))
    .filter((g) => g.issues.length > 0);
}

/**
 * Redmine з assigned_to_id=me віддає і задачі на мої групи (команду).
 * mine — призначені саме на мене, team — решта.
 */
export function splitByAssignee(issues: Issue[], meId: number): { mine: Issue[]; team: Issue[] } {
  const mine = issues.filter((i) => i.assigned_to?.id === meId);
  return { mine, team: issues.filter((i) => i.assigned_to?.id !== meId) };
}

// ── Воркфлоу ────────────────────────────────────────────────

const transitionError = (issue: Issue, to: string): string => tr('Redmine не дозволяє перехід «{0}» → «{1}»', issue.status.name, to);

/** Статус екшену, в який воркфлоу не пускає напряму (null — пускає або невідомо). */
function forbiddenTarget(a: TaskAction, issue: Issue, statuses: IssueStatus[], allowed: IssueStatus[] | null | undefined): IssueStatus | null {
  if (!allowed) return null;
  const change = a.changes.find((c) => c.field.kind === 'std' && c.field.field === 'status');
  if (change?.value.kind !== 'value' || parseInputs(change.value.value).length > 0) return null;
  const target = change.value.value;
  const s = statuses.find((x) => sameName(x.name, target));
  return !s || s.id === issue.status.id || allowed.some((x) => x.id === s.id) ? null : s;
}

/** Проміжний статус, через який треба пройти (null — він не потрібен або теж заборонений). */
export function viaStatus(a: TaskAction, issue: Issue, statuses: IssueStatus[], allowed: IssueStatus[] | null | undefined): IssueStatus | null {
  const { via } = a;
  if (!via || !forbiddenTarget(a, issue, statuses, allowed)) return null;
  // Заборонена ціль буває лише коли allowed відомий
  return (allowed as IssueStatus[]).find((x) => sameName(x.name, via)) ?? null;
}

/**
 * Чому екшен зараз не спрацює через воркфлоу (null — можна).
 * allowed — `allowed_statuses` задачі; null/undefined — невідомо (старий Redmine), не блокуємо.
 */
export function blockedReason(a: TaskAction, issue: Issue, statuses: IssueStatus[], allowed: IssueStatus[] | null | undefined): string | null {
  const s = forbiddenTarget(a, issue, statuses, allowed);
  return s && !viaStatus(a, issue, statuses, allowed) ? transitionError(issue, s.name) : null;
}

// ── Побудова оновлення ──────────────────────────────────────

export interface ResolveContext extends InputContext {
  me: IdName;
  statuses: IssueStatus[];
  /** Дозволені воркфлоу статуси; null — невідомо */
  allowed: IssueStatus[] | null;
  /** Учасники проєкту задачі */
  members: IdName[];
  versions: IdName[];
  priorities: IdName[];
  /** Відповіді з форми за ключем `${зміна}:${номер}`; посилання на MR, введені вручну, — `${зміна}:mr` */
  answers: Record<string, string>;
}

/** Ключ відповіді з посиланнями на MR, введеними вручну. */
export const mrAnswerKey = (change: number): string => `${change}:mr`;

/** Чи є у відповідях ручні посилання на MR (тоді GitLab не питаємо). */
export const hasManualMr = (answers: Record<string, string>): boolean => Object.keys(answers).some((k) => k.endsWith(':mr'));

/** Що змінюється: стандартне поле або id кастомного — для перевірки після запису. */
export type ChangeKey = StdField | number;

export interface PlannedChange {
  key: ChangeKey;
  label: string;
  to: string;
}

export interface UpdatePlan {
  update: IssueUpdate;
  changes: PlannedChange[];
  /** Попередження, які не зупиняють екшен (напр. MR не знайдено, поля немає в задачі) */
  warnings: string[];
}

export class ActionError extends Error {}

/** MR не знайдено і вручну не введено — popup відкриває форму для посилань; нічого не записано. */
export class MrNotFoundError extends ActionError {}

/** Проміжний перехід записано, а решту — ні: задача вже змінена. */
export class PartialError extends ActionError {}

/** У полі задачі кілька людей — popup питає, кого призначити; нічого не записано. */
export class ChooseUserError extends ActionError {
  constructor(message: string, readonly change: number, readonly users: IdName[]) {
    super(message);
  }
}

/** Ключ відповіді з вибраною людиною. */
export const whoAnswerKey = (change: number): string => `${change}:who`;

function findByName(list: IdName[], name: string, what: string): IdName {
  const hit = list.find((x) => sameName(x.name, name) || String(x.id) === name.trim());
  if (!hit) throw new ActionError(tr('{0} «{1}» не знайдено', what, name));
  return hit;
}

/** Версія за назвою; інакше єдина, що нею закінчується («3.9.94» → «Проєкт - 3.9.94»). */
function findVersion(list: IdName[], name: string): IdName {
  const n = normName(name);
  const tail = n ? list.filter((x) => normName(x.name).endsWith(n)) : [];
  const exact = list.find((x) => sameName(x.name, name));
  return exact ?? (tail.length === 1 ? (tail[0] as IdName /* length === 1 */) : findByName(list, name, tr('Версію')));
}

function findUser(list: IdName[], name: string, id?: number): IdName {
  const hit = list.find((u) => u.id === id) ?? list.find((u) => sameUser(u.name, name) || String(u.id) === name.trim());
  if (!hit) throw new ActionError(tr('Користувача «{0}» немає серед учасників проєкту', name));
  return hit;
}

/** Текстове значення зміни (для кастомних полів і коментаря). */
function textValue(v: Exclude<ValueSpec, { kind: 'mrLinks' | 'field' }>, i: number, ctx: ResolveContext): { value: string; shown: string } {
  switch (v.kind) {
    case 'value': {
      const t = renderValue(v.value, i, ctx.answers, ctx);
      return { value: t, shown: t || tr('(порожньо)') };
    }
    case 'user': {
      const u = findUser(ctx.members, v.name, v.id);
      return { value: String(u.id), shown: u.name };
    }
    case 'me': return { value: String(ctx.me.id), shown: ctx.me.name };
    case 'clear': return { value: '', shown: tr('(очищено)') };
  }
}

/**
 * Кастомне поле: за id, інакше за назвою — точний збіг, інакше єдине поле, що містить назву
 * («Reviewer» → «Code Reviewer»). Кілька кандидатів — не вгадуємо.
 */
export function findCustomField(fields: readonly CustomFieldValue[], ref: { name: string; id?: number }): CustomFieldValue | undefined {
  const byId = fields.find((f) => f.id === ref.id);
  if (byId) return byId;
  const exact = fields.find((f) => sameName(f.name, ref.name));
  if (exact) return exact;
  const n = normName(ref.name);
  const partial = n ? fields.filter((f) => normName(f.name).includes(n)) : [];
  return partial.length === 1 ? partial[0] : undefined;
}

function customValue(field: CustomFieldValue): string {
  const v = field.value;
  return Array.isArray(v) ? v.join('\n') : (v ?? '');
}

export function buildUpdate(issue: Issue, action: TaskAction, ctx: ResolveContext): UpdatePlan {
  const update: IssueUpdate = {};
  const changes: PlannedChange[] = [];
  const warnings: string[] = [];
  const customs: { id: number; value: string | string[] }[] = [];

  action.changes.forEach((c, i) => {
    const label = fieldLabel(c.field);
    if (keepsValue(c, issue)) return;
    if (c.value.kind === 'field' && !(c.field.kind === 'std' && c.field.field === 'assignee')) {
      throw new ActionError(tr('«З поля задачі» працює лише для виконавця, а не для «{0}»', label));
    }
    if (c.field.kind === 'custom') {
      const name = c.field.name;
      const field = findCustomField(issue.custom_fields ?? [], c.field);
      // Поле не ввімкнене для трекера/проєкту цієї задачі — решту екшену все одно робимо
      if (!field) {
        warnings.push(tr('Поле «{0}» пропущено — його немає в задачі #{1}', name, issue.id));
        return;
      }
      const cv = c.value;
      if (cv.kind === 'mrLinks') {
        const manual = ctx.answers[mrAnswerKey(i)];
        const links = ctx.mrLinks.length > 0 ? ctx.mrLinks : manual?.split(/\s+/).filter(Boolean);
        // Поле вже заповнене — вручну не питаємо
        if (!links && customValue(field).trim()) return;
        if (!links) throw new MrNotFoundError(tr('MR для #{0} не знайдено — встав посилання вручну', issue.id));
        // Ввели порожньо — свідомо без MR: решту застосовуємо
        if (links.length === 0) {
          warnings.push(tr('MR не знайдено'));
          return;
        }
        const next = appendLines(customValue(field), links);
        if (next === null) {
          warnings.push(tr('MR уже є в полі «{0}»', name));
          return;
        }
        customs.push({ id: field.id, value: next });
        changes.push({ key: field.id, label, to: links.join('\n') });
        return;
      }
      const { value, shown } = textValue(cv as Exclude<typeof cv, { kind: 'field' }> /* перевірено вище */, i, ctx);
      customs.push({ id: field.id, value: field.multiple ? (value ? [value] : []) : value });
      changes.push({ key: field.id, label, to: shown });
      return;
    }
    const v = c.value;
    if (v.kind === 'mrLinks') throw new ActionError(tr('«Посилання на MR» можна писати лише в кастомне поле, а не в «{0}»', label));
    const key = c.field.field;
    if (v.kind === 'field') {
      const u = userFromField(issue, v, i, ctx, warnings);
      if (u) {
        update.assigned_to_id = u.id;
        changes.push({ key: 'assignee', label, to: u.name });
      }
      return;
    }
    switch (key) {
      case 'status': {
        const { value } = textValue(v, i, ctx);
        const s = findByName(ctx.statuses, value, tr('Статус'));
        if (ctx.allowed && s.id !== issue.status.id && !ctx.allowed.some((x) => x.id === s.id)) throw new ActionError(transitionError(issue, s.name));
        update.status_id = s.id;
        changes.push({ key, label, to: s.name });
        break;
      }
      case 'assignee': {
        if (v.kind === 'clear') {
          update.assigned_to_id = '';
          changes.push({ key, label, to: tr('(нікого)') });
          break;
        }
        const u = v.kind === 'me' ? ctx.me : v.kind === 'user' ? findUser(ctx.members, v.name, v.id) : findUser(ctx.members, textValue(v, i, ctx).value);
        update.assigned_to_id = u.id;
        changes.push({ key, label, to: u.name });
        break;
      }
      case 'doneRatio': {
        const n = Number(textValue(v, i, ctx).value || 0);
        if (!Number.isFinite(n) || n < 0 || n > 100) throw new ActionError(tr('% виконання — число від 0 до 100'));
        update.done_ratio = Math.round(n / 10) * 10;
        changes.push({ key, label, to: `${update.done_ratio}%` });
        break;
      }
      case 'fixedVersion': {
        if (v.kind === 'clear') {
          update.fixed_version_id = '';
          changes.push({ key, label, to: tr('(без версії)') });
          break;
        }
        const wanted = textValue(v, i, ctx).value;
        // Поле вводу лишили порожнім — версію не чіпаємо
        if (!wanted && v.kind === 'value' && parseInputs(v.value).length > 0) break;
        const ver = findVersion(ctx.versions, wanted);
        update.fixed_version_id = ver.id;
        changes.push({ key, label, to: ver.name });
        break;
      }
      case 'priority': {
        const p = findByName(ctx.priorities, textValue(v, i, ctx).value, tr('Пріоритет'));
        update.priority_id = p.id;
        changes.push({ key, label, to: p.name });
        break;
      }
      case 'notes': {
        const { value } = textValue(v, i, ctx);
        if (value) {
          update.notes = value;
          changes.push({ key, label, to: value });
        }
        break;
      }
    }
  });

  if (customs.length) update.custom_fields = customs;
  return { update, changes, warnings };
}

/** Людина з поля задачі; кілька — питаємо; поля немає чи порожнє — попередження, виконавця не чіпаємо. */
function userFromField(issue: Issue, ref: { name: string; id?: number }, i: number, ctx: ResolveContext, warnings: string[]): IdName | null {
  const field = findCustomField(issue.custom_fields ?? [], ref);
  if (!field) {
    warnings.push(tr('Поле «{0}» пропущено — його немає в задачі #{1}', ref.name, issue.id));
    return null;
  }
  const values = customValue(field).split('\n').map((x) => x.trim()).filter(Boolean);
  if (values.length === 0) {
    warnings.push(tr('Поле «{0}» порожнє — виконавця не змінено', field.name));
    return null;
  }
  const users = values.map((x) => findUser(ctx.members, x));
  const picked = users.length === 1 ? users[0] : users.find((u) => String(u.id) === ctx.answers[whoAnswerKey(i)]);
  if (!picked) throw new ChooseUserError(tr('У полі «{0}» кілька людей — вибери, кого призначити', field.name), i, users);
  return picked;
}

/** Дописує рядки з нового рядка, пропускаючи наявні. null — нічого нового. */
export function appendLines(current: string, lines: string[]): string | null {
  const have = current.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const fresh = [...new Set(lines)].filter((l) => !have.includes(l));
  if (fresh.length === 0) return null;
  return [...have, ...fresh].join('\n');
}

// ── Перевірка після запису ──────────────────────────────────

const normCustom = (v: string | string[] | null | undefined): string =>
  (Array.isArray(v) ? [...v].sort().join('\n') : (v ?? '')).replace(/\r\n/g, '\n').trim();

function applied(key: ChangeKey, u: IssueUpdate, after: Issue): boolean {
  switch (key) {
    case 'status': return after.status.id === u.status_id;
    case 'assignee': return (after.assigned_to?.id ?? '') === u.assigned_to_id;
    case 'doneRatio': return after.done_ratio === u.done_ratio;
    case 'fixedVersion': return (after.fixed_version?.id ?? '') === u.fixed_version_id;
    case 'priority': return after.priority?.id === u.priority_id;
    case 'notes': return true;
    default: {
      // key — id кастомного поля, яке є в update (так його й запланували)
      const want = (u.custom_fields as { id: number; value: string | string[] }[]).find((f) => f.id === key)?.value;
      return normCustom(want) === normCustom(after.custom_fields?.find((f) => f.id === key)?.value);
    }
  }
}

/**
 * Назви полів, які Redmine мовчки не змінив (немає прав на поле, воркфлоу тощо):
 * PUT повертає 204, а задача та сама.
 */
export function unappliedChanges(plan: UpdatePlan, after: Issue): string[] {
  return plan.changes.filter((c) => !applied(c.key, plan.update, after)).map((c) => c.label);
}

// ── Нормалізація збережених екшенів ─────────────────────────

const STD_FIELDS = Object.keys(STD_FIELD_LABELS) as StdField[];
/** ask — старий режим «спитати», мігрує в {input…} */
const VALUE_KINDS = ['value', 'user', 'me', 'field', 'ask', 'mrLinks', 'clear'] as const;

type Plain = Record<string, unknown>;
const isObj = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const optId = (v: unknown): { id?: number } => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? { id: v } : {});

/** Старий «спитати» з default → плейсхолдер. `{version}.` (як було в пресеті) → версія. */
export function askToInput(def: string): string {
  if (/^\{\s*version\s*\}\.$/.test(def)) return inputToken('version');
  return def ? `{input;type:text;default:${def}}` : inputToken('text');
}

function normField(raw: unknown): FieldRef | null {
  if (!isObj(raw)) return null;
  if (raw.kind === 'std' && STD_FIELDS.includes(raw.field as StdField)) return { kind: 'std', field: raw.field as StdField };
  if (raw.kind === 'custom' && str(raw.name).trim()) return { kind: 'custom', name: str(raw.name), ...optId(raw.id) };
  return null;
}

function normValue(raw: unknown): ValueSpec | null {
  if (!isObj(raw) || !VALUE_KINDS.includes(raw.kind as (typeof VALUE_KINDS)[number])) return null;
  switch (raw.kind as (typeof VALUE_KINDS)[number]) {
    case 'value': return { kind: 'value', value: str(raw.value) };
    case 'user': return { kind: 'user', name: str(raw.name), ...optId(raw.id) };
    case 'ask': return { kind: 'value', value: askToInput(str(raw.default)) };
    case 'me': return { kind: 'me' };
    case 'field': return { kind: 'field', name: str(raw.name), ...optId(raw.id) };
    case 'mrLinks': return { kind: 'mrLinks' };
    case 'clear': return { kind: 'clear' };
  }
}

/** Будь-яке збережене значення → валідний список екшенів (биті записи відкидаються). */
export function normalizeActions(raw: unknown): TaskAction[] {
  if (!Array.isArray(raw)) return DEFAULT_ACTIONS;
  return raw.flatMap((a): TaskAction[] => {
    if (!isObj(a) || !str(a.id)) return [];
    const changes = (Array.isArray(a.changes) ? a.changes : []).flatMap((c): FieldChange[] => {
      if (!isObj(c)) return [];
      const field = normField(c.field);
      const value = normValue(c.value);
      return field && value ? [{ field, value }] : [];
    });
    return [{
      id: str(a.id),
      name: str(a.name),
      icon: ACTION_ICONS.includes(a.icon as ActionIcon) ? (a.icon as ActionIcon) : 'play',
      type: a.type === 'log' ? 'log' : 'update',
      fromStatuses: Array.isArray(a.fromStatuses) ? a.fromStatuses.filter((s): s is string => typeof s === 'string') : [],
      changes,
      ...(str(a.via) ? { via: str(a.via) } : {}),
      confirm: a.confirm === true,
      enabled: a.enabled !== false,
    }];
  });
}

export function newActionId(): string {
  return `act-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
