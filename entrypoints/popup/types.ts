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
  go: {
    overview: () => void;
    pick: (date?: string) => void;
    details: (issue: Issue, date?: string) => void;
    meetings: () => void;
    copy: () => void;
    tasks: () => void;
  };
}
