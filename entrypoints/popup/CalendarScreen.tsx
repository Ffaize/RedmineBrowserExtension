import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, ListTodo, Lock, Plus, Trash } from '../../components/icons';
import { useToast } from '../../components/Toast';
import { Button, IconButton, TextInput, cx } from '../../components/ui';
import {
  ABSENCE_KINDS, ABSENCE_PARTS, KIND_LABELS, KIND_SHORT, MAX_ABSENCE_DAYS, PART_LABELS, absenceText, absencesOn, isActiveDay, isDayOff,
  isValidAbsence, normFor, type Absence, type AbsenceKind,
} from '../../lib/absences';
import { getEntries } from '../../lib/data';
import {
  addMonths, eachDay, endOfWeek, formatDayHuman, isWorkday, minDate, monthEnd, monthKey, monthStart, monthTitle,
  startOfWeek, todayISO, weekdayLabels, type ISODate, type MonthKey,
} from '../../lib/dates';
import { formatHours } from '../../lib/format';
import { tr } from '../../lib/i18n';
import { sendMessage } from '../../lib/messages';
import { statsConfig } from '../../lib/notifications';
import { errorMessage } from '../../lib/redmine';
import { canLog } from '../../lib/rules';
import { hoursByDay, periodKpis } from '../../lib/stats';
import { removeAbsence, saveAbsence } from '../../lib/storage';
import type { TimeEntry } from '../../types/redmine';
import { ScreenHeader } from './parts';
import type { PopupCtx } from './types';

const KIND_COLOR: Record<AbsenceKind, string> = {
  vacation: 'bg-accent-bg text-accent',
  sick: 'bg-urgent-bg text-urgent',
  dayoff: 'bg-epic-bg text-epic',
  holiday: 'bg-good-bg text-good',
  other: 'bg-chip text-muted',
};

/** Записи місяця; `month` — щоб не показати години попереднього місяця, поки вантажиться новий. */
interface Loaded {
  month: MonthKey;
  entries: TimeEntry[];
}

/** Календар: години по днях, відпустки й відсутності (і наперед). Відсутність зменшує норму дня. */
export default function CalendarScreen({ ctx, date }: { ctx: PopupCtx; date?: ISODate }): ReactElement {
  const { settings: s, okMarks, absences } = ctx;
  const toast = useToast();
  const now = new Date();
  const today = todayISO(now);
  const cfg = statsConfig(s, absences);

  const [month, setMonth] = useState<MonthKey>(date ? monthKey(date) : ctx.month);
  const [selected, setSelected] = useState<ISODate | null>(date ?? (ctx.month === monthKey(today) ? today : null));
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Absence | null>(null);

  useEffect(() => {
    let alive = true;
    setError(null);
    // Майбутній місяць — записів ще немає, запит не потрібен
    const request = monthStart(month) > today
      ? Promise.resolve([])
      : getEntries(s, monthStart(month), minDate(monthEnd(month), today));
    request
      .then((entries) => { if (alive) setLoaded({ month, entries }); })
      .catch((e: unknown) => { if (alive) setError(errorMessage(e)); });
    return () => { alive = false; };
  }, [s, month, today, ctx.monthEntries]); // monthEntries змінюється після оновлення даних — перечитуємо кеш

  const entries = loaded?.month === month ? loaded.entries : null;
  const byDay = useMemo(() => hoursByDay(entries ?? []), [entries]);
  const kpi = periodKpis(entries ?? [], monthStart(month), monthEnd(month), today, cfg, okMarks);
  const days = eachDay(startOfWeek(monthStart(month)), endOfWeek(monthEnd(month)));

  const show = (m: MonthKey, day: ISODate | null): void => {
    setMonth(m);
    setSelected(day);
    setDraft(null);
  };

  const save = async (a: Absence): Promise<void> => {
    await saveAbsence({ ...a, note: a.note.trim() });
    setDraft(null);
    await sendMessage({ type: 'refreshBadge' });
    toast({ text: tr('Збережено: {0}', absenceText({ ...a, note: '' })), duration: 2500 });
  };

  const remove = async (a: Absence): Promise<void> => {
    await removeAbsence(a.id);
    setDraft(null);
    await sendMessage({ type: 'refreshBadge' });
    toast({
      text: tr('Видалено: {0}', absenceText({ ...a, note: '' })),
      duration: s.form.undoSeconds * 1000,
      undo: async () => {
        await saveAbsence(a);
        await sendMessage({ type: 'refreshBadge' });
      },
    });
  };

  const openDay = (d: ISODate): void => {
    // Екран дня бере записи обраного в огляді місяця
    ctx.setMonth(monthKey(d));
    if (byDay.has(d)) ctx.go.day(d);
    else ctx.go.pick(d, true);
  };

  return (
    <>
      <ScreenHeader
        title={tr('Календар')}
        sub={tr('Залоговано {0} год · норма місяця {1} год', entries ? formatHours(kpi.total) : '…', formatHours(kpi.periodNorm))}
        onBack={ctx.go.overview}
      />
      <div className="scroll-thin flex grow flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-4">
        <div className="rounded-2xl bg-card px-3 pt-2 pb-3">
          <div className="mb-1 flex items-center gap-1">
            <span className="grow pl-1.5 text-[14px] font-semibold">{monthTitle(month)}</span>
            {month !== monthKey(today) && (
              <Button size="sm" variant="ghost" onClick={() => show(monthKey(today), today)}>{tr('Сьогодні')}</Button>
            )}
            <IconButton label={tr('Попередній місяць')} onClick={() => show(addMonths(month, -1), null)}><ChevronLeft /></IconButton>
            <IconButton label={tr('Наступний місяць')} onClick={() => show(addMonths(month, 1), null)}><ChevronRight /></IconButton>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {weekdayLabels().map((l) => <span key={l} className="pb-1 text-[11px] font-semibold text-muted">{l}</span>)}
            {days.map((d) => (
              monthKey(d) !== month ? (
                // Сусідній місяць: клік переходить туди
                <button key={d} type="button" aria-label={formatDayHuman(d)} onClick={() => show(monthKey(d), d)}
                  className="flex h-11 flex-col items-center rounded-xl pt-1 text-[13px] text-muted opacity-40 hover:bg-hover cursor-pointer">
                  {Number(d.slice(8, 10))}
                </button>
              ) : (
                <DayCell
                  key={d} date={d} today={today} selected={d === selected} hours={entries ? byDay.get(d) ?? 0 : null}
                  norm={normFor(d, cfg)} active={isActiveDay(d, cfg)} off={isDayOff(d, cfg)} ok={Boolean(okMarks[d])}
                  absences={isWorkday(d, s.workdays) ? absencesOn(d, absences) : []}
                  onClick={() => { setSelected(d); setDraft(null); }}
                />
              )
            ))}
          </div>
        </div>

        {error && <div role="alert" className="rounded-xl bg-bad-bg px-3.5 py-2.5 text-[13px] text-bad">{error}</div>}

        {!selected ? (
          <div className="py-2 text-center text-[13px] text-muted">{tr('Обери день, щоб побачити години або позначити відсутність')}</div>
        ) : draft ? (
          <AbsenceForm
            draft={draft} onChange={setDraft} onCancel={() => setDraft(null)} onSave={() => void save(draft)}
            normText={(a) => {
              const others = absences.filter((x) => x.id !== a.id);
              // Норму показуємо на першому робочому дні відсутності
              const day = eachDay(a.from, a.to).find((d) => isWorkday(d, s.workdays));
              if (!day) return tr('Це вихідні — норма й так 0');
              return tr('Норма дня: {0} → {1} год', formatHours(normFor(day, { ...cfg, absences: others })), formatHours(normFor(day, { ...cfg, absences: [...others, a] })));
            }}
          />
        ) : (
          <div className="anim-rise flex flex-col gap-2.5 rounded-2xl bg-card px-4 py-3.5" key={selected}>
            <div className="flex items-baseline gap-2">
              <span className="grow text-[14px] font-semibold">{formatDayHuman(selected)}</span>
              <span className="text-[13px] text-muted">
                {selected <= today && <b className="text-fg">{entries ? formatHours(byDay.get(selected) ?? 0) : '…'}</b>}
                {' '}{selected <= today ? tr('/ {0} год', formatHours(normFor(selected, cfg))) : tr('норма {0} год', formatHours(normFor(selected, cfg)))}
              </span>
            </div>
            {absencesOn(selected, absences).map((a) => (
              <div key={a.id} className={cx('flex items-center rounded-xl pl-3', KIND_COLOR[a.kind])}>
                <button type="button" title={tr('Змінити')} onClick={() => setDraft(a)} className="min-w-0 grow truncate py-2 text-left text-[13px] font-semibold cursor-pointer">
                  {absenceText(a)}
                </button>
                <IconButton label={tr('Видалити: {0}', absenceText(a))} onClick={() => void remove(a)}><Trash size={14} /></IconButton>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              {canLog(selected, now, s.rules, s.workdays) ? (
                <Button size="sm" disabled={!entries} onClick={() => openDay(selected)}>
                  {byDay.has(selected) ? <><ListTodo size={14} />{tr('Записи дня')}</> : <><Plus size={14} />{tr('Залогувати')}</>}
                </Button>
              ) : selected < today && (
                <span className="flex items-center gap-1.5 text-[12px] text-muted"><Lock size={13} />{tr('День закрито для логування')}</span>
              )}
              <Button size="sm" variant="primary" onClick={() => setDraft(newAbsence(selected))}><Plus size={14} />{tr('Мене не буде')}</Button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function newAbsence(date: ISODate): Absence {
  return { id: crypto.randomUUID(), kind: 'vacation', part: 'day', from: date, to: date, start: '10:00', end: '12:00', note: '' };
}

function DayCell({ date, today, selected, hours, norm, active, off, ok, absences, onClick }: {
  date: ISODate; today: ISODate; selected: boolean;
  /** null — записи ще вантажаться */
  hours: number | null;
  norm: number; active: boolean; off: boolean; ok: boolean; absences: Absence[]; onClick: () => void;
}): ReactElement {
  // Цілий день важливіший за години: саме він визначає підпис клітинки
  const main = absences.find((a) => a.part === 'day') ?? absences[0];
  const logged = hours ?? 0;
  const partial = active && main !== undefined;
  const tone = logged === 0 && date >= today ? 'text-muted'
    : ok || logged >= norm ? 'text-good'
      : logged > 0 ? 'text-warn' : 'text-bad';
  let text = '';
  if (off && main && logged === 0) text = tr(KIND_SHORT[main.kind]);
  else if (hours === null) text = '';
  else if (partial) text = `${formatHours(logged)}/${formatHours(norm)}`;
  else if (logged > 0 || (active && date <= today)) text = formatHours(logged);
  const notes = absences.map((a) => ` · ${absenceText(a)}`).join('');
  return (
    <button
      type="button" aria-pressed={selected} aria-current={date === today ? 'date' : undefined}
      aria-label={tr('{0}: {1} год{2}', formatDayHuman(date), `${formatHours(logged)} / ${formatHours(norm)}`, notes)}
      title={absences.map(absenceText).join(', ') || undefined}
      onClick={onClick}
      className={cx(
        'relative flex h-11 flex-col items-center justify-start rounded-xl pt-1 text-[13px] leading-tight cursor-pointer',
        off && main ? KIND_COLOR[main.kind] : 'hover:bg-hover',
        selected && 'ring-2 ring-accent',
      )}
    >
      <span className={cx(
        'flex h-5 min-w-5 items-center justify-center rounded-full px-1',
        date === today && 'bg-accent font-bold text-white', !active && !off && 'text-muted',
      )}>{Number(date.slice(8, 10))}</span>
      <span className={cx('text-[11px] font-semibold tabular-nums', !off && tone)}>{text}</span>
      {partial && <span className={cx('absolute top-1 right-1 h-2 w-2 rounded-full ring-1 ring-current', KIND_COLOR[main.kind])} aria-hidden="true" />}
    </button>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }): ReactElement {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cx('press h-7 rounded-full px-2.5 text-[12px] font-semibold cursor-pointer', on ? 'bg-accent text-white' : 'bg-chip text-fg hover:bg-accent-bg hover:text-accent')}>
      {children}
    </button>
  );
}

const fieldCls = 'h-8 rounded-lg border-0 bg-input px-2 text-[13px] text-fg outline-none';

function AbsenceForm({ draft: a, onChange, onSave, onCancel, normText }: {
  draft: Absence; onChange: (a: Absence) => void; onSave: () => void; onCancel: () => void; normText: (a: Absence) => string;
}): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  // Форма вища за панель дня — прокручуємо, щоб кнопки було видно.
  // Фігурні дужки обов'язкові: у нових Chrome scrollIntoView повертає Promise, а React чекає від ефекту функцію
  useEffect(() => {
    void (ref.current as HTMLDivElement).scrollIntoView({ block: 'end' });
  }, []);
  const valid = isValidAbsence(a);
  return (
    <div ref={ref} role="form" aria-label={tr('Мене не буде')} className="flex flex-col gap-2.5 rounded-2xl bg-card px-4 py-3.5">
      <div className="flex flex-wrap gap-1.5">
        {ABSENCE_KINDS.map((k) => <Chip key={k} on={a.kind === k} onClick={() => onChange({ ...a, kind: k })}>{tr(KIND_LABELS[k])}</Chip>)}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {ABSENCE_PARTS.map((p) => (
          // Кілька днів буває лише для цілого дня
          <Chip key={p} on={a.part === p} onClick={() => onChange({ ...a, part: p, to: p === 'day' ? a.to : a.from })}>{tr(PART_LABELS[p])}</Chip>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
        <input
          type="date" aria-label={tr('Перший день')} value={a.from} className={fieldCls}
          // Останній день не лишається позаду першого
          onChange={(e) => e.target.value && onChange({ ...a, from: e.target.value, to: a.part !== 'day' || a.to < e.target.value ? e.target.value : a.to })}
        />
        {a.part === 'day' && (
          <>
            –
            <input type="date" aria-label={tr('Останній день')} value={a.to} min={a.from} className={fieldCls} onChange={(e) => e.target.value && onChange({ ...a, to: e.target.value })} />
          </>
        )}
        {a.part === 'hours' && (
          <span className="flex items-center gap-2">
            <input type="time" aria-label={tr('Немає з')} value={a.start} className={fieldCls} onChange={(e) => onChange({ ...a, start: e.target.value })} />
            –
            <input type="time" aria-label={tr('Немає до')} value={a.end} className={fieldCls} onChange={(e) => onChange({ ...a, end: e.target.value })} />
          </span>
        )}
      </div>
      <TextInput aria-label={tr('Коментар')} placeholder={tr('Коментар, якщо треба')} value={a.note} onChange={(e) => onChange({ ...a, note: e.target.value })} className="h-9 text-[13px]" />
      <div className="flex items-center gap-2">
        <span className={cx('grow text-[12px]', valid ? 'text-muted' : 'text-bad')}>
          {valid ? normText(a) : a.part === 'hours' ? tr('Час «з» має бути раніше за «до»') : tr('Перевір дати: останній день не раніше за перший, не більше {0} днів', MAX_ABSENCE_DAYS)}
        </span>
        <Button size="sm" variant="ghost" onClick={onCancel}>{tr('Назад')}</Button>
        <Button size="sm" variant="primary" disabled={!valid} onClick={onSave}>{tr('Зберегти')}</Button>
      </div>
    </div>
  );
}
