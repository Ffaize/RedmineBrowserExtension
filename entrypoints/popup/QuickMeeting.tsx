import type { ReactElement } from 'react';
import { Plus } from '../../components/icons';
import { Spinner, cx } from '../../components/ui';
import { formatHours } from '../../lib/format';
import { tr } from '../../lib/i18n';
import type { Issue } from '../../types/redmine';
import type { MeetingRow, MeetingsState } from './useMeetings';

export const QUICK = 'press flex h-9 items-center gap-1.5 rounded-[11px] bg-card px-[11px] text-[13px] font-semibold hover:bg-accent-bg cursor-pointer disabled:cursor-default disabled:opacity-60';

/** Мітинг в один клік: години й коментар — із шаблону. Лише для знайденої задачі й шаблону з годинами. */
export function QuickMeeting({ row, busy, onLog }: { row: MeetingRow; busy: string | null; onLog: MeetingsState['log'] }): ReactElement {
  const { task } = row;
  const hours = task.hours as number;
  const issue = row.issue as Issue;
  return (
    <button
      type="button" disabled={busy !== null} title={tr('Залогувати {0} год на #{1} {2}', formatHours(hours), issue.id, issue.subject)}
      onClick={() => void onLog(task, issue, hours, task.comment)} className={cx(QUICK, 'max-w-[36%] shrink-0')}
    >
      {busy === task.id ? <Spinner size={13} /> : <Plus size={14} className="shrink-0 text-accent" />}
      <span className="truncate">{task.name}</span>
      <span className="shrink-0 font-medium text-muted">{tr('{0} год', formatHours(hours))}</span>
    </button>
  );
}
