/** Тип налаштувань і дефолти (чисті дані, без browser API). */
import { DEFAULT_SALARY, type SalarySettings } from './salary';
import { DEFAULT_LUNCH, type Lunch } from './absences';
import { DEFAULT_RULES, type LogRules } from './rules';
import { DEFAULT_SCHEDULE, DEFAULT_VERSION_RULE, ruleFromVersions, type SprintSchedule, type VersionDef, type VersionRule } from './sprints';
import { DEFAULT_QUICK_TASKS, type QuickTask } from './quickTasks';
import { parseTime, type ISODate } from './dates';
import { DEFAULT_ACTIONS, normalizeActions, type TaskAction } from './taskActions';
import type { GitLabSettings } from './gitlab';
import { LANG_SETTINGS, type LangSetting } from './i18n';

export const SETTINGS_VERSION = 1;

export interface Reminder {
  enabled: boolean;
  /** `HH:MM` */
  time: string;
}

export interface Settings {
  version: number;
  /** Нормалізований URL без кінцевого `/` */
  url: string;
  apiKey: string;
  userName: string;
  setupDone: boolean;

  normHours: number;
  /** Пн..Нд */
  workdays: boolean[];
  /** Обід: не віднімається від норми, коли відсутність задано годинами */
  lunch: Lunch;
  reminders: {
    morning: Reminder;
    evening: Reminder;
  };

  rules: LogRules;

  form: {
    step: number;
    quickMode: 'frequent' | 'custom';
    customValues: number[];
    recentDays: number;
    undoSeconds: number;
    rememberActivity: boolean;
  };

  sprints: {
    source: 'manual' | 'redmine';
    schedule: SprintSchedule;
    /** Правило версій (вручну); з Redmine — запасний варіант */
    versionRule: VersionRule;
    /** Проєкт у Redmine для версій (id або identifier) */
    redmineProject: string;
  };

  quickTasks: QuickTask[];

  alerts: {
    monthClose: boolean;
    lastDay: boolean;
    yesterday: boolean;
    monthCloseHours: number;
    achievements: boolean;
    okReasons: string[];
    /** Сповіщення про мої таски: що і в які години робочих днів */
    tasks: { assigned: boolean; status: boolean; comments: boolean; unblocked: boolean; from: string; to: string };
  };

  view: {
    theme: 'system' | 'light' | 'dark';
    badge: 'logged' | 'remaining' | 'off';
    refreshMinutes: number;
    /** Мова інтерфейсу */
    language: LangSetting;
  };

  data: {
    cacheMinutes: number;
  };

  /** Таски на мені: екшени над ними */
  tasks: {
    actions: TaskAction[];
  };

  gitlab: GitLabSettings;

  /** Розрахунок зарплати; лише локально, в експорт не потрапляє */
  salary: SalarySettings;
}

export interface OkMark {
  date: ISODate;
  reason: string;
}

export type OkMarks = Record<ISODate, OkMark>;

export const DEFAULT_SETTINGS: Settings = {
  version: SETTINGS_VERSION,
  url: '',
  apiKey: '',
  userName: '',
  setupDone: false,
  normHours: 8,
  workdays: [true, true, true, true, true, false, false],
  lunch: DEFAULT_LUNCH,
  reminders: {
    morning: { enabled: true, time: '10:00' },
    evening: { enabled: true, time: '17:30' },
  },
  rules: DEFAULT_RULES,
  form: {
    step: 0.25,
    quickMode: 'frequent',
    customValues: [0.5, 1, 2, 4],
    recentDays: 7,
    undoSeconds: 5,
    rememberActivity: true,
  },
  sprints: {
    source: 'manual',
    schedule: DEFAULT_SCHEDULE,
    versionRule: DEFAULT_VERSION_RULE,
    redmineProject: '',
  },
  quickTasks: DEFAULT_QUICK_TASKS,
  alerts: {
    monthClose: true,
    lastDay: true,
    yesterday: true,
    monthCloseHours: 24,
    achievements: true,
    okReasons: ['Неповний день', 'Відгул', 'Лікарняний', 'Інше'],
    tasks: { assigned: true, status: true, comments: true, unblocked: true, from: '09:00', to: '18:00' },
  },
  view: {
    theme: 'system',
    badge: 'logged',
    refreshMinutes: 15,
    language: 'uk',
  },
  data: {
    cacheMinutes: 5,
  },
  tasks: {
    actions: DEFAULT_ACTIONS,
  },
  gitlab: {
    url: '',
    token: '',
    scope: 'created_by_me',
  },
  salary: DEFAULT_SALARY,
};

/** Прибирає кінцеві `/` і пробіли. */
export function normalizeUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function isConfigured(s: Settings): boolean {
  return s.url !== '' && s.apiKey !== '';
}

type Plain = Record<string, unknown>;

function isPlain(v: unknown): v is Plain {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Глибоке злиття збережених налаштувань з дефолтами (масиви — заміна).
 * Значення невідповідного типу (null замість об'єкта, рядок замість числа тощо) ігноруються.
 */
function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlain(base) || !isPlain(patch)) {
    if (patch === undefined || (patch === null && base !== null)) return base;
    if (isPlain(base) !== isPlain(patch)) return base;
    if (Array.isArray(base) !== Array.isArray(patch)) return base;
    if (typeof base !== typeof patch && base !== null) return base;
    if (typeof patch === 'number' && !Number.isFinite(patch)) return base;
    return patch as T;
  }
  const out: Plain = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = k in base ? deepMerge((base as Plain)[k], v) : v;
  }
  return out as T;
}

/** Міграція: будь-яке збережене значення → валідні Settings. */
export function migrateSettings(raw: unknown): Settings {
  // Копія дефолтів, щоб результат не ділив об'єкти з DEFAULT_SETTINGS
  const merged = deepMerge(structuredClone(DEFAULT_SETTINGS), raw);
  if (merged.workdays.length !== 7) merged.workdays = DEFAULT_SETTINGS.workdays;
  if (!(parseTime(merged.lunch.from) <= parseTime(merged.lunch.to))) merged.lunch = { ...DEFAULT_LUNCH };
  merged.version = SETTINGS_VERSION;
  merged.url = normalizeUrl(merged.url);
  merged.gitlab.url = normalizeUrl(merged.gitlab.url);
  if (!['created_by_me', 'assigned_to_me', 'all'].includes(merged.gitlab.scope)) merged.gitlab.scope = 'created_by_me';
  if (!LANG_SETTINGS.includes(merged.view.language)) merged.view.language = 'uk';
  merged.tasks.actions = normalizeActions(merged.tasks.actions);
  migrateVersions(merged, raw);
  return merged;
}

/** Колишній ручний список версій (`sprints.versions`) → правило; сам список прибирається. */
function migrateVersions(merged: Settings, raw: unknown): void {
  const sp = merged.sprints as Settings['sprints'] & { versions?: unknown };
  const legacy = sp.versions;
  delete sp.versions;
  const rawSp = isPlain(raw) && isPlain(raw.sprints) ? raw.sprints : {};
  if ('versionRule' in rawSp || !Array.isArray(legacy)) return;
  const rule = ruleFromVersions(legacy.filter((v): v is VersionDef => isPlain(v) && typeof v.name === 'string'
    && typeof v.firstSprint === 'number' && typeof v.lastSprint === 'number'));
  if (rule) sp.versionRule = rule;
}
