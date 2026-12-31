import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { Chart, Check, ChevronLeft, ChevronRight, Lock, Palm, Plus, Trash } from '../../components/icons';
import { useToast } from '../../components/Toast';
import { Button, IconButton, TextInput, cx } from '../../components/ui';
import {
  ABSENCE_KINDS, ABSENCE_PARTS, KIND_LABELS, KIND_SHORT, MAX_ABSENCE_DAYS, PART_LABELS, absenceText, absencesFor, absencesOn, cutAbsences, datesText,
  isActiveDay, isDayOff, isValidAbsence, normFor, type Absence, type AbsenceKind,
} from '../../lib/absences';
import { getEntries } from '../../lib/data';
import {
  addDays, addMonths, eachDay, formatDayHuman, isWorkday, monthEnd, monthKey, monthStart, monthTitle,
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
import { PopupHeader } from './Header';
import { openDashboard, useOkToggle } from './parts';
import { SalaryCard } from './SalaryCard';
import type { PopupCtx } from './types';

const KIND_COLOR: Record<AbsenceKind, string> = {
  vacation: 'bg-epic-bg text-epic',
  sick: 'bg-urgent-bg text-urgent',
  dayoff: 'bg-accent-bg text-accent',
  holiday: 'bg-good-bg text-good',
  other: 'bg-chip text-muted',
};

/** Пауза між гортаннями коліщатком, мс: один рух (у тачпада це десятки подій) — один місяць */
export const WHEEL_PAUSE = 250;

/** Дні від a до b включно, у будь-якому порядку. */
const between = (a: ISODate, b: ISODate): ISODate[] => (a < b ? eachDay(a, b) : eachDay(b, a));

/** «Місяць»: години по днях, відпустки й відсутності (і наперед). Відсутність зменшує норму дня.
 * Нижче — зарплата за цей місяць і вхід у повну статистику.
 */
export default function CalendarScreen({ ctx, date }: { ctx: PopupCtx; date?: ISODate }): ReactElement {
  const { settings: s, okMarks, absences } = ctx;
  const toast = useToast();
  const toggleOk = useOkToggle(ctx);
  const now = new Date();
  const today = todayISO(now);
  const cfg = statsConfig(s, absences);

  const [month, setMonth] = useState<MonthKey>(monthKey(date ?? today));
  const [direction, setDirection] = useState<'next' | 'prev' | null>(null);
  // Вибрані дні за порядком; гортання місяців вибір не скидає — діапазон може перейти в наступний місяць
  const [selected, setSelected] = useState<ISODate[]>([date ?? today]);
  /** Від якого дня рахує Shift — останній клікнутий */
  const [anchor, setAnchor] = useState<ISODate>(date ?? today);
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
    // Увесь місяць, з майбутніми днями: їх теж логують
    getEntries(s, monthStart(m), monthEnd(m))
      .then((list) => setLoaded((all) => ({ ...all, [m]: list })))
      .catch((e: unknown) => setErrors((all) => ({ ...all, [m]: errorMessage(e) })));
  }), [s, needed, ctx.monthEntries]); // monthEntries змінюється після оновлення даних — перечитуємо кеш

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
  const preview = new Set(shift && hover ? between(anchor, hover) : []);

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
    if (e.shiftKey) {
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

  /** Сума норм вибраних днів з цим списком відсутностей */
  const normOf = (list: readonly Absence[]): number => round2(selected.reduce((n, d) => n + normFor(d, { ...cfg, absences: list }), 0));
  const ready = selected.every((d) => loaded[monthKey(d)]);
  const one = selected[0];
  // Майбутній день без записів — лише норма
  const showHours = one !== undefined && (one <= today || byDay.has(one));
  const open = one !== undefined && canLog(one, now, s.rules, s.workdays);
  const count = Object.values(loaded).flat().filter((e) => e.spent_on === one).length;
  // «Це норм» — лише для дня, що вже настав і де є нестача (або позначку треба зняти)
  const canOk = one !== undefined && one <= today && isActiveDay(one, cfg) && ready && (Boolean(okMarks[one]) || (byDay.get(one) ?? 0) < normFor(one, cfg));

  return (
    <>
      <PopupHeader ctx={ctx} tab="month" />
      <div className="scroll-thin flex grow flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-4">
        <div ref={card} data-testid="calendar" className="shrink-0 overflow-hidden rounded-2xl bg-card px-3 pt-2 pb-2.5 select-none">
          <div className="mb-1 flex items-center gap-1">
            <IconButton label={tr('Попередній місяць')} onClick={() => page(-1)}><ChevronLeft /></IconButton>
            <span className="text-[15px] font-bold">{monthTitle(month)}</span>
            <IconButton label={tr('Наступний місяць')} onClick={() => page(1)}><ChevronRight /></IconButton>
            {month !== monthKey(today) && (
              <Button size="sm" variant="ghost" onClick={() => pickOne(today)}>{tr('Сьогодні')}</Button>
            )}
            <span className="grow" />
            <div className="pr-1.5 text-right leading-tight" title={tr('Залоговано / норма за весь місяць')}>
              <div className="text-[13px] text-muted"><b className="text-[15px] text-fg tabular-nums">{entries ? formatHours(kpi.total) : '…'}</b> {tr('/ {0} год', formatHours(kpi.periodNorm))}</div>
              {entries && kpi.total < kpi.fullNorm && (
                <div className="text-[12px] font-semibold text-bad" title={tr('Повна норма до сьогодні й за дні, залоговані наперед, мінус залоговане')}>
                  {tr('бракує {0}', formatHours(round2(kpi.fullNorm - kpi.total)))}
                </div>
              )}
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {weekdayLabels().map((l) => <span key={l} className="pb-0.5 text-[12px] text-muted">{l}</span>)}
          </div>
          <div key={month} className={cx('grid grid-cols-7 gap-1 text-center', direction && `anim-month-${direction}`)} onMouseLeave={() => setHover(null)}>
            {days.map((d) => (
              monthKey(d) !== month ? (
                // Сусідній місяць: клік переходить туди
                <button key={d} type="button" aria-label={formatDayHuman(d)} aria-pressed={selected.includes(d)}
                  onClick={(e) => pick(d, e)} onMouseEnter={(e) => { setHover(d); setShift(e.shiftKey); }}
                  className={cx('flex h-10 flex-col items-center justify-center rounded-[11px] text-[13px] leading-tight text-muted opacity-40 hover:bg-hover cursor-pointer',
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
              <Button size="sm" variant="primary" onClick={() => setDraft(newAbsence(one))}><Palm size={14} />{tr('Мене не буде')}</Button>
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
                {showHours && <b className="text-fg">{ready ? formatHours(byDay.get(one) ?? 0) : '…'}</b>}
                {' '}{showHours ? tr('/ {0} год', formatHours(normFor(one, cfg))) : tr('норма {0} год', formatHours(normFor(one, cfg)))}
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
            {!open && <span className="flex items-center gap-1.5 text-[12px] text-muted"><Lock size={13} />{tr('День закрито для логування')}</span>}
            <div className="flex flex-wrap items-center gap-[7px]">
              {open && <Button size="sm" variant="primary" disabled={!ready} onClick={() => ctx.go.pick(one, true)}><Plus size={15} />{tr('Залогувати')}</Button>}
              {count > 0 && <Button size="sm" onClick={() => ctx.go.day(one)}>{tr('Записи · {0}', count)}</Button>}
              <Button size="sm" onClick={() => setDraft(newAbsence(one))}><Palm size={15} />{one < today ? tr('Мене не було') : tr('Мене не буде')}</Button>
              {canOk && (
                <Button size="sm" aria-pressed={Boolean(okMarks[one])} title={okMarks[one] ? tr('Зняти позначку «Це норм»') : tr('Годин досить — не нагадувати')} onClick={() => void toggleOk(one)}
                  className={cx(okMarks[one] && 'bg-good-bg text-good')}>
                  <Check size={15} />{tr('Це норм')}
                </Button>
              )}
            </div>
          </div>
        )}
        {!draft && <div className="text-center text-[12px] text-muted">{tr('Shift — дні підряд, Ctrl — по одному, коліщатко — місяці')}</div>}
        {s.salary.rate > 0 && entries && <SalaryCard ctx={ctx} month={month} entries={entries} />}
        <button type="button" onClick={openDashboard} className="flex h-11 shrink-0 items-center gap-2 rounded-2xl bg-card px-3.5 text-left text-[13px] hover:bg-hover cursor-pointer">
          <Chart size={17} className="text-muted" />
          <span className="grow font-semibold">{tr('Повна статистика')}</span>
          <span className="text-[12px] text-muted">{tr('графіки, проєкти, CSV')}</span>
          <ChevronRight size={16} className="text-muted" />
        </button>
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
  const back = date === today ? 'bg-accent-bg' : text ? { 'text-good': 'bg-good-bg', 'text-warn': 'bg-warn-bg', 'text-bad': 'bg-bad-bg', 'text-muted': '' }[tone] : 'hover:bg-hover';
  const notes = absences.map((a) => ` · ${absenceText(a)}`).join('');
  return (
    <button
      type="button" aria-pressed={selected} aria-current={date === today ? 'date' : undefined}
      aria-label={tr('{0}: {1} год{2}', formatDayHuman(date), `${formatHours(logged)} / ${formatHours(norm)}`, notes)}
      title={absences.map(absenceText).join(', ') || undefined}
      onClick={onClick} onMouseEnter={onHover}
      className={cx(
        'relative flex h-10 flex-col items-center justify-center rounded-[11px] text-[13px] leading-tight cursor-pointer hover:brightness-95 dark:hover:brightness-125',
        off && main ? KIND_COLOR[main.kind] : back,
        selected ? 'ring-2 ring-accent' : preview && 'ring-2 ring-accent-2',
      )}
    >
      <span className={cx(
        date === today && 'font-bold text-accent', !active && !off && 'text-muted',
      )}>{Number(date.slice(8, 10))}</span>
      <span className={cx('text-[12px] font-semibold tabular-nums', !off && tone)}>{text}</span>
      {partial && <span className={cx('absolute top-1 right-1 h-2 w-2 rounded-full ring-1 ring-current', KIND_COLOR[main.kind])} aria-hidden="true" />}
    </button>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }): ReactElement {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cx('press h-7 rounded-full px-2.5 text-[12px] font-semibold cursor-pointer', on ? 'bg-accent text-on-accent' : 'bg-chip text-fg hover:bg-accent-bg hover:text-accent')}>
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
