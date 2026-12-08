/**
 * Таски на мені й екшени над ними (чисті функції, без I/O).
 *
 * Екшен = іконка + «з яких статусів» + список змін «поле → значення».
 * Значення зберігаються назвами (статус «In Progress», користувач «Vlad Gorshkov», поле «Reviewer»)
 * і перетворюються на id під час запуску — так стандартні пресети працюють без знання id конкретного Redmine.
 */
import type { CustomFieldValue, IdName, Issue, IssueStatus, IssueUpdate } from '../types/redmine';
import { renderSubject, type SubjectContext } from './quickTasks';
import { tr } from './i18n';

export type StdField = 'status' | 'assignee' | 'doneRatio' | 'fixedVersion' | 'priority' | 'notes';

export type FieldRef = { kind: 'std'; field: StdField } | { kind: 'custom'; name: string };

export type ValueSpec =
  /** Значення як є; для статусу/пріоритету/версії/виконавця — назва, яку знайду за списком */
  | { kind: 'value'; value: string }
  /** Користувач за іменем (для кастомних полів типу «користувач») */
  | { kind: 'user'; name: string }
  | { kind: 'me' }
  /** Спитати при запуску; default підтримує {version}, {sprint}… */
  | { kind: 'ask'; default: string }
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
const cf = (name: string): FieldRef => ({ kind: 'custom', name });

export const DEFAULT_ACTIONS: TaskAction[] = [
  {
    id: 'start', name: 'Взяти в роботу', icon: 'play', type: 'update', fromStatuses: ['New', 'To Do'], confirm: false, enabled: true,
    changes: [
      { field: std('assignee'), value: { kind: 'me' } },
      { field: cf('Reviewer'), value: { kind: 'user', name: 'Vlad Gorshkov' } },
      { field: cf('Developer'), value: { kind: 'me' } },
      { field: std('status'), value: { kind: 'value', value: 'In Progress' } },
    ],
  },
  {
    id: 'review', name: 'На код-рев’ю', icon: 'review', type: 'update', fromStatuses: ['In Progress'], confirm: false, enabled: true,
    changes: [
      { field: std('status'), value: { kind: 'value', value: 'Code Review' } },
      { field: cf('PR||MR'), value: { kind: 'mrLinks' } },
    ],
  },
  {
    id: 'testing', name: 'Ready for testing', icon: 'test', type: 'update', fromStatuses: ['Code Review'], confirm: true, enabled: true,
    changes: [
      { field: std('status'), value: { kind: 'value', value: 'Ready for testing' } },
      { field: cf('Server version'), value: { kind: 'ask', default: '{version}.' } },
      { field: cf('Parcel locker version'), value: { kind: 'ask', default: '{version}.' } },
    ],
  },
  { id: 'log', name: 'Залогувати час', icon: 'log', type: 'log', fromStatuses: [], changes: [], confirm: false, enabled: true },
];

/** «In Progress» = «InProgress» = «in-progress». */
export function normName(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

const sameName = (a: string, b: string): boolean => normName(a) === normName(b);

/** Ім'я користувача без урахування порядку слів: «Vlad Gorshkov» = «Gorshkov Vlad». */
function sameUser(a: string, b: string): boolean {
  const words = (s: string): string => s.split(/\s+/).map(normName).filter(Boolean).sort().join(' ');
  return words(a) === words(b);
}

export function fieldLabel(f: FieldRef): string {
  return f.kind === 'std' ? tr(STD_FIELD_LABELS[f.field]) : f.name;
}

export function isActionAvailable(a: TaskAction, statusName: string): boolean {
  return a.enabled && (a.fromStatuses.length === 0 || a.fromStatuses.some((s) => sameName(s, statusName)));
}

/** Індекси змін, які треба спитати при запуску. */
export function askedChanges(a: TaskAction): number[] {
  return a.changes.flatMap((c, i) => (c.value.kind === 'ask' ? [i] : []));
}

export function needsForm(a: TaskAction): boolean {
  if (a.type === 'log') return false;
  return a.confirm || askedChanges(a).length > 0;
}

export function needsMr(a: TaskAction): boolean {
  return a.changes.some((c) => c.value.kind === 'mrLinks');
}

export function describeValue(v: ValueSpec): string {
  switch (v.kind) {
    case 'value': return v.value || tr('(порожньо)');
    case 'user': return v.name;
    case 'me': return tr('я');
    case 'ask': return tr('спитати{0}', v.default ? ` (${v.default})` : '');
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

/**
 * Redmine з assigned_to_id=me віддає і задачі на мої групи (команду).
 * mine — призначені саме на мене, team — решта.
 */
export function splitByAssignee(issues: Issue[], meId: number): { mine: Issue[]; team: Issue[] } {
  const mine = issues.filter((i) => i.assigned_to?.id === meId);
  return { mine, team: issues.filter((i) => i.assigned_to?.id !== meId) };
}

// ── Побудова оновлення ──────────────────────────────────────

export interface ResolveContext {
  me: IdName;
  statuses: IssueStatus[];
  /** Учасники проєкту задачі */
  members: IdName[];
  versions: IdName[];
  priorities: IdName[];
  /** Відповіді на «спитати» за індексом зміни */
  asked: Record<number, string>;
  /** Знайдені MR */
  mrLinks: string[];
  tpl: SubjectContext | null;
}

export interface PlannedChange {
  label: string;
  to: string;
}

export interface UpdatePlan {
  update: IssueUpdate;
  changes: PlannedChange[];
  /** Попередження, які не зупиняють екшен (напр. MR не знайдено) */
  warnings: string[];
}

export class ActionError extends Error {}

const fillTpl = (s: string, tpl: SubjectContext | null): string => (tpl ? renderSubject(s, tpl) : s);

/** Значення «спитати» за замовчуванням із підставленими змінними. */
export function askDefault(v: Extract<ValueSpec, { kind: 'ask' }>, tpl: SubjectContext | null): string {
  return fillTpl(v.default, tpl);
}

function findByName(list: IdName[], name: string, what: string): IdName {
  const hit = list.find((x) => sameName(x.name, name) || String(x.id) === name.trim());
  if (!hit) throw new ActionError(tr('{0} «{1}» не знайдено', what, name));
  return hit;
}

function findUser(list: IdName[], name: string): IdName {
  const hit = list.find((u) => sameUser(u.name, name) || String(u.id) === name.trim());
  if (!hit) throw new ActionError(tr('Користувача «{0}» немає серед учасників проєкту', name));
  return hit;
}

/** Текстове значення зміни (для кастомних полів і коментаря). */
function textValue(v: Exclude<ValueSpec, { kind: 'mrLinks' }>, i: number, ctx: ResolveContext): { value: string; shown: string } {
  switch (v.kind) {
    case 'value': {
      const t = fillTpl(v.value, ctx.tpl);
      return { value: t, shown: t };
    }
    case 'user': {
      const u = findUser(ctx.members, v.name);
      return { value: String(u.id), shown: u.name };
    }
    case 'me': return { value: String(ctx.me.id), shown: ctx.me.name };
    case 'ask': {
      const t = (ctx.asked[i] ?? askDefault(v, ctx.tpl)).trim();
      return { value: t, shown: t || tr('(порожньо)') };
    }
    case 'clear': return { value: '', shown: tr('(очищено)') };
  }
}

/**
 * Кастомне поле за назвою: точний збіг, інакше єдине поле, що містить назву
 * («Reviewer» → «Code Reviewer»). Кілька кандидатів — не вгадуємо.
 */
export function findCustomField(fields: readonly CustomFieldValue[], name: string): CustomFieldValue | undefined {
  const exact = fields.find((f) => sameName(f.name, name));
  if (exact) return exact;
  const n = normName(name);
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
    if (c.field.kind === 'custom') {
      const name = c.field.name;
      const all = issue.custom_fields ?? [];
      const field = findCustomField(all, name);
      if (!field) {
        throw new ActionError(
          tr('У задачі #{0} немає поля «{1}» — перевір екшен «{2}» у налаштуваннях', issue.id, name, action.name)
          + (all.length ? tr('. Поля задачі: {0}', all.map((f) => f.name).join(', ')) : ''),
        );
      }
      const cv = c.value;
      if (cv.kind === 'mrLinks') {
        if (ctx.mrLinks.length === 0) {
          warnings.push(tr('Відкритих MR не знайдено'));
          return;
        }
        const next = appendLines(customValue(field), ctx.mrLinks);
        if (next === null) {
          warnings.push(tr('MR уже є в полі «{0}»', name));
          return;
        }
        customs.push({ id: field.id, value: next });
        changes.push({ label, to: ctx.mrLinks.join('\n') });
        return;
      }
      const { value, shown } = textValue(cv, i, ctx);
      customs.push({ id: field.id, value: field.multiple ? (value ? [value] : []) : value });
      changes.push({ label, to: shown });
      return;
    }
    const v = c.value;
    if (v.kind === 'mrLinks') throw new ActionError(tr('«Посилання на MR» можна писати лише в кастомне поле, а не в «{0}»', label));
    switch (c.field.field) {
      case 'status': {
        const { value } = textValue(v, i, ctx);
        const s = findByName(ctx.statuses, value, tr('Статус'));
        update.status_id = s.id;
        changes.push({ label, to: s.name });
        break;
      }
      case 'assignee': {
        if (v.kind === 'clear') {
          update.assigned_to_id = '';
          changes.push({ label, to: tr('(нікого)') });
          break;
        }
        const u = v.kind === 'me' ? ctx.me : findUser(ctx.members, v.kind === 'user' ? v.name : textValue(v, i, ctx).value);
        update.assigned_to_id = u.id;
        changes.push({ label, to: u.name });
        break;
      }
      case 'doneRatio': {
        const n = Number(textValue(v, i, ctx).value || 0);
        if (!Number.isFinite(n) || n < 0 || n > 100) throw new ActionError(tr('% виконання — число від 0 до 100'));
        update.done_ratio = Math.round(n / 10) * 10;
        changes.push({ label, to: `${update.done_ratio}%` });
        break;
      }
      case 'fixedVersion': {
        if (v.kind === 'clear') {
          update.fixed_version_id = '';
          changes.push({ label, to: tr('(без версії)') });
          break;
        }
        const ver = findByName(ctx.versions, textValue(v, i, ctx).value, tr('Версію'));
        update.fixed_version_id = ver.id;
        changes.push({ label, to: ver.name });
        break;
      }
      case 'priority': {
        const p = findByName(ctx.priorities, textValue(v, i, ctx).value, tr('Пріоритет'));
        update.priority_id = p.id;
        changes.push({ label, to: p.name });
        break;
      }
      case 'notes': {
        const { value } = textValue(v, i, ctx);
        if (value) {
          update.notes = value;
          changes.push({ label, to: value });
        }
        break;
      }
    }
  });

  if (customs.length) update.custom_fields = customs;
  return { update, changes, warnings };
}

/** Дописує рядки з нового рядка, пропускаючи наявні. null — нічого нового. */
export function appendLines(current: string, lines: string[]): string | null {
  const have = current.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const fresh = [...new Set(lines)].filter((l) => !have.includes(l));
  if (fresh.length === 0) return null;
  return [...have, ...fresh].join('\n');
}

// ── Нормалізація збережених екшенів ─────────────────────────

const STD_FIELDS = Object.keys(STD_FIELD_LABELS) as StdField[];
const VALUE_KINDS = ['value', 'user', 'me', 'ask', 'mrLinks', 'clear'] as const;

type Plain = Record<string, unknown>;
const isObj = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function normField(raw: unknown): FieldRef | null {
  if (!isObj(raw)) return null;
  if (raw.kind === 'std' && STD_FIELDS.includes(raw.field as StdField)) return { kind: 'std', field: raw.field as StdField };
  if (raw.kind === 'custom' && str(raw.name).trim()) return { kind: 'custom', name: str(raw.name) };
  return null;
}

function normValue(raw: unknown): ValueSpec | null {
  if (!isObj(raw) || !VALUE_KINDS.includes(raw.kind as (typeof VALUE_KINDS)[number])) return null;
  switch (raw.kind as ValueSpec['kind']) {
    case 'value': return { kind: 'value', value: str(raw.value) };
    case 'user': return { kind: 'user', name: str(raw.name) };
    case 'ask': return { kind: 'ask', default: str(raw.default) };
    case 'me': return { kind: 'me' };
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
      confirm: a.confirm === true,
      enabled: a.enabled !== false,
    }];
  });
}

export function newActionId(): string {
  return `act-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
