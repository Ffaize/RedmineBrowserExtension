import type { ReactElement } from 'react';
import { normName } from '../lib/taskActions';
import { cx } from './ui';

/** Колір чипа статусу за назвою (лише підказка оком). */
export function statusTone(name: string): string {
  const n = normName(name);
  if (n.includes('progress')) return 'bg-accent-bg text-accent';
  if (n.includes('review')) return 'bg-warn-bg text-warn';
  if (n.includes('test')) return 'bg-good-bg text-good';
  if (n.includes('block') || n.includes('hold') || n.includes('feedback')) return 'bg-urgent-bg text-urgent';
  return 'bg-chip text-muted';
}

/** Бейдж статусу задачі — однаковий у всіх списках. */
export function StatusBadge({ name, className }: { name: string; className?: string }): ReactElement {
  return (
    <span className={cx('inline-block max-w-[140px] shrink-0 truncate rounded-full px-2 py-px align-middle text-[11px] font-semibold leading-[18px]', statusTone(name), className)}>
      {name}
    </span>
  );
}
