import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { DayRing } from '../../components/DayRing';
import { Flame, Palm, Plus, Users } from '../../components/icons';
import { SkeletonRows } from '../../components/States';
import { WeekCard } from '../../components/WeekCard';
import { Button, cx } from '../../components/ui';
import { KIND_LABELS, absenceText, absencesOn, isActiveDay, normFor } from '../../lib/absences';
import { getIssuesByIds } from '../../lib/data';
import { addMonths, formatDM, monthEnd, monthKey, monthStart, todayISO } from '../../lib/dates';
import { daysWord, formatHours, round2 } from '../../lib/format';
import { tr } from '../../lib/i18n';
import { statsConfig } from '../../lib/notifications';
import { missingFields } from '../../lib/quickTasks';
import { hoursByDay, monthWeeks, periodKpis, streak } from '../../lib/stats';
import type { Issue, TimeEntry } from '../../types/redmine';
import { trx } from '../../components/trx';
import { PopupHeader } from './Header';
import { QUICK, QuickMeeting } from './QuickMeeting';
import { entriesOn, useOkToggle } from './parts';
import type { PopupCtx } from './types';
import { useAlerts } from './useAlerts';
import { useMeetings } from './useMeetings';

/** Скільки мітингів показувати у «Швидко залогувати» — решта на екрані мітингів */
const QUICK_MEETINGS = 2;

/** «Сьогодні»: скільки ще залогувати, логування в один клік і поточний тиждень. */
export default function Overview({ ctx }: { ctx: PopupCtx }): ReactElement {
  const { settings: s, okMarks, absences, recent, month } = ctx;
  const now = new Date();
  const today = todayISO(now);
  const thisMonth = monthKey(today);
  // Після календаря обраним міг лишитись інший місяць — чекаємо поточного
  const monthEntries = month === thisMonth ? ctx.monthEntries : null;
  const toggleOk = useOkToggle(ctx);
  const { alerts, markOk } = useAlerts(ctx);
  const cfg = statsConfig(s, absences);

  const todayEntries = entriesOn(ctx, today);
  const hours = round2(todayEntries.reduce((a, e) => a + e.hours, 0));
  const norm = normFor(today, cfg);
  const todayOk = Boolean(okMarks[today]);
  const active = isActiveDay(today, cfg);
  const done = active && (hours >= norm || todayOk);
  const away = absencesOn(today, absences);

  const weeks = useMemo(() => {
    if (!monthEntries) return null;
    const list = monthWeeks(monthEntries, thisMonth, today, cfg, okMarks, now);
    // Початок місяця: минулий тиждень — ще в попередньому місяці
    const before = !recent || list.some((w) => w.to < today) ? [] : monthWeeks(recent, addMonths(thisMonth, -1), today, cfg, okMarks, now).slice(0, 1);
    return [...list, ...before];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthEntries, recent, today, okMarks, absences, s]);
  const week = weeks?.find((w) => w.from <= today && w.to >= today);
  const kpi = monthEntries && periodKpis(monthEntries, monthStart(thisMonth), monthEnd(thisMonth), today, cfg, okMarks);
  const days = useMemo(
    () => streak(hoursByDay(recent ?? []), today, statsConfig(s, absences), okMarks),
    [recent, today, s, absences, okMarks],
  );

  const { rows, busy, log } = useMeetings(ctx, today);
  const meetings = rows.filter((r) => r.logged === undefined && r.state === 'ready' && missingFields(r.task).length === 0).slice(0, QUICK_MEETINGS);
  // Остання задача, на яку логував (мітинги — окремими кнопками)
  const meetingIds = rows.map((r) => r.issue?.id);
  const lastId = [...(recent ?? [])]
    .sort((a, b) => b.spent_on.localeCompare(a.spent_on) || b.id - a.id)
    .find((e) => e.issue && !meetingIds.includes(e.issue.id))?.issue?.id;

  const [issues, setIssues] = useState<Map<number, Issue>>(new Map());
  const ids = [...new Set([lastId, ...(weeks ?? []).flatMap((w) => w.days).flatMap((d) => d.entries).map((e) => e.issue?.id)])]
    .filter((id): id is number => id !== undefined).slice(0, 100).join(',');
  useEffect(() => {
    if (ids === '') return;
    getIssuesByIds(s, ids.split(',').map(Number)).then((list) => setIssues(new Map(list.map((i) => [i.id, i])))).catch(() => undefined);
  }, [ids, s]);
  const last = lastId === undefined ? undefined : issues.get(lastId);

  const critical = alerts.find((a) => a.level === 'critical');
  const off = !active;
  const title = off ? (away[0] ? tr(KIND_LABELS[away[0].kind]) : tr('Вихідний'))
    : hours >= norm ? tr('Готово на сьогодні')
      : todayOk ? tr('На сьогодні досить') : tr('Ще {0} год', formatHours(round2(norm - hours)));

  return (
    <>
      <PopupHeader ctx={ctx} tab="time" />

      <div className="scroll-thin flex grow flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-3">
        {critical && (
          <div role="alert" className="anim-expand shrink-0 rounded-2xl bg-bad-bg py-2.5 pr-2.5 pl-3.5 text-[13px]">
            <div className="text-[14px] font-bold text-bad">{critical.strong}</div>
            <div className="mt-1 flex items-center gap-1.5">
              <span className="min-w-0 grow leading-snug first-letter:uppercase">{critical.text}</span>
              <Button size="sm" variant="ghost" className="shrink-0" onClick={() => void markOk(critical, tr('Це норм'))}>{tr('Це норм')}</Button>
              <button
                type="button" onClick={() => ctx.go.pick((critical.days[0] as { date: string }).date /* алерт без днів не створюється */)}
                className="press h-8 shrink-0 rounded-[11px] bg-bad px-3 font-semibold text-bg hover:brightness-105 cursor-pointer"
              >
                {tr('Дозалогувати')}
              </button>
            </div>
          </div>
        )}

        {/* Сьогодні */}
        <section aria-label={tr('Сьогодні')} className="anim-rise flex shrink-0 items-center gap-[18px] rounded-2xl bg-card p-4">
          <DayRing
            full={s.normHours} parts={todayEntries.map((e) => e.hours)} away={away.length > 0 ? round2(s.normHours - norm) : 0} done={done}
            label={tr('Сьогодні залоговано {0} з {1} год', formatHours(hours), formatHours(norm))}
          >
            <span className="text-[40px] leading-none font-bold tracking-[-0.03em] tabular-nums">{formatHours(hours)}</span>
            <span className="text-[13px] text-muted">{tr('з {0} год', formatHours(norm))}</span>
          </DayRing>
          <div className="flex min-w-0 grow flex-col gap-[11px]">
            <div>
              <div className={cx('text-[20px] leading-tight font-bold tracking-[-0.015em]', done && 'text-good')}>{title}</div>
              {away.length > 0 ? away.map((a) => (
                <button
                  key={a.id} type="button" title={tr('Відкрити в календарі')} onClick={() => ctx.go.calendar(today)}
                  className="mt-0.5 flex max-w-full items-center gap-1.5 text-left text-[12px] font-semibold text-epic hover:underline cursor-pointer"
                >
                  <Palm size={14} className="shrink-0" /><span className="truncate">{absenceText(a)}</span>
                </button>
              )) : <SprintLine ctx={ctx} days={days} />}
            </div>
            <Stat name={tr('Тиждень')} value={week?.total ?? 0} max={week?.max ?? 0} hint={tr('Залоговано / максимум за тиждень: усі робочі дні повністю, навіть якщо була відсутність')} />
            <Stat name={tr('Місяць')} value={kpi?.total ?? 0} max={kpi?.periodNorm ?? 0} hint={tr('Залоговано / норма за весь місяць')} />
          </div>
        </section>

        {(meetings.length > 0 || last) && (
          <section aria-label={tr('Швидко залогувати')} className="flex shrink-0 flex-col gap-1.5">
            <h2 className="px-1 text-[12px] font-semibold text-muted">{tr('Швидко залогувати')}</h2>
            <div className="flex gap-[7px]">
              {meetings.map((r) => <QuickMeeting key={r.task.id} row={r} busy={busy} onLog={log} />)}
              {last && (
                <button type="button" onClick={() => ctx.go.details(last)} title={`#${last.id} ${last.subject}`} className={cx(QUICK, 'min-w-0 flex-1')}>
                  <Plus size={14} className="shrink-0 text-accent" /><span className="truncate">{last.subject}</span>
                </button>
              )}
            </div>
          </section>
        )}

        {!weeks ? (
          <div className="rounded-2xl bg-card p-4"><SkeletonRows rows={5} /></div>
        ) : weeks.map((w) => (
          <WeekCard
            key={w.from} week={w} today={today} issues={issues} title={w === week ? tr('Цей тиждень') : undefined} collapsed={w !== week}
            // День із записами — екран дня (перегляд, масові зміни); порожній — одразу логування
            onDayClick={(d) => (d.entries.length > 0 ? ctx.go.day(d.date) : ctx.go.pick(d.date))}
            onEntryClick={(e: TimeEntry) => ctx.go.edit(e)} onDayOk={(d) => void toggleOk(d.date)}
          />
        ))}
      </div>

      {/* Дії */}
      <div className="flex shrink-0 gap-2 bg-bg px-4 pt-2.5 pb-3.5">
        <Button size="lg" className="flex-1" onClick={() => ctx.go.meetings()}><Users size={17} />{tr('Мітинги')}</Button>
        <Button size="lg" variant="primary" className="flex-[1.7]" onClick={() => ctx.go.pick()}><Plus size={18} />{tr('Залогувати')}</Button>
      </div>
    </>
  );
}

/** Спринт, версія, день спринту і стрік одним рядком. */
function SprintLine({ ctx, days }: { ctx: PopupCtx; days: number }): ReactElement {
  const sp = ctx.sprint;
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[12px] text-muted">
      {sp && (
        <>
          <span title={tr('Спринт {0}{1} · день {2} з {3}{4}', sp.sprint.number, sp.version ? tr(' · версія {0}', sp.version.name) : '', sp.workdayIndex, sp.workdayTotal, sp.release ? tr(' · реліз {0}', formatDM(sp.release)) : '')}>
            S{sp.sprint.number}{sp.version ? ` · ${sp.version.name}` : ''}
          </span>
          <span>{tr('день {0} з {1}', sp.workdayIndex, sp.workdayTotal)}</span>
        </>
      )}
      {days > 0 && (
        <span className="flex items-center gap-0.5" title={tr('Стрік: {0} робочих днів з нормою', days)}>
          <Flame size={13} className="text-warn" />{days} {daysWord(days)}
        </span>
      )}
    </div>
  );
}

function Stat({ name, value, max, hint }: { name: string; value: number; max: number; hint: string }): ReactElement {
  return (
    <div title={hint}>
      <div className="flex items-baseline gap-1.5">
        <span className="grow text-[12px] text-muted">{name}</span>
        <span className="text-[13px] text-muted tabular-nums">{trx('{0} / {1}', <b key="v" className="text-fg">{formatHours(value)}</b>, formatHours(max))}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-track" aria-hidden="true">
        <div className="anim-bar h-full rounded-full bg-accent transition-[width] duration-700 ease-out" style={{ width: `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%` }} />
      </div>
    </div>
  );
}
