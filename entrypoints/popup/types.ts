import type { Issue, TimeEntry } from '../../types/redmine';
import type { MonthKey } from '../../lib/dates';
import type { OkMarks, Settings } from '../../lib/settings';
import type { SprintContext } from '../../lib/sprints';
import type { Meta } from '../../lib/storage';

export interface PopupCtx {
  settings: Settings;
  okMarks: OkMarks;
  /** Нещодавні записи (від початку попереднього місяця / 45 днів) */
  recent: TimeEntry[] | null;
  /** Записи обраного місяця */
  monthEntries: TimeEntry[] | null;
  month: MonthKey;
  setMonth: (m: MonthKey) => void;
  sprint: SprintContext | null;
  meta: Meta;
  refreshing: boolean;
  error: unknown;
  reload: (force: boolean) => Promise<void>;
  /** true лише вперше за відкриття popup для цього ключа: тоді тягнемо свіже, далі — кеш */
  freshOnce: (key: string) => boolean;
  go: {
    overview: () => void;
    pick: (date?: string) => void;
    /** from — куди повертатись після логування (за замовчуванням — до вибору задачі / огляду) */
    details: (issue: Issue, date?: string, from?: 'tasks') => void;
    /** Змінити / видалити запис */
    edit: (entry: TimeEntry) => void;
    /** Скопіювати логи дня у форматі AsyncDaily */
    daily: (date: string) => void;
    meetings: () => void;
    copy: () => void;
    tasks: () => void;
  };
}
