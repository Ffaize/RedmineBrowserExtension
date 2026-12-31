import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { StatusBadge } from './StatusBadge';
import type { Issue, TimeEntry } from '../types/redmine';
import { formatDM, formatDayShort } from '../lib/dates';
import { formatHours, round2 } from '../lib/format';
import { KIND_LABELS, absenceText, type Absence } from '../lib/absences';
import type { DaySummary, WeekSummary } from '../lib/stats';
import { Check, ChevronDown, Lock, Plus } from './icons';
import { cx } from './ui';
import { tr } from '../lib/i18n';
import { trx } from './trx';

interface Tip {
  entry: TimeEntry;
  x: number;
  /** Верх і низ сегмента у вікні */
  y: number;
  bottom: number;
  /** Сегмент клікабельний — у підказці «клік — змінити» */
  editable: boolean;
}

/** Затримка перед показом підказки, мс */
export const TIP_SHOW_DELAY = 500;
/** Затримка перед хованням: дає перейти на сусідній сегмент без мерехтіння, мс */
export const TIP_HIDE_DELAY = 120;
/** Проміжок між сегментами смуги дня, px (входить у ширину сегмента) */
export const SEGMENT_GAP = 2;
/** Відступ підказки від сегмента й від країв вікна, px */
const TIP_GAP = 8;

export function WeekCard({
  week, today, title, collapsed = false, issues, onDayClick, onEntryClick, onDayOk,
}: {
  week: WeekSummary;
  today: string;
  /** Замість дат, напр. «Цей тиждень» */
  title?: string;
  /** Спершу згорнуто в один рядок; клік по заголовку розгортає */
  collapsed?: boolean;
  /** Задачі для підказки: назва й статус */
  issues?: Map<number, Issue>;
  /** Клік по дню: відкритий — завжди, закритий — лише із записами (подивитись) */
  onDayClick?: (day: DaySummary) => void;
  /** Клік по сегменту запису у відкритому дні — змінити запис */
  onEntryClick?: (entry: TimeEntry) => void;
  /** Поставити / зняти «Це норм»: галочка в минулому дні з нестачею або з позначкою (і в закритому) */
  onDayOk?: (day: DaySummary) => void;
}): ReactElement {
  const [open, setOpen] = useState(!collapsed);
  const [tip, setTip] = useState<Tip | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const hover = (t: Tip | null): void => {
    window.clearTimeout(timer.current);
    // Підказка вже видима — між сегментами перемикаємось одразу
    if (t && tip) {
      setTip(t);
      return;
    }
    timer.current = window.setTimeout(() => setTip(t), t ? TIP_SHOW_DELAY : TIP_HIDE_DELAY);
  };

  const range = `${formatDM(week.from)} – ${formatDM(week.to)}`;
  const missing = round2(week.days.reduce((a, d) => a + (d.date < today ? d.missing : 0), 0));
  const closed = week.days.every((d) => d.closed);
  const head = (
    <>
      <span className="grow text-left font-semibold" title={range}>{title ?? range}</span>
      {collapsed && missing > 0 && (
        <span className="rounded-full bg-chip px-2 py-0.5 text-[12px] font-semibold text-muted">
          {closed ? tr('−{0} · закрито', formatHours(missing)) : `−${formatHours(missing)}`}
        </span>
      )}
      <span className="text-muted" title={tr('Залоговано / максимум за тиждень: усі робочі дні повністю, навіть якщо була відсутність')}>
        <b className="text-fg">{formatHours(week.total)}</b>{' '}{trx('/ {0} год', formatHours(week.max))}</span>
    </>
  );

  return (
    <div className="anim-rise shrink-0 rounded-2xl bg-card px-2 text-[13px]">
      {collapsed ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-11 w-full items-center gap-2 rounded-xl px-2 cursor-pointer">
          {head}
          <ChevronDown size={16} className={cx('shrink-0 text-muted transition-transform duration-300', open && 'rotate-180')} />
        </button>
      ) : <div className="flex items-baseline gap-2 px-2 pt-3 pb-1.5">{head}</div>}
      {open && (
        <div className={cx('flex flex-col gap-0.5 pb-2', collapsed && 'anim-expand')}>
          {week.days.map((d) => (
            <DayRow
              key={d.date} day={d} scale={week.scale} isToday={d.date === today}
              onHover={hover} onClick={onDayClick && (!d.closed || d.entries.length > 0) ? () => onDayClick(d) : undefined}
              onEntry={onEntryClick && !d.closed ? (e) => { window.clearTimeout(timer.current); setTip(null); onEntryClick(e); } : undefined}
              onOk={onDayOk && (d.ok || (d.missing > 0 && d.date < today)) ? () => onDayOk(d) : undefined}
            />
          ))}
        </div>
      )}
      {tip && (
        <EntryTooltip tip={tip} issue={tip.entry.issue ? issues?.get(tip.entry.issue.id) : undefined} />
      )}
    </div>
  );
}

function DayRow({
  day, scale, isToday, onHover, onClick, onEntry, onOk,
}: {
  day: DaySummary; scale: number; isToday: boolean; onHover: (t: Tip | null) => void; onClick?: () => void;
  onEntry?: (e: TimeEntry) => void; onOk?: () => void;
}): ReactElement {
  const zero = day.workday && day.hours === 0 && !day.ok;
  // Вихідний без логів — не нестача: спокійна лінія з галочкою замість смуги
  const rest = !day.workday && day.hours === 0;
  // Рядок без логів цілий день відсутнього: назва замість галочки
  const away = rest ? day.absences[0] : undefined;
  const absent = day.absences.map((a: Absence) => absenceText(a)).join(', ');
  const restText = away ? absent : tr('Вихідний');
  const normPct = day.norm > 0 ? Math.min(100, (day.norm / scale) * 100) : null;
  return (
    <div
      className={cx('group flex h-[30px] items-center gap-2.5 rounded-[9px] px-2 transition-colors duration-200', isToday && 'bg-accent-bg', onClick && 'cursor-pointer', onClick && !isToday && 'hover:bg-hover')}
      onClick={onClick}
      title={onClick ? (rest ? tr('{0} · можна залогувати', restText) : day.entries.length > 0 ? tr('Переглянути й змінити записи дня') : tr('Залогувати на цей день')) : rest ? restText : absent || undefined}
    >
      <span className={cx('w-[62px] shrink-0 text-[13px]', isToday ? 'font-bold text-fg' : 'text-muted', !day.workday && 'opacity-70')}>
        {isToday ? tr('сьогодні') : formatDayShort(day.date)}
      </span>
      {rest ? (
        <div className="relative flex h-2 grow items-center" data-testid="rest-day">
          <span className="h-px w-full bg-line" aria-hidden="true" />
          {away ? (
            <span className="absolute left-1/2 -translate-x-1/2 rounded-full bg-epic-bg px-2 text-[12px] leading-4 font-semibold text-epic">{tr(KIND_LABELS[away.kind])}</span>
          ) : (
            <span className="absolute left-1/2 flex h-4 w-4 -translate-x-1/2 items-center justify-center rounded-full bg-card text-muted ring-1 ring-line" aria-hidden="true">
              <Check size={9} />
            </span>
          )}
        </div>
      ) : (
        <div className="relative flex h-2 grow overflow-visible rounded-full bg-track">
          {/* Без flex-gap: проміжок між сегментами — прозорий padding усередині ширини запису,
              інакше кожен gap подовжує смугу на 2px і вона заходить за риску норми */}
          <div className="anim-bar flex h-full w-full">
            {day.entries.map((e, i) => (
              <span
                key={e.id}
                className={cx(
                  'h-full shrink-0 origin-center transition-[width,filter,transform] duration-300 first:rounded-l-full last:rounded-r-full hover:scale-y-[1.35] hover:brightness-125',
                  onEntry && 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent',
                )}
                style={{
                  width: `${(e.hours / scale) * 100}%`,
                  background: i % 2 === 0 ? 'var(--c-accent)' : 'var(--c-accent-2)',
                  ...(i < day.entries.length - 1 ? { paddingRight: SEGMENT_GAP, backgroundClip: 'content-box' } : {}),
                }}
                {...(onEntry ? {
                  role: 'button',
                  tabIndex: 0,
                  'aria-label': tr('Змінити запис: {0} год{1}', formatHours(e.hours), e.issue ? ` #${e.issue.id}` : ''),
                  onClick: (ev: MouseEvent) => { ev.stopPropagation(); onEntry(e); },
                  onKeyDown: (ev: KeyboardEvent) => { if (ev.key === 'Enter') { ev.stopPropagation(); onEntry(e); } },
                } : {})}
                onMouseEnter={(ev) => {
                  const r = ev.currentTarget.getBoundingClientRect();
                  onHover({ entry: e, x: r.left + r.width / 2, y: r.top, bottom: r.bottom, editable: Boolean(onEntry) });
                }}
                onMouseLeave={() => onHover(null)}
              />
            ))}
          </div>
          {normPct !== null && normPct < 100 && (
            <span className="absolute -top-0.5 h-3.5 w-px bg-muted/60" style={{ left: `${normPct}%` }} aria-hidden="true" />
          )}
        </div>
      )}
      <span className={cx('w-7 shrink-0 text-right font-semibold tabular-nums', rest ? 'text-muted opacity-60' : zero && !isToday ? 'text-bad' : 'text-fg')}>
        {rest ? '—' : formatHours(day.hours)}
      </span>
      <span className="flex w-4 shrink-0 justify-center">
        {onOk ? (
          <OkButton day={day} onClick={onOk} />
        ) : day.ok ? (
          <span title={tr('Позначено «Це норм»')} className="text-good"><Check size={14} /></span>
        ) : day.norm > 0 && day.hours >= day.norm ? (
          <span title={tr('Норму виконано')} className="text-good"><Check size={14} /></span>
        ) : day.closed && day.missing > 0 ? (
          <span title={tr('День закрито · не вистачає {0} год', formatHours(day.missing))} className="text-muted"><Lock size={13} /></span>
        ) : onClick && !day.closed ? (
          <span className={isToday ? 'text-accent' : 'text-muted opacity-0 transition-opacity duration-200 group-hover:opacity-100'} aria-hidden="true"><Plus size={13} /></span>
        ) : null}
      </span>
    </div>
  );
}

/** Галочка «Це норм» у рядку дня. Закритий день лишається із замком, галочка з’являється при наведенні. */
function OkButton({ day, onClick }: { day: DaySummary; onClick: () => void }): ReactElement {
  const locked = day.closed && !day.ok;
  return (
    <button
      type="button" aria-pressed={day.ok} aria-label={tr('«Це норм» за {0}', formatDayShort(day.date))}
      title={day.ok ? tr('Зняти позначку «Це норм»')
        : locked ? tr('День закрито · не вистачає {0} год · клік — «Це норм»', formatHours(day.missing))
          : tr('Не вистачає {0} год · клік — «Це норм»', formatHours(day.missing))}
      onClick={(ev) => { ev.stopPropagation(); onClick(); }}
      className={cx(
        'press group/ok flex h-5 w-5 shrink-0 items-center justify-center rounded-full hover:bg-good-bg cursor-pointer',
        !day.ok && !locked && 'ring-1 ring-line ring-inset',
      )}
    >
      <span className={day.ok ? 'text-good' : 'text-muted group-hover/ok:text-good'}>
        {locked && <Lock size={13} className="group-hover/ok:hidden group-focus-visible/ok:hidden" />}
        <Check size={day.ok ? 14 : 11} className={cx(locked && 'hidden group-hover/ok:block group-focus-visible/ok:block')} />
      </span>
    </button>
  );
}

function EntryTooltip({ tip, issue }: { tip: Tip; issue?: Issue }): ReactElement {
  const e = tip.entry;
  const width = 240;
  const left = Math.max(TIP_GAP, Math.min(window.innerWidth - width - TIP_GAP, tip.x - width / 2));
  const ref = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(false);
  // Над сегментом не вміщується (рядок біля верху вікна) — показуємо під ним
  useLayoutEffect(() => {
    // ref заповнений: вузол рендериться завжди
    setBelow((ref.current as HTMLDivElement).offsetHeight + 2 * TIP_GAP > tip.y);
  }, [tip]);
  // Портал у body: анімація картки (.anim-rise) створює власний контекст — `fixed` рахувався б
  // від картки, а не від вікна, і наступні картки перекривали б підказку
  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      className="pointer-events-none fixed z-50 transition-[left,top] duration-200 ease-out"
      style={{ left, width, ...(below ? { top: tip.bottom + TIP_GAP } : { top: tip.y - TIP_GAP, transform: 'translateY(-100%)' }) }}
    >
      <div className="anim-tip rounded-xl bg-elevated px-3.5 py-2.5 text-[12px] leading-snug [overflow-wrap:anywhere] text-fg shadow-xl ring-1 ring-line">
        <div className="font-semibold">{trx('{0} год', formatHours(e.hours))}{' '}<span className="font-normal text-muted">· {e.activity.name}</span></div>
        {e.comments && <div className="mt-1">{e.comments}</div>}
        <div className="mt-1.5 text-muted">
          {e.issue ? `#${e.issue.id}${issue ? ` ${issue.subject}` : ''} · ` : ''}{e.project.name}
        </div>
        {issue && <div className="mt-1.5"><StatusBadge name={issue.status.name} /></div>}
        {tip.editable && <div className="mt-1.5 text-[12px] text-muted">{tr('Клік — змінити або видалити')}</div>}
      </div>
    </div>,
    document.body,
  );
}
