import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { browser } from 'wxt/browser';
import { Chart, ChevronLeft, ChevronRight, Copy, Dots, Gear, Plus, Refresh, Users } from '../../components/icons';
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
  useEffect(() => {
    if (!monthEntries) return;
    const ids = [...new Set(monthEntries.flatMap((e) => (e.issue ? [e.issue.id] : [])))].slice(0, 100);
    getIssuesByIds(s, ids)
      .then((list) => setTitles(new Map(list.map((i) => [i.id, i.subject]))))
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
      <div className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-1">
        <span className="text-[15px] font-bold">Time Stats</span>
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
        <IconButton label="Дашборд" onClick={() => void browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') })}>
          <Chart size={17} />
        </IconButton>
        <MoreMenu ctx={ctx} />
      </div>

      <div className="scroll-thin flex grow flex-col gap-3 overflow-y-auto px-4 pb-3">
        {/* Сьогодні */}
        <div className="pt-1">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[34px] font-bold leading-none tabular-nums">{formatHours(todayHours)}</span>
            <span className="text-[16px] text-muted">/ {formatHours(workday ? s.normHours : 0)} год сьогодні</span>
          </div>
          {workday && (
            <div className="mt-2 h-1.5 rounded-full bg-track" aria-hidden="true">
              <div
                className={cx('h-full rounded-full transition-[width]', todayHours >= s.normHours ? 'bg-good' : 'bg-accent')}
                style={{ width: `${pct}%` }}
              />
            </div>
          )}
        </div>

        {alerts.length > 0 && (
          <AlertLine alerts={alerts} reasons={s.alerts.okReasons} onAdd={(d) => ctx.go.pick(d)} onOk={markOk} />
        )}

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
          <div className="rounded-xl bg-card p-4"><SkeletonRows rows={5} /></div>
        ) : weeks.length === 0 ? (
          <div className="rounded-xl bg-card p-6 text-center text-[13px] text-muted">Цей місяць ще не почався</div>
        ) : (
          weeks.map((w) => (
            <WeekCard
              key={w.from} week={w} today={today} issueTitles={titles}
              onDayClick={(d) => ctx.go.pick(d.date)}
            />
          ))
        )}
        {weeks && monthEntries && monthEntries.length === 0 && !isCurrentMonth && (
          <div className="text-center text-[12px] text-muted">За цей місяць записів немає</div>
        )}
      </div>

      {/* Дії */}
      <div className="flex shrink-0 gap-2 border-t border-line px-4 py-3">
        <Button className="flex-1" onClick={ctx.go.meetings}><Users size={16} />Мітинги</Button>
        <Button variant="primary" className="flex-[1.4]" onClick={() => ctx.go.pick()}><Plus size={16} />Залогувати</Button>
      </div>
    </>
  );
}

const TONE: Record<Alert['level'], string> = {
  critical: 'bg-bad-bg text-bad',
  urgent: 'bg-urgent-bg text-urgent',
  warning: 'bg-warn-bg text-warn',
};

function AlertLine({
  alerts, reasons, onAdd, onOk,
}: {
  alerts: Alert[]; reasons: string[]; onAdd: (date: string) => void; onOk: (a: Alert, reason: string) => Promise<void>;
}): ReactElement {
  const [showAll, setShowAll] = useState(false);
  const [askFor, setAskFor] = useState<number | null>(null);
  const list = showAll ? alerts : alerts.slice(0, 1);
  return (
    <div className="flex flex-col gap-1.5">
      {list.map((a, i) => (
        <div key={`${a.kind}-${a.days[0]?.date}`} className={cx('rounded-[10px] px-3 py-2 text-[13px]', TONE[a.level])}>
          {askFor === i ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-fg">Причина:</span>
              {reasons.map((r) => (
                <button
                  key={r} type="button"
                  className="h-7 rounded-lg bg-card px-2.5 text-[12px] font-semibold text-fg hover:bg-hover cursor-pointer"
                  onClick={() => { setAskFor(null); void onOk(a, r); }}
                >
                  {r}
                </button>
              ))}
              <button type="button" className="ml-auto text-[12px] text-muted cursor-pointer" onClick={() => setAskFor(null)}>Скасувати</button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="min-w-0 grow leading-snug">
                <b>{a.strong}</b>
                <span className="text-fg/80"> · {a.text}</span>
              </span>
              <button type="button" className="shrink-0 font-semibold underline-offset-2 hover:underline cursor-pointer" onClick={() => onAdd((a.days[0] as DayGap).date)}>
                Додати
              </button>
              <button type="button" className="shrink-0 text-fg/70 hover:text-fg cursor-pointer" onClick={() => setAskFor(i)}>
                Це норм
              </button>
            </div>
          )}
        </div>
      ))}
      {alerts.length > 1 && (
        <button type="button" className="self-start text-[12px] text-muted hover:text-fg cursor-pointer" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Згорнути' : `+${alerts.length - 1} ще`}
        </button>
      )}
    </div>
  );
}

function MoreMenu({ ctx }: { ctx: PopupCtx }): ReactElement {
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
  const item = 'flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-hover cursor-pointer';
  return (
    <div ref={ref} className="relative">
      <IconButton label="Ще" aria-expanded={open} onClick={() => setOpen(!open)}><Dots size={18} /></IconButton>
      {open && (
        <div role="menu" className="absolute right-0 top-9 z-40 w-[220px] overflow-hidden rounded-xl bg-card py-1 shadow-xl ring-1 ring-line">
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
