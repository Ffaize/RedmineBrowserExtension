import { useEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import { Bell, Chart, Chat, Check, ChevronDown, Copy, Dots, Gear, Plus, Refresh } from '../../components/icons';
import { openOptions } from '../../components/States';
import { useToast } from '../../components/Toast';
import { Button, IconButton, cx } from '../../components/ui';
import type { Alert, DayGap } from '../../lib/alerts';
import { getMe, getMyTasks } from '../../lib/data';
import { addDays, formatDayShort, previousWorkday, todayISO } from '../../lib/dates';
import { cacheClear, type PopupTab } from '../../lib/storage';
import { splitByAssignee } from '../../lib/taskActions';
import { TopTabs, openDashboard } from './parts';
import type { PopupCtx } from './types';
import { useAlerts } from './useAlerts';
import { tr } from '../../lib/i18n';

/**
 * Спільна шапка вкладок «Сьогодні», «Таски» і «Місяць»: однаковий набір елементів на всіх.
 * `onReload` — додаткове перезавантаження даних вкладки (таски), `busy` — вкладка щось вантажить.
 */
export function PopupHeader({
  ctx, tab, tasksCount, busy = false, onReload,
}: {
  ctx: PopupCtx; tab: PopupTab; tasksCount?: number; busy?: boolean; onReload?: () => Promise<void>;
}): ReactElement {
  const { settings: s, recent } = ctx;
  const toast = useToast();
  const [reloading, setReloading] = useState(false);

  const { alerts, markOk } = useAlerts(ctx);

  /** Увесь кеш геть і все наново з Redmine/GitLab; бейдж перерахує background (стежить за кешем записів). */
  const reloadAll = async (): Promise<void> => {
    setReloading(true);
    try {
      await cacheClear();
      await Promise.all([ctx.reload(true), onReload?.()]);
      toast({ text: tr('Дані перезавантажено') });
    } finally {
      setReloading(false);
    }
  };

  // Лічильник тасок на вкладці видно завжди: поза «Тасками» — свій запит (з кешу тасок), на «Тасках» його дає сама вкладка
  const [ownCount, setOwnCount] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (tab === 'tasks') return;
    Promise.all([getMyTasks(s), getMe(s)])
      .then(([list, me]) => setOwnCount(splitByAssignee(list, me.id).mine.length))
      .catch(() => undefined);
  }, [tab, s, recent]); // recent змінюється після перезавантаження — підхоплюємо свіжий кеш

  const spinning = reloading || ctx.refreshing || busy;
  return (
    // Спринт і стрік — у картці «Сьогодні», у шапці лише вкладки, дзвіночок і ⋯
    <div className="relative flex shrink-0 items-center gap-1 px-4 pt-3 pb-2.5">
      <TopTabs tab={tab} ctx={ctx} tasksCount={tab === 'tasks' ? tasksCount : ownCount} />
      <span className="grow" />
      {spinning && <Refresh size={14} aria-label={tr('Завантаження')} className="shrink-0 animate-spin text-muted" />}
      <AlertsBell alerts={alerts} reasons={s.alerts.okReasons} onAdd={(d) => ctx.go.pick(d)} onOk={markOk} />
      <MoreMenu ctx={ctx} tab={tab} reloading={reloading} onReloadAll={() => void reloadAll()} />
    </div>
  );
}

/** Закриває випадне меню по кліку поза ним */
function usePopover(): { open: boolean; setOpen: (v: boolean) => void; ref: RefObject<HTMLDivElement | null> } {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return { open, setOpen, ref };
}

const DOT: Record<Alert['level'], string> = {
  critical: 'bg-bad',
  urgent: 'bg-urgent',
  warning: 'bg-warn',
};

function AlertsBell({
  alerts, reasons, onAdd, onOk,
}: {
  alerts: Alert[]; reasons: string[]; onAdd: (date: string) => void; onOk: (a: Alert, reason: string) => Promise<void>;
}): ReactElement {
  const { open, setOpen, ref } = usePopover();
  const [active, setActive] = useState<string | null>(null);
  // computeAlerts повертає алерти за пріоритетом — перший визначає колір значка
  const top = alerts[0];
  return (
    // Без relative: панель позиціонується від шапки й займає всю ширину popup
    <div ref={ref}>
      <IconButton label={tr('Сповіщення')} aria-expanded={open} className="relative" onClick={() => setOpen(!open)}>
        <Bell size={17} className={cx(top?.level === 'critical' && 'anim-ring')} />
        {top && (
          <span
            key={alerts.length}
            data-testid="bell-badge"
            className={cx('anim-pop absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none text-bg ring-2 ring-bg', DOT[top.level])}
          >
            {alerts.length}
          </span>
        )}
      </IconButton>
      {open && (
        <div role="dialog" aria-label={tr('Сповіщення')} className="anim-pop absolute inset-x-3 top-[60px] z-40 overflow-hidden rounded-2xl bg-card shadow-xl ring-1 ring-line">
          <div className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
            <span className="text-[14px] font-semibold">{tr('Сповіщення')}</span>
            {top && <span className="rounded-full bg-chip px-1.5 py-px text-[12px] font-semibold text-muted">{alerts.length}</span>}
          </div>
          {alerts.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
              <span className="anim-pop flex h-10 w-10 items-center justify-center rounded-full bg-good-bg text-good"><Check size={20} /></span>
              <div className="text-[14px] font-semibold">{tr('Усе залоговано')}</div>
              <div className="text-[12px] text-muted">{tr('Нестач немає — дозалоговувати нічого не треба')}</div>
            </div>
          ) : (
            <div className="scroll-thin flex max-h-[360px] flex-col overflow-y-auto py-1">
              {alerts.map((a) => {
                const id = `${a.kind}-${(a.days[0] as DayGap).date}`;
                const isOpen = active === id;
                return (
                  <div key={id} className={cx('mx-1 rounded-lg transition-colors', isOpen && 'bg-hover')}>
                    <button
                      type="button" aria-expanded={isOpen}
                      className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-hover cursor-pointer"
                      onClick={() => setActive(isOpen ? null : id)}
                    >
                      <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', DOT[a.level])} aria-hidden="true" />
                      <span className="min-w-0 grow leading-snug">
                        <b>{a.strong}</b>
                        <span className="text-muted"> · {a.text}</span>
                      </span>
                      <ChevronDown size={14} className={cx('mt-0.5 shrink-0 text-muted transition-transform duration-300', isOpen && 'rotate-180')} />
                    </button>
                    {isOpen && (
                      <div className="anim-expand flex flex-col gap-2 px-2.5 pb-2.5 pl-7">
                        <Button size="sm" variant="primary" className="self-start" onClick={() => { setOpen(false); onAdd((a.days[0] as DayGap).date); }}>
                          <Plus size={14} />{tr('Дозалогувати')}
                        </Button>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[12px] text-muted">{tr('Це норм:')}</span>
                          {reasons.map((r) => (
                            <button
                              key={r} type="button"
                              className="press h-7 rounded-full bg-chip px-2.5 text-[12px] font-semibold text-fg hover:bg-accent-bg hover:text-accent cursor-pointer"
                              onClick={() => { setActive(null); void onOk(a, r); }}
                            >
                              {r}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MoreMenu({ ctx, tab, reloading, onReloadAll }: {
  ctx: PopupCtx; tab: PopupTab; reloading: boolean; onReloadAll: () => void;
}): ReactElement {
  const { open, setOpen, ref } = usePopover();
  const today = todayISO();
  const yesterday = previousWorkday(today, ctx.settings.workdays) ?? addDays(today, -1);
  const item = 'flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-hover cursor-pointer';
  return (
    <div ref={ref} className="relative">
      <IconButton label={tr('Ще')} aria-expanded={open} onClick={() => setOpen(!open)}><Dots size={18} /></IconButton>
      {open && (
        <div role="menu" className="anim-pop absolute right-0 top-9 z-40 w-[236px] overflow-hidden rounded-2xl bg-card py-1 shadow-xl ring-1 ring-line">
          <button type="button" role="menuitem" className={cx(item, 'disabled:cursor-not-allowed disabled:opacity-50')} disabled={reloading} onClick={() => { setOpen(false); onReloadAll(); }}>
            <Refresh size={15} />{tr('Перезавантажити всі дані')}
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => { setOpen(false); openDashboard(); }}>
            <Chart size={15} />{tr('Загальна статистика')}
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => { setOpen(false); ctx.go.copy(); }}>
            <Copy size={15} />{tr('Скопіювати вчорашній день')}
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => { setOpen(false); ctx.go.daily(yesterday); }}>
            <Chat size={15} />{tr('AsyncDaily за {0}', formatDayShort(yesterday))}
          </button>
          {tab === 'tasks' && (
            <button type="button" role="menuitem" className={item} onClick={() => { setOpen(false); openOptions('tasks'); }}>
              <Gear size={15} />{tr('Налаштувати екшени')}
            </button>
          )}
          <button type="button" role="menuitem" className={item} onClick={() => { setOpen(false); openOptions(); }}>
            <Gear size={15} />{tr('Налаштування')}
          </button>
        </div>
      )}
    </div>
  );
}
