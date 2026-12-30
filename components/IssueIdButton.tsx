import type { ReactElement } from 'react';
import { useToast } from './Toast';
import { cx } from './ui';
import { errorMessage } from '../lib/redmine';
import { tr } from '../lib/i18n';

/** Номер задачі: клік копіює його (без «#») і не спрацьовує як клік по картці. */
export function IssueIdButton({ id, className }: { id: number; className?: string }): ReactElement {
  const toast = useToast();
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(String(id));
      toast({ text: tr('Номер {0} скопійовано', id), duration: 2000 });
    } catch (e) {
      toast({ text: tr('Не вдалося скопіювати: {0}', errorMessage(e)), tone: 'error' });
    }
  };
  return (
    <button
      type="button" aria-label={tr('Скопіювати номер #{0}', id)} title={tr('Скопіювати номер')}
      onClick={(e) => { e.stopPropagation(); void copy(); }}
      className={cx('press shrink-0 rounded text-[12px] text-muted hover:text-accent hover:underline cursor-pointer', className)}
    >
      {`#${id}`}
    </button>
  );
}
