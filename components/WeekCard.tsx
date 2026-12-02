import { useState, type ReactElement } from 'react';
import type { TimeEntry } from '../types/redmine';
import { formatDM, formatDayShort } from '../lib/dates';
import { formatHours } from '../lib/format';
import type { DaySummary, WeekSummary } from '../lib/stats';
import { Check, Lock } from './icons';
import { cx } from './ui';

interface Tip {
  entry: TimeEntry;
  x: number;
  y: number;
}

export function WeekCard({
  week, today, issueTitles, onDayClick,
}: {
  week: WeekSummary;
  today: string;
  issueTitles?: Map<number, string>;
  onDayClick?: (day: DaySummary) => void;
}): ReactElement {
  const [tip, setTip] = useState<Tip | null>(null);
  return (
    <div className="rounded-xl bg-card px-3.5 py-3">
      <div className="mb-2 flex items-baseline gap-2 text-[13px]">
        <span className="font-semibold">{formatDM(week.from)} – {formatDM(week.to)}</span>
        <span className="grow" />
        <span className="text-muted">
          <b className="text-fg">{formatHours(week.total)}</b> / {formatHours(week.norm)} год
        </span>
      </div>
      <div className="flex flex-col gap-1">
        {week.days.map((d) => (
          <DayRow
            key={d.date} day={d} scale={week.scale} isToday={d.date === today}
            onHover={setTip} onClick={onDayClick && !d.closed ? () => onDayClick(d) : undefined}
          />
        ))}
      </div>
      {tip && <EntryTooltip tip={tip} title={tip.entry.issue ? issueTitles?.get(tip.entry.issue.id) : undefined} />}
    </div>
  );
}

function DayRow({
  day, scale, isToday, onHover, onClick,
}: {
  day: DaySummary; scale: number; isToday: boolean; onHover: (t: Tip | null) => void; onClick?: () => void;
}): ReactElement {
  const zero = day.workday && day.hours === 0 && !day.ok;
  const normPct = day.norm > 0 ? Math.min(100, (day.norm / scale) * 100) : null;
  return (
    <div
      className={cx('group flex h-7 items-center gap-2.5 rounded-md px-1 -mx-1', onClick && 'cursor-pointer hover:bg-hover')}
      onClick={onClick}
      title={onClick ? 'Залогувати на цей день' : undefined}
    >
      <span className={cx('w-[54px] shrink-0 text-[12px]', isToday ? 'font-semibold text-fg' : 'text-muted', !day.workday && 'opacity-70')}>
        {isToday ? 'сьогодні' : formatDayShort(day.date)}
      </span>
      <span className={cx('w-8 shrink-0 text-right text-[13px] font-semibold tabular-nums', zero && !isToday ? 'text-bad' : 'text-fg')}>
        {formatHours(day.hours)}
      </span>
      <div className="relative flex h-2.5 grow gap-[2px] overflow-visible rounded-full bg-track">
        {day.entries.map((e, i) => (
          <span
            key={e.id}
            className="h-full first:rounded-l-full last:rounded-r-full hover:brightness-125"
            style={{
              width: `${(e.hours / scale) * 100}%`,
              background: i % 2 === 0 ? 'var(--c-accent)' : 'var(--c-accent-2)',
            }}
            onMouseEnter={(ev) => {
              const r = ev.currentTarget.getBoundingClientRect();
              onHover({ entry: e, x: r.left + r.width / 2, y: r.top });
            }}
            onMouseLeave={() => onHover(null)}
          />
        ))}
        {normPct !== null && normPct < 100 && (
          <span className="absolute -top-0.5 h-3.5 w-px bg-muted/60" style={{ left: `${normPct}%` }} aria-hidden="true" />
        )}
      </div>
      <span className="flex w-4 shrink-0 justify-center">
        {day.ok ? (
          <span title="Позначено «Це норм»" className="text-good"><Check size={14} /></span>
        ) : day.closed && day.missing > 0 ? (
          <span title={`День закрито · не вистачає ${formatHours(day.missing)} год`} className="text-muted"><Lock size={13} /></span>
        ) : null}
      </span>
    </div>
  );
}

function EntryTooltip({ tip, title }: { tip: Tip; title?: string }): ReactElement {
  const e = tip.entry;
  const width = 240;
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, tip.x - width / 2));
  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 rounded-lg bg-fg px-3 py-2 text-[12px] text-bg shadow-lg"
      style={{ left, top: tip.y - 8, width, transform: 'translateY(-100%)' }}
    >
      <div className="font-semibold">{formatHours(e.hours)} год · {e.activity.name}</div>
      {e.comments && <div className="mt-0.5 opacity-90">{e.comments}</div>}
      <div className="mt-1 opacity-70">
        {e.issue ? `#${e.issue.id}${title ? ` ${title}` : ''} · ` : ''}{e.project.name}
      </div>
    </div>
  );
}
