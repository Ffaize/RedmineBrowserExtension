import { useEffect, useMemo, useRef, useState, type ReactElement, type RefObject } from 'react';
import { browser } from 'wxt/browser';
import { Bell, Chart, Check, ChevronDown, Copy, Dots, Gear, Plus, Refresh } from '../../components/icons';
import { openOptions } from '../../components/States';
import { useToast } from '../../components/Toast';
import { Button, IconButton, cx } from '../../components/ui';
import { computeAlerts, type Alert, type DayGap } from '../../lib/alerts';
import { getMe, getMyTasks } from '../../lib/data';
import { formatDM, todayISO } from '../../lib/dates';
import { sendMessage } from '../../lib/messages';
import { statsConfig } from '../../lib/notifications';
import { hoursByDay, streak } from '../../lib/stats';
import { cacheClear, setOkMark } from '../../lib/storage';
import { splitByAssignee } from '../../lib/taskActions';
import { TopTabs } from './parts';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';

/**
 * Спільна шапка вкладок «Час» і «Таски»: однаковий набір елементів на обох.
 * `onReload` — додаткове перезавантаження даних вкладки (таски), `busy` — вкладка щось вантажить.
 */
export function PopupHeader({
  ctx, tab, tasksCount, busy = false, onReload,
}: {
  ctx: PopupCtx; tab: 'time' | 'tasks'; tasksCount?: number; busy?: boolean; onReload?: () => Promise<void>;
}): ReactElement {
  const { settings: s, okMarks, absences, recent } = ctx;
  const toast = useToast();
  const [reloading, setReloading] = useState(false);

  const byDay = useMemo(() => hoursByDay(recent ?? []), [recent]);
  const cfg = statsConfig(s, absences);
  const today = todayISO();
  const st = useMemo(() => streak(byDay, today, cfg, okMarks), [byDay, today, cfg, okMarks]);
  const alerts = useMemo(
    () => (recent ? computeAlerts(new Date(), byDay, cfg, okMarks, s.alerts) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recent, byDay, okMarks, absences, s],
  );

  const markOk = async (a: Alert, reason: string): Promise<void> => {
    // Дні з «Це норм» в алерти не потрапляють (lib/alerts.ts gapFor) — скасування просто знімає позначки
    for (const d of a.days) await setOkMark(d.date, reason);
    await sendMessage({ type: 'refreshBadge' });
    toast({
      text: tr('Позначено «{0}» · {1}', reason, a.days.map((d) => formatDM(d.date)).join(', ')),
      undo: async () => {
        for (const d of a.days) await setOkMark(d.date, null);
        await sendMessage({ type: 'refreshBadge' });
      },
      duration: s.form.undoSeconds * 1000,
    });
  };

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

  // Лічильник тасок на вкладці видно завжди: на «Часі» — свій запит (з кешу тасок), на «Тасках» його дає сама вкладка
  const [ownCount, setOwnCount] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (tab === 'tasks') return;
    Promise.all([getMyTasks(s), getMe(s)])
      .then(([list, me]) => setOwnCount(splitByAssignee(list, me.id).mine.length))
      .catch(() => undefined);
  }, [tab, s, recent]); // recent змінюється після перезавантаження — підхоплюємо свіжий кеш

  const spinning = reloading || ctx.refreshing || busy;
  return (
    // Праворуч лише дзвіночок і ⋯ — щоб чип спринту з версією влазив повністю
    <div className="relative mb-3 flex shrink-0 items-center gap-1.5 border-b border-line px-4 pt-3 pb-2.5">
      <TopTabs tab={tab} ctx={ctx} tasksCount={tab === 'tasks' ? tasksCount : ownCount} />
      {ctx.sprint && (
        <span
          className="min-w-0 truncate whitespace-nowrap rounded-full bg-chip px-2 py-0.5 text-[11px] font-semibold text-muted"
          title={tr('Спринт {0}{1} · день {2} з {3}{4}', ctx.sprint.sprint.number, ctx.sprint.version ? tr(' · версія {0}', ctx.sprint.version.name) : '', ctx.sprint.workdayIndex, ctx.sprint.workdayTotal, ctx.sprint.release ? tr(' · реліз {0}', formatDM(ctx.sprint.release)) : '')}
        >
          S{ctx.sprint.sprint.number}{ctx.sprint.version ? ` · ${ctx.sprint.version.name}` : ''}
        </span>
      )}
      <span className="grow" />
      {/* Стрік — праворуч, біля дзвіночка */}
      {st > 0 && <span className="shrink-0 text-[12px] font-semibold" title={tr('Стрік: {0} робочих днів з нормою', st)}>🔥{st}</span>}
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
            className={cx('anim-pop absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none text-white ring-2 ring-bg', DOT[top.level])}
          >
            {alerts.length}
          </span>
        )}
      </IconButton>
      {open && (
        <div role="dialog" aria-label={tr('Сповіщення')} className="anim-pop absolute inset-x-3 top-[60px] z-40 overflow-hidden rounded-2xl bg-card shadow-xl ring-1 ring-line">
          <div className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
            <span className="text-[14px] font-semibold">{tr('Сповіщення')}</span>
            {top && <span className="rounded-full bg-chip px-1.5 py-px text-[11px] font-semibold text-muted">{alerts.length}</span>}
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
  ctx: PopupCtx; tab: 'time' | 'tasks'; reloading: boolean; onReloadAll: () => void;
}): ReactElement {
  const { open, setOpen, ref } = usePopover();
  const item = 'flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-hover cursor-pointer';
  return (
    <div ref={ref} className="relative">
      <IconButton label={tr('Ще')} aria-expanded={open} onClick={() => setOpen(!open)}><Dots size={18} /></IconButton>
      {open && (
        <div role="menu" className="anim-pop absolute right-0 top-9 z-40 w-[220px] overflow-hidden rounded-2xl bg-card py-1 shadow-xl ring-1 ring-line">
          <button type="button" role="menuitem" className={cx(item, 'disabled:cursor-not-allowed disabled:opacity-50')} disabled={reloading} onClick={() => { setOpen(false); onReloadAll(); }}>
            <Refresh size={15} />{tr('Перезавантажити всі дані')}
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => { setOpen(false); void browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') }); }}>
            <Chart size={15} />{tr('Загальна статистика')}
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => { setOpen(false); ctx.go.copy(); }}>
            <Copy size={15} />{tr('Скопіювати вчорашній день')}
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
