import { useEffect, useMemo, useRef, useState, type ReactElement, type RefObject } from 'react';
import { browser } from 'wxt/browser';
import { Bell, Chart, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Dots, Gear, Plus, Refresh, Users } from '../../components/icons';
import { SkeletonRows, openOptions } from '../../components/States';
import { useToast } from '../../components/Toast';
import { WeekCard } from '../../components/WeekCard';
import { Button, IconButton, cx } from '../../components/ui';
import { computeAlerts, type Alert, type DayGap } from '../../lib/alerts';
import { getIssuesByIds } from '../../lib/data';
import { addMonths, formatDM, isWorkday, monthEnd, monthKey, monthStart, monthTitle, todayISO } from '../../lib/dates';
import { formatHours } from '../../lib/format';
import { sendMessage } from '../../lib/messages';
import { statsConfig } from '../../lib/notifications';
import { hoursByDay, monthWeeks, periodKpis, streak } from '../../lib/stats';
import { setOkMark } from '../../lib/storage';
import { TopTabs } from './parts';
import type { PopupCtx } from './types';

export default function Overview({ ctx }: { ctx: PopupCtx }): ReactElement {
  const { settings: s, okMarks, recent, monthEntries, month } = ctx;
  const now = new Date();
  const today = todayISO(now);
  const cfg = statsConfig(s);
  const toast = useToast();

  const byDay = useMemo(() => hoursByDay(recent ?? []), [recent]);
  const todayHours = byDay.get(today) ?? 0;
  const st = useMemo(() => streak(byDay, today, cfg, okMarks), [byDay, today, cfg, okMarks]);
  const alerts = useMemo(
    () => (recent ? computeAlerts(now, byDay, cfg, okMarks, s.alerts) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recent, byDay, okMarks, s],
  );

  const weeks = useMemo(
    () => (monthEntries ? monthWeeks(monthEntries, month, today, cfg, okMarks, now) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [monthEntries, month, today, okMarks, s],
  );
  const kpi = useMemo(
    () => (monthEntries ? periodKpis(monthEntries, monthStart(month), monthEnd(month), today, cfg, okMarks) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [monthEntries, month, today, okMarks, s],
  );

  const [titles, setTitles] = useState<Map<number, string>>(new Map());
  const [statuses, setStatuses] = useState<Map<number, string>>(new Map());
  useEffect(() => {
    if (!monthEntries) return;
    const ids = [...new Set(monthEntries.flatMap((e) => (e.issue ? [e.issue.id] : [])))].slice(0, 100);
    getIssuesByIds(s, ids)
      .then((list) => {
        setTitles(new Map(list.map((i) => [i.id, i.subject])));
        setStatuses(new Map(list.map((i) => [i.id, i.status.name])));
      })
      .catch(() => undefined);
  }, [monthEntries, s]);

  const isCurrentMonth = month === monthKey(today);
  const workday = isWorkday(today, s.workdays);
  const pct = s.normHours > 0 ? Math.min(100, (todayHours / s.normHours) * 100) : 0;

  const markOk = async (a: Alert, reason: string): Promise<void> => {
    // Дні з «Це норм» в алерти не потрапляють (lib/alerts.ts gapFor) — скасування просто знімає позначки
    for (const d of a.days) await setOkMark(d.date, reason);
    await sendMessage({ type: 'refreshBadge' });
    toast({
      text: `Позначено «${reason}» · ${a.days.map((d) => formatDM(d.date)).join(', ')}`,
      undo: async () => {
        for (const d of a.days) await setOkMark(d.date, null);
        await sendMessage({ type: 'refreshBadge' });
      },
      duration: s.form.undoSeconds * 1000,
    });
  };

  return (
    <>
      {/* Шапка */}
      <div className="relative mb-3 flex shrink-0 items-center gap-2 border-b border-line px-4 pt-3 pb-2.5">
        <TopTabs tab="time" ctx={ctx} />
        {ctx.sprint && (
          <span
            className="rounded-full bg-chip px-2 py-0.5 text-[11px] font-semibold text-muted"
            title={`Спринт ${ctx.sprint.sprint.number} · день ${ctx.sprint.workdayIndex} з ${ctx.sprint.workdayTotal}${ctx.sprint.release ? ` · реліз ${formatDM(ctx.sprint.release)}` : ''}`}
          >
            S{ctx.sprint.sprint.number}{ctx.sprint.version ? ` · ${ctx.sprint.version.name}` : ''}
          </span>
        )}
        {st > 0 && <span className="text-[12px] font-semibold" title={`Стрік: ${st} робочих днів з нормою`}>🔥{st}</span>}
        <span className="grow" />
        {ctx.refreshing && <Refresh size={14} className="animate-spin text-muted" />}
        <AlertsBell alerts={alerts} reasons={s.alerts.okReasons} onAdd={(d) => ctx.go.pick(d)} onOk={markOk} />
        <IconButton label="Дашборд" onClick={() => void browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') })}>
          <Chart size={17} />
        </IconButton>
        <MoreMenu ctx={ctx} />
      </div>

      <div className="scroll-thin flex grow flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-3">
        {/* Сьогодні */}
        <div className="anim-rise rounded-2xl bg-card px-4 py-3.5">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[34px] font-bold leading-none tracking-[-0.02em] tabular-nums">{formatHours(todayHours)}</span>
            <span className="text-[15px] text-muted">/ {formatHours(workday ? s.normHours : 0)} год сьогодні</span>
          </div>
          {workday && (
            <>
              <div className="mt-3 h-2 rounded-full bg-track" aria-hidden="true">
                <div
                  className={cx('anim-bar h-full rounded-full transition-[width,background-color] duration-700 ease-out', todayHours >= s.normHours ? 'bg-good' : 'bg-accent')}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="mt-2 text-[12px] text-muted">
                {todayHours >= s.normHours
                  ? <span className="text-good">Норму на сьогодні виконано ✓</span>
                  : `Ще ${formatHours(s.normHours - todayHours)} год до норми`}
              </div>
            </>
          )}
        </div>

        {/* Місяць */}
        <div className="flex items-center gap-1">
          <IconButton label="Попередній місяць" onClick={() => ctx.setMonth(addMonths(month, -1))}><ChevronLeft /></IconButton>
          <span className="text-[14px] font-semibold">{monthTitle(month)}</span>
          <IconButton label="Наступний місяць" disabled={isCurrentMonth} className="disabled:opacity-30" onClick={() => ctx.setMonth(addMonths(month, 1))}>
            <ChevronRight />
          </IconButton>
          <span className="grow" />
          {kpi && (
            <span className="text-[13px] text-muted">
              <b className="text-fg">{formatHours(kpi.total)}</b> / {formatHours(kpi.norm)} год
            </span>
          )}
        </div>

        {!weeks ? (
          <div className="rounded-2xl bg-card p-4"><SkeletonRows rows={5} /></div>
        ) : weeks.length === 0 ? (
          <div className="rounded-2xl bg-card p-6 text-center text-[13px] text-muted">Цей місяць ще не почався</div>
        ) : (
          weeks.map((w, i) => (
            <WeekCard
              key={w.from} week={w} today={today} issueTitles={titles} issueStatuses={statuses} style={{ animationDelay: `${i * 50}ms` }}
              onDayClick={(d) => ctx.go.pick(d.date)} onEntryClick={ctx.go.edit}
              onDayCopy={(d) => ctx.go.daily(d.date)}
            />
          ))
        )}
        {weeks && monthEntries && monthEntries.length === 0 && !isCurrentMonth && (
          <div className="text-center text-[12px] text-muted">За цей місяць записів немає</div>
        )}
      </div>

      {/* Дії */}
      <div className="flex shrink-0 gap-2 bg-gradient-to-t from-bg from-60% to-transparent px-4 pt-2 pb-3.5">
        <Button size="lg" className="flex-1" onClick={ctx.go.meetings}><Users size={16} />Мітинги</Button>
        <Button size="lg" variant="primary" className="flex-[1.4]" onClick={() => ctx.go.pick()}><Plus size={16} />Залогувати</Button>
      </div>
    </>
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
      <IconButton label="Сповіщення" aria-expanded={open} className="relative" onClick={() => setOpen(!open)}>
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
        <div role="dialog" aria-label="Сповіщення" className="anim-pop absolute inset-x-3 top-[60px] z-40 overflow-hidden rounded-2xl bg-card shadow-xl ring-1 ring-line">
          <div className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
            <span className="text-[14px] font-semibold">Сповіщення</span>
            {top && <span className="rounded-full bg-chip px-1.5 py-px text-[11px] font-semibold text-muted">{alerts.length}</span>}
          </div>
          {alerts.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
              <span className="anim-pop flex h-10 w-10 items-center justify-center rounded-full bg-good-bg text-good"><Check size={20} /></span>
              <div className="text-[14px] font-semibold">Усе залоговано</div>
              <div className="text-[12px] text-muted">Нестач немає — дозалоговувати нічого не треба</div>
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
                          <Plus size={14} />Дозалогувати
                        </Button>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[12px] text-muted">Це норм:</span>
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

function MoreMenu({ ctx }: { ctx: PopupCtx }): ReactElement {
  const { open, setOpen, ref } = usePopover();
  const item = 'flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-hover cursor-pointer';
  return (
    <div ref={ref} className="relative">
      <IconButton label="Ще" aria-expanded={open} onClick={() => setOpen(!open)}><Dots size={18} /></IconButton>
      {open && (
        <div role="menu" className="anim-pop absolute right-0 top-9 z-40 w-[220px] overflow-hidden rounded-2xl bg-card py-1 shadow-xl ring-1 ring-line">
          <button type="button" role="menuitem" className={item} onClick={() => { setOpen(false); void ctx.reload(true).then(() => sendMessage({ type: 'refreshBadge' })); }}>
            <Refresh size={15} />Оновити дані
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => { setOpen(false); ctx.go.copy(); }}>
            <Copy size={15} />Скопіювати вчорашній день
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => { setOpen(false); openOptions(); }}>
            <Gear size={15} />Налаштування
          </button>
        </div>
      )}
    </div>
  );
}
