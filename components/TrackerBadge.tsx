import type { ReactElement } from 'react';
import { trackerKind, type TrackerKind } from '../lib/issueGraph';
import { Bolt, Book, Bug, CheckSquare, Star, Tag } from './icons';
import { cx } from './ui';

export const TRACKER_STYLE: Record<TrackerKind, { Icon: typeof Tag; tone: string; text: string; line: string }> = {
  epic: { Icon: Bolt, tone: 'bg-epic-bg text-epic', text: 'text-epic', line: 'var(--c-violet)' },
  story: { Icon: Book, tone: 'bg-good-bg text-good', text: 'text-good', line: 'var(--c-green)' },
  bug: { Icon: Bug, tone: 'bg-bad-bg text-bad', text: 'text-bad', line: 'var(--c-red)' },
  feature: { Icon: Star, tone: 'bg-warn-bg text-warn', text: 'text-warn', line: 'var(--c-amber)' },
  task: { Icon: CheckSquare, tone: 'bg-accent-bg text-accent', text: 'text-accent', line: 'var(--c-accent)' },
  other: { Icon: Tag, tone: 'bg-chip text-muted', text: 'text-muted', line: 'var(--c-muted)' },
};

/** Чип трекера: іконка + назва (Bug, Epic, User Story…). */
export function TrackerBadge({ name, className }: { name: string; className?: string }): ReactElement {
  const { Icon, tone } = TRACKER_STYLE[trackerKind(name)];
  return (
    <span title={name} className={cx('inline-flex max-w-[120px] shrink-0 items-center gap-1 rounded-full px-1.5 py-px text-[12px] font-semibold leading-[18px]', tone, className)}>
      <Icon size={11} className="shrink-0" />
      <span className="truncate">{name}</span>
    </span>
  );
}
