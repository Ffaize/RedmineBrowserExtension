import type { ReactElement } from 'react';
import { Pin } from './icons';
import { cx } from './ui';
import { tr } from '../lib/i18n';

/**
 * Шпилька «закріпити задачу». Незакріплена видна при наведенні на рядок
 * (батько — `group/pin`), закріплена — завжди.
 */
export function PinButton({ id, pinned, onToggle }: {
  id: number; pinned: boolean; onToggle: (id: number) => void;
}): ReactElement {
  const label = pinned ? tr('Відкріпити #{0}', id) : tr('Закріпити #{0}', id);
  return (
    <button
      type="button" aria-label={label} title={pinned ? tr('Відкріпити') : tr('Закріпити')} aria-pressed={pinned}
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
