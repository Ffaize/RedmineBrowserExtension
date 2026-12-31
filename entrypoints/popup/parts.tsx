import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { browser } from 'wxt/browser';
import { Calendar, ChevronDown, ChevronLeft, Clock, ListTodo, Users } from '../../components/icons';
import { useToast } from '../../components/Toast';
import { IconButton, Segmented, cx } from '../../components/ui';
import { addDays, formatDM, formatDayShort, todayISO, type ISODate } from '../../lib/dates';
import { sendMessage } from '../../lib/messages';
import { loadTeamOpen, saveTeamOpen, setOkMark, type PopupTab } from '../../lib/storage';
import type { TimeEntry } from '../../types/redmine';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';

const NO_ENTRIES: TimeEntry[] = [];

/** Записи дня: із «нещодавніх» і з обраного місяця (разом — щоб день було видно, поки вантажиться його місяць). */
export function entriesOn(ctx: PopupCtx, day: ISODate): TimeEntry[] {
  const all = [...(ctx.monthEntries ?? NO_ENTRIES), ...(ctx.recent ?? NO_ENTRIES)].filter((e) => e.spent_on === day);
  return [...new Map(all.map((e) => [e.id, e])).values()].sort((a, b) => a.id - b.id);
}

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

/** «Сьогодні» / «Вчора» / «пн 30.11» */
export function dayLabel(d: string, today: string): string {
  return d === today ? tr('Сьогодні') : d === addDays(today, -1) ? tr('Вчора') : formatDayShort(d);
}

/** Скільки днів вміщується в шапку */
const SWITCH_DAYS = 2;

/** Перемикач дня в шапці: обраний день і найближчий інший відкритий, давніший ліворуч. `days` — новіші першими. */
export function DaySwitch({ days, day, today, onPick }: { days: ISODate[]; day: ISODate; today: ISODate; onPick: (d: ISODate) => void }): ReactElement | null {
  const shown = [...new Set([day, today, ...days])].slice(0, SWITCH_DAYS).sort();
  if (shown.length < SWITCH_DAYS) return null;
  return <Segmented value={day} onChange={onPick} options={shown.map((d) => ({ value: d, label: dayLabel(d, today) }))} />;
}

/** Дашборд у новій вкладці. */
export function openDashboard(): void {
  void browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') });
}

export function ScreenHeader({ title, sub, onBack, right }: { title: string; sub?: ReactNode; onBack: () => void; right?: ReactNode }): ReactElement {
  return (
    <div className="flex shrink-0 items-center gap-1.5 py-2.5 pr-3.5 pl-2.5">
      <IconButton label={tr('Назад')} onClick={onBack}><ChevronLeft size={18} /></IconButton>
      <div className="min-w-0 grow">
        <h1 className="truncate text-[16px] font-semibold" title={title}>{title}</h1>
        {sub && <div className="flex min-w-0 items-center gap-1.5 truncate text-[12px] text-muted">{sub}</div>}
      </div>
      {right}
    </div>
  );
}

/** Заголовок блоку на екрані popup */
export function BlockTitle({ children, right }: { children: ReactNode; right?: ReactNode }): ReactElement {
  return <div className="mb-1.5 flex items-center justify-between px-1 text-[12px] font-semibold text-muted"><h2>{children}</h2>{right}</div>;
}

export function Footer({ children }: { children: ReactNode }): ReactElement {
  return <div className="flex shrink-0 items-center gap-2 bg-bg px-4 pt-2.5 pb-3.5">{children}</div>;
}

/** Перемикач верхнього рівня popup: «Сьогодні» / «Таски» / «Місяць». */
export function TopTabs({ tab, ctx, tasksCount }: { tab: PopupTab; ctx: PopupCtx; tasksCount?: number }): ReactElement {
  const item = (active: boolean): string => cx(
    'press flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[13px] font-semibold cursor-pointer',
    active ? 'bg-card text-fg shadow-sm' : 'text-muted hover:text-fg',
  );
  return (
    <div role="tablist" aria-label={tr('Розділ')} className="flex shrink-0 rounded-xl bg-chip p-[3px]">
      <button type="button" role="tab" aria-selected={tab === 'time'} className={item(tab === 'time')} onClick={ctx.go.overview}>
        <Clock size={14} />{tr('Сьогодні')}</button>
      <button type="button" role="tab" aria-selected={tab === 'tasks'} className={item(tab === 'tasks')} onClick={ctx.go.tasks}>
        <ListTodo size={14} />{tr('Таски')}{tasksCount !== undefined && <span className="text-[12px] text-accent">{tasksCount}</span>}
      </button>
      <button type="button" role="tab" aria-selected={tab === 'month'} className={item(tab === 'month')} onClick={() => ctx.go.calendar()}>
        <Calendar size={14} />{tr('Місяць')}</button>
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
        className="press flex h-[42px] items-center gap-2 rounded-2xl bg-card px-3.5 text-left text-[13px] hover:bg-hover cursor-pointer"
      >
        <Users size={16} className="text-muted" />
        <span className="grow font-semibold">{title}</span>
        <span className="text-muted">{count}</span>
        <ChevronDown size={16} className={cx('text-muted transition-transform duration-300', open && 'rotate-180')} />
      </button>
      {open && <div className="anim-expand flex flex-col gap-3">{children}</div>}
    </div>
  );
}
