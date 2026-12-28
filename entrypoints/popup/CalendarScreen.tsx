import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, ListTodo, Lock, Plus, Trash } from '../../components/icons';
import { useToast } from '../../components/Toast';
import { Button, IconButton, TextInput, cx } from '../../components/ui';
import {
  ABSENCE_KINDS, ABSENCE_PARTS, KIND_LABELS, KIND_SHORT, MAX_ABSENCE_DAYS, PART_LABELS, absenceText, absencesFor, absencesOn, cutAbsences, datesText,
  isActiveDay, isDayOff, isValidAbsence, normFor, type Absence, type AbsenceKind,
} from '../../lib/absences';
import { getEntries } from '../../lib/data';
import {
  addDays, addMonths, eachDay, formatDayHuman, isWorkday, minDate, monthEnd, monthKey, monthStart, monthTitle,
  startOfWeek, todayISO, weekdayLabels, type ISODate, type MonthKey,
} from '../../lib/dates';
import { daysWord, formatHours, round2 } from '../../lib/format';
import { tr } from '../../lib/i18n';
import { sendMessage } from '../../lib/messages';
import { statsConfig } from '../../lib/notifications';
import { errorMessage } from '../../lib/redmine';
import { canLog } from '../../lib/rules';
import { hoursByDay, periodKpis } from '../../lib/stats';
import { removeAbsence, replaceAbsences, saveAbsence } from '../../lib/storage';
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

/** Пауза між гортаннями коліщатком, мс: один рух (у тачпада це десятки подій) — один місяць */
export const WHEEL_PAUSE = 250;

/** Дні від a до b включно, у будь-якому порядку. */
const between = (a: ISODate, b: ISODate): ISODate[] => (a < b ? eachDay(a, b) : eachDay(b, a));

/** Календар: години по днях, відпустки й відсутності (і наперед). Відсутність зменшує норму дня. */
export default function CalendarScreen({ ctx, date }: { ctx: PopupCtx; date?: ISODate }): ReactElement {
  const { settings: s, okMarks, absences } = ctx;
  const toast = useToast();
  const now = new Date();
  const today = todayISO(now);
  const cfg = statsConfig(s, absences);

  const [month, setMonth] = useState<MonthKey>(date ? monthKey(date) : ctx.month);
  const [direction, setDirection] = useState<'next' | 'prev' | null>(null);
  // Вибрані дні за порядком; гортання місяців вибір не скидає — діапазон може перейти в наступний місяць
  const [selected, setSelected] = useState<ISODate[]>(date ? [date] : ctx.month === monthKey(today) ? [today] : []);
  /** Від якого дня рахує Shift — останній клікнутий */
  const [anchor, setAnchor] = useState<ISODate | null>(selected[0] ?? null);
  const [hover, setHover] = useState<ISODate | null>(null);
  const [shift, setShift] = useState(false);
  // Записи й помилки за місяцями: вибір може охоплювати кілька
  const [loaded, setLoaded] = useState<Record<MonthKey, TimeEntry[]>>({});
  const [errors, setErrors] = useState<Record<MonthKey, string>>({});
  const [draft, setDraft] = useState<Absence | null>(null);

  // Показаний місяць і місяці вибраних днів (сусідній день можна вибрати, не гортаючи)
  const needed = [...new Set([month, ...selected.map(monthKey)])].sort().join(',');
  useEffect(() => needed.split(',').forEach((m) => {
    setErrors((all) => ({ ...all, [m]: '' }));
    // Майбутній місяць — записів ще немає, запит не потрібен
    const request = monthStart(m) > today
      ? Promise.resolve([])
      : getEntries(s, monthStart(m), minDate(monthEnd(m), today));
    request
      .then((list) => setLoaded((all) => ({ ...all, [m]: list })))
      .catch((e: unknown) => setErrors((all) => ({ ...all, [m]: errorMessage(e) })));
  }), [s, needed, today, ctx.monthEntries]); // monthEntries змінюється після оновлення даних — перечитуємо кеш

  // Shift затиснуто — підсвічуємо дні від останнього клікнутого до того, що під курсором
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => setShift(e.shiftKey);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    };
  }, []);

  const page = (n: 1 | -1): void => {
    setDirection(n === 1 ? 'next' : 'prev');
    setMonth((m) => addMonths(m, n));
  };

  // Коліщатко над календарем гортає місяці. Свій слухач, бо React вішає wheel пасивним і сторінка їхала б теж
  const card = useRef<HTMLDivElement>(null);
  const lastWheel = useRef(-WHEEL_PAUSE);
  useEffect(() => {
    const el = card.current as HTMLDivElement;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const delta = e.deltaY || e.deltaX; // із Shift браузер крутить по горизонталі
      if (delta === 0 || e.timeStamp - lastWheel.current < WHEEL_PAUSE) return;
      lastWheel.current = e.timeStamp;
      page(delta > 0 ? 1 : -1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const entries = loaded[month] ?? null;
  const error = errors[month];
  const byDay = useMemo(() => hoursByDay(Object.values(loaded).flat()), [loaded]);
  const kpi = periodKpis(entries ?? [], monthStart(month), monthEnd(month), today, cfg, okMarks);
  // Завжди 6 тижнів: висота не стрибає, коли гортаєш
  const first = startOfWeek(monthStart(month));
  const days = eachDay(first, addDays(first, 41));
  const preview = new Set(shift && hover && anchor ? between(anchor, hover) : []);

  const pickOne = (d: ISODate): void => {
    if (monthKey(d) !== month) setDirection(d > monthStart(month) ? 'next' : 'prev');
    setMonth(monthKey(d));
    setSelected([d]);
    setAnchor(d);
    setDraft(null);
  };

  /** Клік — один день; Shift — усі від останнього клікнутого; Ctrl / ⌘ — додати або прибрати день. */
  const pick = (d: ISODate, e: MouseEvent): void => {
    const many = e.ctrlKey || e.metaKey;
    if (e.shiftKey && anchor) {
      const range = between(anchor, d);
      setSelected(many ? [...new Set([...selected, ...range])].sort() : range);
    } else if (many) {
      setSelected(selected.includes(d) ? selected.filter((x) => x !== d) : [...selected, d].sort());
      setAnchor(d);
    } else {
      pickOne(d);
      return;
    }
    setDraft(null);
  };

  const save = async (a: Absence): Promise<void> => {
    const clean = { ...a, note: a.note.trim() };
    await saveAbsence(...(selected.length > 1 ? absencesFor(clean, selected, s.workdays) : [clean]));
    setDraft(null);
    await sendMessage({ type: 'refreshBadge' });
    const text = selected.length > 1 ? `${tr(KIND_LABELS[a.kind])} · ${datesText(selected)}` : absenceText({ ...a, note: '' });
    toast({ text: tr('Збережено: {0}', text), duration: 2500 });
  };

  /** Прибрати відсутності з усіх вибраних днів (довша відпустка лишається в решті своїх днів). */
  const clearSelected = async (): Promise<void> => {
    const before = absences;
    await replaceAbsences(cutAbsences(before, selected, s.workdays));
    await sendMessage({ type: 'refreshBadge' });
    toast({
      text: tr('Відсутності прибрано: {0}', datesText(selected)),
      duration: s.form.undoSeconds * 1000,
      undo: async () => {
        await replaceAbsences(before);
        await sendMessage({ type: 'refreshBadge' });
      },
    });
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

  /** Сума норм вибраних днів з цим списком відсутностей */
  const normOf = (list: readonly Absence[]): number => round2(selected.reduce((n, d) => n + normFor(d, { ...cfg, absences: list }), 0));
  const ready = selected.every((d) => loaded[monthKey(d)]);
  const one = selected[0];

  return (
    <>
      <ScreenHeader
        title={tr('Календар')}
        sub={tr('Залоговано {0} год · норма місяця {1} год', entries ? formatHours(kpi.total) : '…', formatHours(kpi.periodNorm))}
        onBack={ctx.go.overview}
      />
      <div className="scroll-thin flex grow flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-4">
        <div ref={card} data-testid="calendar" className="shrink-0 overflow-hidden rounded-2xl bg-card px-3 pt-2 pb-3 select-none">
          <div className="mb-1 flex items-center gap-1">
            <span className="grow pl-1.5 text-[14px] font-semibold">{monthTitle(month)}</span>
            {month !== monthKey(today) && (
              <Button size="sm" variant="ghost" onClick={() => pickOne(today)}>{tr('Сьогодні')}</Button>
            )}
            <IconButton label={tr('Попередній місяць')} onClick={() => page(-1)}><ChevronLeft /></IconButton>
            <IconButton label={tr('Наступний місяць')} onClick={() => page(1)}><ChevronRight /></IconButton>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {weekdayLabels().map((l) => <span key={l} className="pb-1 text-[11px] font-semibold text-muted">{l}</span>)}
          </div>
          <div key={month} className={cx('grid grid-cols-7 gap-1 text-center', direction && `anim-month-${direction}`)} onMouseLeave={() => setHover(null)}>
            {days.map((d) => (
              monthKey(d) !== month ? (
                // Сусідній місяць: клік переходить туди
                <button key={d} type="button" aria-label={formatDayHuman(d)} aria-pressed={selected.includes(d)}
                  onClick={(e) => pick(d, e)} onMouseEnter={(e) => { setHover(d); setShift(e.shiftKey); }}
                  className={cx('flex aspect-square flex-col items-center rounded-xl pt-2 text-[14px] leading-5 text-muted opacity-40 hover:bg-hover cursor-pointer',
                    selected.includes(d) ? 'ring-2 ring-accent' : preview.has(d) && 'ring-2 ring-accent-2')}>
                  {Number(d.slice(8, 10))}
                </button>
              ) : (
                <DayCell
                  key={d} date={d} today={today} selected={selected.includes(d)} preview={preview.has(d)} hours={entries ? byDay.get(d) ?? 0 : null}
                  norm={normFor(d, cfg)} active={isActiveDay(d, cfg)} off={isDayOff(d, cfg)} ok={Boolean(okMarks[d])}
                  absences={isWorkday(d, s.workdays) ? absencesOn(d, absences) : []}
                  onClick={(e) => pick(d, e)} onHover={(e) => { setHover(d); setShift(e.shiftKey); }}
                />
              )
            ))}
          </div>
        </div>

        {error && <div role="alert" className="rounded-xl bg-bad-bg px-3.5 py-2.5 text-[13px] text-bad">{error}</div>}

        {!one ? (
          <div className="py-2 text-center text-[13px] text-muted">{tr('Обери день, щоб побачити години або позначити відсутність')}</div>
        ) : draft ? (
          <AbsenceForm
            draft={draft} onChange={setDraft} onCancel={() => setDraft(null)} onSave={() => void save(draft)}
            dates={selected.length > 1 ? selected : null}
            normText={(a) => {
              if (selected.length > 1) return tr('Норма за ці дні: {0} → {1} год', formatHours(normOf(absences)), formatHours(normOf([...absences, ...absencesFor(a, selected, s.workdays)])));
              const others = absences.filter((x) => x.id !== a.id);
              // Норму показуємо на першому робочому дні відсутності
              const day = eachDay(a.from, a.to).find((d) => isWorkday(d, s.workdays));
              if (!day) return tr('Це вихідні — норма й так 0');
              return tr('Норма дня: {0} → {1} год', formatHours(normFor(day, { ...cfg, absences: others })), formatHours(normFor(day, { ...cfg, absences: [...others, a] })));
            }}
          />
        ) : selected.length > 1 ? (
          <div className="flex flex-col gap-2.5 rounded-2xl bg-card px-4 py-3.5">
            <div className="flex items-baseline gap-2">
              <span className="shrink-0 text-[14px] font-semibold">{selected.length} {daysWord(selected.length)}</span>
              <span className="min-w-0 grow truncate text-[12px] text-muted" title={datesText(selected)}>{datesText(selected)}</span>
              <span className="shrink-0 text-[13px] text-muted">
                <b className="text-fg">{ready ? formatHours(round2(selected.reduce((n, d) => n + (byDay.get(d) ?? 0), 0))) : '…'}</b>
                {' '}{tr('/ {0} год', formatHours(normOf(absences)))}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="primary" onClick={() => setDraft(newAbsence(one))}><Plus size={14} />{tr('Мене не буде')}</Button>
              {selected.some((d) => absencesOn(d, absences).length > 0) && (
                <Button size="sm" variant="danger" onClick={() => void clearSelected()}><Trash size={14} />{tr('Прибрати відсутності')}</Button>
              )}
            </div>
          </div>
        ) : (
          <div className="anim-rise flex flex-col gap-2.5 rounded-2xl bg-card px-4 py-3.5" key={one}>
            <div className="flex items-baseline gap-2">
              <span className="grow text-[14px] font-semibold">{formatDayHuman(one)}</span>
              <span className="text-[13px] text-muted">
                {one <= today && <b className="text-fg">{ready ? formatHours(byDay.get(one) ?? 0) : '…'}</b>}
                {' '}{one <= today ? tr('/ {0} год', formatHours(normFor(one, cfg))) : tr('норма {0} год', formatHours(normFor(one, cfg)))}
              </span>
            </div>
            {absencesOn(one, absences).map((a) => (
              <div key={a.id} className={cx('flex items-center rounded-xl pl-3', KIND_COLOR[a.kind])}>
                <button type="button" title={tr('Змінити')} onClick={() => setDraft(a)} className="min-w-0 grow truncate py-2 text-left text-[13px] font-semibold cursor-pointer">
                  {absenceText(a)}
                </button>
                <IconButton label={tr('Видалити: {0}', absenceText(a))} onClick={() => void remove(a)}><Trash size={14} /></IconButton>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              {canLog(one, now, s.rules, s.workdays) ? (
                <Button size="sm" disabled={!ready} onClick={() => openDay(one)}>
                  {byDay.has(one) ? <><ListTodo size={14} />{tr('Записи дня')}</> : <><Plus size={14} />{tr('Залогувати')}</>}
                </Button>
              ) : one < today && (
                <span className="flex items-center gap-1.5 text-[12px] text-muted"><Lock size={13} />{tr('День закрито для логування')}</span>
              )}
              <Button size="sm" variant="primary" onClick={() => setDraft(newAbsence(one))}><Plus size={14} />{tr('Мене не буде')}</Button>
            </div>
          </div>
        )}
        {!draft && <div className="text-center text-[11px] text-muted">{tr('Shift — дні підряд, Ctrl — по одному, коліщатко — місяці')}</div>}
      </div>
    </>
  );
}

function newAbsence(date: ISODate): Absence {
  return { id: crypto.randomUUID(), kind: 'vacation', part: 'day', from: date, to: date, start: '10:00', end: '12:00', note: '' };
}

function DayCell({ date, today, selected, preview, hours, norm, active, off, ok, absences, onClick, onHover }: {
  date: ISODate; today: ISODate; selected: boolean;
  /** Увійде у вибір, якщо клікнути із Shift */
  preview: boolean;
  /** null — записи ще вантажаться */
  hours: number | null;
  norm: number; active: boolean; off: boolean; ok: boolean; absences: Absence[]; onClick: (e: MouseEvent) => void; onHover: (e: MouseEvent) => void;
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
      onClick={onClick} onMouseEnter={onHover}
      className={cx(
        'relative flex aspect-square flex-col items-center justify-start gap-0.5 rounded-xl pt-2 text-[14px] leading-tight cursor-pointer',
        off && main ? KIND_COLOR[main.kind] : 'hover:bg-hover',
        selected ? 'ring-2 ring-accent' : preview && 'ring-2 ring-accent-2',
      )}
    >
      <span className={cx(
        'flex h-5 min-w-5 items-center justify-center rounded-full px-1',
        date === today && 'bg-accent font-bold text-white', !active && !off && 'text-muted',
      )}>{Number(date.slice(8, 10))}</span>
      <span className={cx('text-[12px] font-semibold tabular-nums', !off && tone)}>{text}</span>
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

function AbsenceForm({ draft: a, dates, onChange, onSave, onCancel, normText }: {
  /** Кілька вибраних днів — дати вже відомі, полів для них немає */
  dates: ISODate[] | null;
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
        {dates ? <span className="max-h-10 overflow-y-auto font-semibold text-fg">{datesText(dates)}</span> : <input
          type="date" aria-label={tr('Перший день')} value={a.from} className={fieldCls}
          // Останній день не лишається позаду першого
          onChange={(e) => e.target.value && onChange({ ...a, from: e.target.value, to: a.part !== 'day' || a.to < e.target.value ? e.target.value : a.to })}
        />}
        {a.part === 'day' && !dates && (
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
