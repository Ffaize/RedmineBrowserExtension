import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, Clock, ListTodo, Users } from '../../components/icons';
import { useToast } from '../../components/Toast';
import { IconButton, cx } from '../../components/ui';
import { formatDM, todayISO, type ISODate } from '../../lib/dates';
import { sendMessage } from '../../lib/messages';
import { loadTeamOpen, saveTeamOpen, setOkMark } from '../../lib/storage';
import type { TimeEntry } from '../../types/redmine';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';

const NO_ENTRIES: TimeEntry[] = [];

/** Записи, серед яких є цей день: «нещодавні» закінчуються сьогодні, майбутній день — у записах обраного місяця. */
export function entriesNear(ctx: PopupCtx, day: ISODate): TimeEntry[] {
  return (day > todayISO() ? ctx.monthEntries : ctx.recent) ?? NO_ENTRIES;
}

/** «Це норм» одним кліком, без вибору причини: ставить позначку на день або знімає її; у тості — «Скасувати». */
export function useOkToggle(ctx: PopupCtx): (date: ISODate) => Promise<void> {
  const toast = useToast();
  const mark = async (date: ISODate, reason: string | null): Promise<void> => {
    await setOkMark(date, reason);
    await sendMessage({ type: 'refreshBadge' });
  };
  return async (date) => {
    const before = ctx.okMarks[date]?.reason ?? null;
    const reason = tr('Це норм');
    await mark(date, before === null ? reason : null);
    toast({
      text: before === null ? tr('Позначено «{0}» · {1}', reason, formatDM(date)) : tr('Позначку знято · {0}', formatDM(date)),
      undo: () => mark(date, before),
      duration: ctx.settings.form.undoSeconds * 1000,
    });
  };
}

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

/** Згортуваний блок задач, призначених на мою команду (групу), а не на мене. Стан запам’ятовується. */
export function TeamSection({ count, title = tr('На команду'), children }: { count: number; title?: string; children: ReactNode }): ReactElement {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    void loadTeamOpen().then(setOpen);
  }, []);
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button" aria-expanded={open}
        onClick={() => { setOpen(!open); void saveTeamOpen(!open); }}
        className="press flex items-center gap-2 rounded-xl px-1 py-1 text-left text-[12px] font-medium text-muted hover:text-fg cursor-pointer"
      >
        <Users size={14} />
        <span>{title}</span>
        <span className="rounded-full bg-chip px-1.5 py-px text-[11px] font-semibold">{count}</span>
        <span className="h-px grow bg-line" />
        <ChevronDown size={14} className={cx('transition-transform duration-300', open && 'rotate-180')} />
      </button>
      {open && <div className="anim-expand flex flex-col gap-3">{children}</div>}
    </div>
  );
}
