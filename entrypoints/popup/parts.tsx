import type { ReactElement, ReactNode } from 'react';
import { ChevronLeft, Clock, ListTodo } from '../../components/icons';
import { IconButton, cx } from '../../components/ui';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';

export function ScreenHeader({ title, sub, onBack, right }: { title: string; sub?: ReactNode; onBack: () => void; right?: ReactNode }): ReactElement {
  return (
    <div className="flex shrink-0 items-center gap-1.5 px-3 pt-3 pb-2">
      <IconButton label={tr('Назад')} onClick={onBack}><ChevronLeft size={18} /></IconButton>
      <div className="min-w-0 grow">
        <div className="truncate text-[16px] font-semibold">{title}</div>
        {sub && <div className="truncate text-[12px] text-muted">{sub}</div>}
      </div>
      {right}
    </div>
  );
}

export function Footer({ children }: { children: ReactNode }): ReactElement {
  return <div className="flex shrink-0 items-center gap-2 border-t border-line/70 bg-bg px-4 py-3">{children}</div>;
}

/** Перемикач верхнього рівня popup: «Час» / «Таски». */
export function TopTabs({ tab, ctx, tasksCount }: { tab: 'time' | 'tasks'; ctx: PopupCtx; tasksCount?: number }): ReactElement {
  const item = (active: boolean): string => cx(
    'press flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold cursor-pointer',
    active ? 'bg-card text-fg shadow-sm' : 'text-muted hover:text-fg',
  );
  return (
    <div role="tablist" aria-label={tr('Розділ')} className="flex shrink-0 rounded-xl bg-chip p-0.5">
      <button type="button" role="tab" aria-selected={tab === 'time'} className={item(tab === 'time')} onClick={ctx.go.overview}>
        <Clock size={14} />{tr('Час')}</button>
      <button type="button" role="tab" aria-selected={tab === 'tasks'} className={item(tab === 'tasks')} onClick={ctx.go.tasks}>
        <ListTodo size={14} />{tr('Таски')}{tasksCount !== undefined && <span className="rounded-full bg-accent-bg px-1.5 text-[11px] leading-4 text-accent">{tasksCount}</span>}
      </button>
    </div>
  );
}
