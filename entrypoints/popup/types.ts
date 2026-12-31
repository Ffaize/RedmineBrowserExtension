import type { Issue, TimeEntry } from '../../types/redmine';
import type { Absence } from '../../lib/absences';
import type { MonthKey } from '../../lib/dates';
import type { OkMarks, Settings } from '../../lib/settings';
import type { SprintContext, VersionDef } from '../../lib/sprints';
import type { Meta } from '../../lib/storage';

export interface PopupCtx {
  settings: Settings;
  okMarks: OkMarks;
  /** Відпустки й відсутності */
  absences: Absence[];
  /** Нещодавні записи (від початку попереднього місяця / 45 днів) */
  recent: TimeEntry[] | null;
  /** Записи обраного місяця */
  monthEntries: TimeEntry[] | null;
  month: MonthKey;
  setMonth: (m: MonthKey) => void;
  /** Суми зарплати показано (до закриття popup) */
  salaryShown: boolean;
  setSalaryShown: (shown: boolean) => void;
  sprint: SprintContext | null;
  /** Версії (з Redmine або за правилом) — щоб порахувати спринт іншого дня */
  versions: VersionDef[];
  meta: Meta;
  refreshing: boolean;
  error: unknown;
  reload: (force: boolean) => Promise<void>;
  /** true лише вперше за відкриття popup для цього ключа: тоді тягнемо свіже, далі — кеш */
  freshOnce: (key: string) => boolean;
  go: {
    overview: () => void;
    /** fromDay — відкрито з екрана дня: «Назад» і після збереження — туди */
    pick: (date?: string, fromDay?: boolean) => void;
    /** from — куди повертатись після логування (за замовчуванням — до огляду) */
    details: (issue: Issue, date?: string, from?: 'tasks' | 'day') => void;
    /** Змінити / видалити запис */
    edit: (entry: TimeEntry, fromDay?: boolean) => void;
    /** Екран дня: усі записи з галочками і масовими діями */
    day: (date: string) => void;
    /** Скопіювати логи дня у форматі AsyncDaily */
    daily: (date: string, fromDay?: boolean) => void;
    /** Вкладка «Місяць»; date — одразу вибрати цей день */
    calendar: (date?: string) => void;
    meetings: (date?: string) => void;
    /** Скопіювати записи дня (за замовчуванням — останнього дня із записами) */
    copy: (from?: string) => void;
    tasks: () => void;
  };
}
