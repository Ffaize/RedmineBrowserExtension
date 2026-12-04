import type { ReactElement } from 'react';
import { Pin } from './icons';
import { cx } from './ui';

/**
 * Шпилька «закріпити задачу». Незакріплена видна при наведенні на рядок
 * (батько — `group/pin`), закріплена — завжди.
 */
export function PinButton({ id, pinned, onToggle }: {
  id: number; pinned: boolean; onToggle: (id: number) => void;
}): ReactElement {
  const label = pinned ? `Відкріпити #${id}` : `Закріпити #${id}`;
  return (
    <button
      type="button" aria-label={label} title={pinned ? 'Відкріпити' : 'Закріпити'} aria-pressed={pinned}
      onClick={(e) => { e.stopPropagation(); onToggle(id); }}
      className={cx(
        'press flex h-7 w-7 shrink-0 items-center justify-center rounded-full cursor-pointer transition-opacity duration-200',
        pinned ? 'text-accent hover:bg-accent-bg' : 'text-muted opacity-0 hover:bg-hover hover:text-fg focus-visible:opacity-100 group-hover/pin:opacity-100',
      )}
    >
      <Pin size={14} className={cx(pinned && '[&>path:nth-child(2)]:fill-current')} />
    </button>
  );
}
