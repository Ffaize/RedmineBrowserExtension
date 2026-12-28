import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Inbox, Plus, Users } from '../../components/icons';
import { EmptyState, SkeletonRows } from '../../components/States';
import { WeekCard } from '../../components/WeekCard';
import { Button, IconButton, cx } from '../../components/ui';
import { getIssuesByIds } from '../../lib/data';
import { absenceText, absencesOn, isActiveDay, normFor } from '../../lib/absences';
import { addMonths, monthEnd, monthKey, monthStart, monthTitle, todayISO } from '../../lib/dates';
import { formatHours, formatSigned } from '../../lib/format';
import { statsConfig } from '../../lib/notifications';
import { hoursByDay, monthWeeks, periodKpis } from '../../lib/stats';
import { PopupHeader } from './Header';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

export default function Overview({ ctx }: { ctx: PopupCtx }): ReactElement {
  const { settings: s, okMarks, absences, recent, monthEntries, month } = ctx;
  const now = new Date();
  const today = todayISO(now);
  const cfg = statsConfig(s, absences);

  const byDay = useMemo(() => hoursByDay(recent ?? []), [recent]);
  const todayHours = byDay.get(today) ?? 0;

  const weeks = useMemo(
    () => (monthEntries ? monthWeeks(monthEntries, month, today, cfg, okMarks, now) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [monthEntries, month, today, okMarks, absences, s],
  );
  const kpi = useMemo(
    () => (monthEntries ? periodKpis(monthEntries, monthStart(month), monthEnd(month), today, cfg, okMarks) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [monthEntries, month, today, okMarks, absences, s],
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
  const workday = isActiveDay(today, cfg);
  const norm = normFor(today, cfg);
  const pct = norm > 0 ? Math.min(100, (todayHours / norm) * 100) : 0;
  const away = absencesOn(today, absences);

  return (
    <>
      <PopupHeader ctx={ctx} tab="time" />

      <div className="scroll-thin flex grow flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-3">
        {/* Сьогодні */}
        <div className="anim-rise rounded-2xl bg-card px-4 py-3.5">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[34px] font-bold leading-none tracking-[-0.02em] tabular-nums">{formatHours(todayHours)}</span>
            <span className="text-[15px] text-muted">{trx('/ {0} год сьогодні', formatHours(norm))}</span>
          </div>
          {workday && (
            <>
              <div className="mt-3 h-2 rounded-full bg-track" aria-hidden="true">
                <div
                  className={cx('anim-bar h-full rounded-full transition-[width,background-color] duration-700 ease-out', todayHours >= norm ? 'bg-good' : 'bg-accent')}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="mt-2 text-[12px] text-muted">
                {todayHours >= norm
                  ? <span className="text-good">{tr('Норму на сьогодні виконано ✓')}</span>
                  : tr('Ще {0} год до норми', formatHours(norm - todayHours))}
              </div>
            </>
          )}
          {away.map((a) => (
            <button key={a.id} type="button" title={tr('Відкрити в календарі')} onClick={() => ctx.go.calendar(today)} className="mt-1.5 block max-w-full truncate text-left text-[12px] text-accent hover:underline cursor-pointer">{absenceText(a)}</button>
          ))}
        </div>

        {/* Місяць */}
        <div className="flex items-center gap-1">
          <IconButton label={tr('Попередній місяць')} onClick={() => ctx.setMonth(addMonths(month, -1))}><ChevronLeft /></IconButton>
          <span className="text-[14px] font-semibold">{monthTitle(month)}</span>
          <IconButton label={tr('Наступний місяць')} disabled={isCurrentMonth} className="disabled:opacity-30" onClick={() => ctx.setMonth(addMonths(month, 1))}>
            <ChevronRight />
          </IconButton>
          <IconButton label={tr('Календар')} onClick={() => ctx.go.calendar()}><Calendar size={16} /></IconButton>
          <span className="grow" />
          {kpi && (
            <span className="text-[13px] text-muted" title={tr('Залоговано / норма до сьогодні · норма за весь місяць')}>
              <b className="text-fg">{formatHours(kpi.total)}</b>{' '}{trx('/ {0} · {1} год', formatHours(kpi.fullNorm), formatHours(kpi.periodNorm))}</span>
          )}
          {kpi && kpi.total < kpi.fullNorm && (
            <span className="text-[13px] font-semibold text-bad" title={tr('Втрачено цього місяця: повна норма до сьогодні мінус залоговане')}>
              {formatSigned(kpi.total - kpi.fullNorm)}</span>
          )}
        </div>

        {!weeks ? (
          <div className="rounded-2xl bg-card p-4"><SkeletonRows rows={5} /></div>
        ) : weeks.length === 0 ? (
          <div className="rounded-2xl bg-card"><EmptyState icon={<Calendar size={20} />} title={tr('Цей місяць ще не почався')} text={tr('Перший робочий день ще попереду — повернись трохи згодом.')} /></div>
        ) : (
          weeks.map((w, i) => (
            <WeekCard
              key={w.from} week={w} today={today} issueTitles={titles} issueStatuses={statuses} style={{ animationDelay: `${i * 50}ms` }}
              // День із записами — екран дня (перегляд, масові зміни); порожній — одразу логування
              onDayClick={(d) => (d.entries.length > 0 ? ctx.go.day(d.date) : ctx.go.pick(d.date))} onEntryClick={(e) => ctx.go.edit(e)}
              onDayCopy={(d) => ctx.go.daily(d.date)}
            />
          ))
        )}
        {weeks && monthEntries && monthEntries.length === 0 && !isCurrentMonth && (
          <EmptyState icon={<Inbox size={20} />} title={tr('За цей місяць записів немає')} text={tr('Тут нічого не залоговано.')} className="py-3" />
        )}
      </div>

      {/* Дії */}
      <div className="flex shrink-0 gap-2 bg-gradient-to-t from-bg from-60% to-transparent px-4 pt-2 pb-3.5">
        <Button size="lg" className="flex-1" onClick={ctx.go.meetings}><Users size={16} />{tr('Мітинги')}</Button>
        <Button size="lg" variant="primary" className="flex-[1.4]" onClick={() => ctx.go.pick()}><Plus size={16} />{tr('Залогувати')}</Button>
      </div>
    </>
  );
}
