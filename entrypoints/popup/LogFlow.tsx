import { Children, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { Activity, Issue, TimeEntry } from '../../types/redmine';
import type { Settings } from '../../lib/settings';
import { DayRing } from '../../components/DayRing';
import { useDebounced, usePinned, usePinnedIssues } from '../../components/hooks';
import { IssueIdButton } from '../../components/IssueIdButton';
import { PinButton } from '../../components/PinButton';
import { Minus, Plus, Search } from '../../components/icons';
import { EmptyState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { useToast } from '../../components/Toast';
import { Button, Spinner, cx } from '../../components/ui';
import { createEntries, deleteEntries, getActivities, getGitLabTodayIds, getIssuesByIds, getMe, getMyTasks, getUpdatedSince, searchIssues } from '../../lib/data';
import { addDays, formatDayShort, minDate, todayISO } from '../../lib/dates';
import { formatHours, round2 } from '../../lib/format';
import { normAfterAbsences } from '../../lib/absences';
import { statsConfig } from '../../lib/notifications';
import { sendMessage } from '../../lib/messages';
import { errorMessage } from '../../lib/redmine';
import { openDates, splitHours } from '../../lib/rules';
import { frequentHours, inRange, issueHoursOnDay, recentIssueIds, sumHours } from '../../lib/stats';
import { updateMeta } from '../../lib/storage';
import { splitByAssignee } from '../../lib/taskActions';
import { isOneClick } from '../../lib/quickTasks';
import { BlockTitle, DaySwitch, Footer, ScreenHeader, TeamSection, dayLabel, entriesNear, entriesOn } from './parts';
import { QUICK, QuickMeeting } from './QuickMeeting';
import type { PopupCtx } from './types';
import { useMeetings } from './useMeetings';
import { tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

/* ---------------- Крок 1: на що логуємо ---------------- */

/** Скільки задач показувати в групі до «Показати всі» */
const GROUP_LIMIT = 8;

export function LogPick({ ctx, date, fromDay }: { ctx: PopupCtx; date?: string; fromDay?: boolean }): ReactElement {
  const s = ctx.settings;
  const today = todayISO();
  // День, на який логуємо: від нього залежать «логував» і «оновлені»
  const [day, setDay] = useState(date ?? today);
  const [query, setQuery] = useState('');
  const q = useDebounced(query, 300);
  const [found, setFound] = useState<Issue[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [known, setKnown] = useState<Map<number, Issue>>(new Map());
  const [assigned, setAssigned] = useState<{ mine: Issue[]; team: Issue[] } | null>(null);
  const [updated, setUpdated] = useState<{ mine: Issue[]; team: Issue[] } | null>(null);
  const [gitlab, setGitlab] = useState<Issue[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const { pinned, toggle: togglePin } = usePinned();
  const pinnedIssues = usePinnedIssues(s, pinned);
  const pinnedSet = new Set(pinned);

  useEffect(() => inputRef.current?.focus(), []);

  const recent = ctx.recent ?? [];
  const dayEntries = entriesNear(ctx, day);
  const dayHours = useMemo(() => issueHoursOnDay(dayEntries, day), [dayEntries, day]);
  const recentIds = useMemo(
    () => recentIssueIds(inRange(recent, addDays(today, -s.form.recentDays), today)),
    [recent, today, s.form.recentDays],
  );
  // Задачі дня можуть бути старшими за «нещодавні» — підтягуємо й їх
  const knownIds = useMemo(() => [...new Set([...dayHours.keys(), ...recentIds])].slice(0, 100), [dayHours, recentIds]);

  useEffect(() => {
    getIssuesByIds(s, knownIds)
      .then((list) => setKnown(new Map(list.map((i) => [i.id, i]))))
      .catch(() => undefined);
  }, [s, knownIds]);

  // Відкриті задачі на мені; на мою команду (групу) — окремим згорнутим блоком
  useEffect(() => {
    Promise.all([getMyTasks(s), getMe(s)])
      .then(([list, me]) => setAssigned(splitByAssignee(list, me.id)))
      .catch(() => setAssigned({ mine: [], team: [] }));
    Promise.all([getUpdatedSince(s, minDate(day, today)), getMe(s)])
      .then(([list, me]) => setUpdated(splitByAssignee(list, me.id)))
      .catch(() => setUpdated({ mine: [], team: [] }));
  }, [s, day, today]);

  // Над чим сьогодні працював у GitLab (коміти, MR, рев’ю) — лише для сьогодні; збій GitLab — без групи
  useEffect(() => {
    if (day !== today) return;
    getGitLabTodayIds(s)
      .then(async (ids) => {
        const byId = new Map((await getIssuesByIds(s, ids)).map((i) => [i.id, i]));
        setGitlab(ids.flatMap((id) => byId.get(id) ?? []));
      })
      .catch(() => setGitlab([]));
  }, [s, day, today]);

  useEffect(() => {
    if (q.trim() === '') {
      setFound(null);
      return;
    }
    let alive = true;
    setSearching(true);
    searchIssues(s, q)
      .then((r) => alive && setFound(r))
      .catch(() => alive && setFound([]))
      .finally(() => alive && setSearching(false));
    return () => {
      alive = false;
    };
  }, [q, s]);

  // Сьогодні — за замовчуванням, дату не передаємо
  const target = date === undefined && day === today ? undefined : day;
  const pick = (i: Issue): void => (fromDay ? ctx.go.details(i, day, 'day') : ctx.go.details(i, target));
  const row = (i: Issue, tag?: ReactNode): ReactElement => (
    <IssueRow key={i.id} issue={i} tag={tag} onClick={() => pick(i)} pinned={pinnedSet.has(i.id)} onPin={togglePin} />
  );

  /** «сьогодні 2 год» — скільки вже залоговано цього дня */
  const hoursTag = (id: number): ReactNode => {
    const h = dayHours.get(id);
    return h === undefined ? null : <Chip accent>{tr('{0} {1} год', dayLabel(day, today).toLowerCase(), formatHours(h))}</Chip>;
  };

  // Порядок: останні (логував цього дня → GitLab → оновлені → нещодавні) → закріплені й мої → на команду; без дублів
  const shown = new Set<number>();
  const take = (list: Issue[]): Issue[] => list.filter((i) => {
    if (shown.has(i.id)) return false;
    shown.add(i.id);
    return true;
  });
  const logged = take([...dayHours.keys()].flatMap((id) => known.get(id) ?? []));
  const last = [
    ...logged.map((i) => row(i, hoursTag(i.id))),
    ...take(gitlab).map((i) => row(i, <Chip>GitLab</Chip>)),
    ...take(updated?.mine ?? []).map((i) => row(i, <Chip>{day >= today ? tr('оновлено сьогодні') : tr('оновлено')}</Chip>)),
    ...take(recentIds.flatMap((id) => known.get(id) ?? [])).map((i) => row(i)),
  ];
  const mine = take([...pinnedIssues, ...(assigned?.mine ?? [])]).map((i) => row(i));
  const team = take([...(assigned?.team ?? []), ...(updated?.team ?? [])]).map((i) => row(i));
  const loading = assigned === null || updated === null;

  return (
    <>
      <ScreenHeader
        title={tr('На що логуємо?')} sub={day !== today ? tr('на {0}', formatDayShort(day)) : undefined}
        onBack={fromDay ? () => ctx.go.day(date as string /* з екрана дня дата є завжди */) : ctx.go.overview}
        right={!fromDay && <DaySwitch days={openDates(new Date(), s.rules, s.workdays)} day={day} today={today} onPick={setDay} />}
      />
      <div className="px-4 pb-2">
        <label className="flex h-[46px] items-center gap-2 rounded-[14px] bg-card px-3.5 ring-accent/20 transition-shadow duration-200 focus-within:ring-4">
          <Search size={17} className="text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr('Назва задачі або номер')}
            aria-label={tr('Пошук задачі')}
            className="h-full grow border-0 bg-transparent outline-none placeholder:text-muted/70"
          />
          {searching && <Spinner size={14} />}
        </label>
      </div>
      <div className="scroll-thin flex grow flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-4">
        {found !== null ? (
          <Group title={tr('Знайдено')}>
            {found.length === 0 && !searching && <EmptyState icon={<Search size={18} />} title={tr('Нічого не знайдено')} text={tr('Спробуй номер задачі або інше слово з назви.')} className="py-4" />}
            {found.map((i) => row(i, hoursTag(i.id)))}
          </Group>
        ) : (
          <>
            <SprintMeetings ctx={ctx} day={day} />
            {last.length > 0 && <Group title={tr('Останні')} atLeast={logged.length}>{last}</Group>}
            {loading && <div className="flex justify-center py-4"><Spinner /></div>}
            {mine.length > 0 && <Group title={tr('Закріплені й мої')} atLeast={pinnedIssues.length}>{mine}</Group>}
            {team.length > 0 && <TeamSection count={team.length}><Group>{team}</Group></TeamSection>}
            {!loading && last.length + mine.length + team.length === 0 && (
              <div className="py-6 text-center text-[13px] text-muted">{tr('Знайди задачу за назвою або номером')}</div>
            )}
          </>
        )}
      </div>
    </>
  );
}

/** Мітинги спринту чипами: з шаблоном на один клік — одразу логує, інші — на екран мітингів. */
function SprintMeetings({ ctx, day }: { ctx: PopupCtx; day: string }): ReactElement | null {
  const { rows, busy, log } = useMeetings(ctx, day);
  const list = rows.filter((r) => r.state === 'ready' && r.logged === undefined);
  if (list.length === 0) return null;
  return (
    <section aria-label={tr('Мітинги спринту')}>
      <BlockTitle right={<button type="button" onClick={() => ctx.go.meetings(day)} className="text-accent hover:underline cursor-pointer">{tr('Усі')}</button>}>{tr('Мітинги спринту')}</BlockTitle>
      <div className="flex flex-wrap gap-[7px]">
        {list.map((r) => (isOneClick(r.task) ? <QuickMeeting key={r.task.id} row={r} busy={busy} onLog={log} /> : (
          <button key={r.task.id} type="button" onClick={() => ctx.go.meetings(day)} className={cx(QUICK, 'max-w-full')}><span className="truncate">{r.task.name}</span><span className="text-muted">…</span></button>
        )))}
      </div>
    </section>
  );
}

/** Група задач: перші GROUP_LIMIT (але не менше `atLeast`), решта — за «Показати всі». */
function Group({ title, atLeast = 0, children }: { title?: string; atLeast?: number; children: ReactNode }): ReactElement {
  const [all, setAll] = useState(false);
  const rows = Children.toArray(children);
  const limit = Math.max(GROUP_LIMIT, atLeast);
  return (
    <section aria-label={title}>
      {title && <BlockTitle>{title}</BlockTitle>}
      <div className="anim-rise overflow-hidden rounded-2xl bg-card">
        {all ? rows : rows.slice(0, limit)}
        {!all && rows.length > limit && (
          <button
            type="button" onClick={() => setAll(true)}
            className="w-full border-t border-line py-2 text-[12px] font-semibold text-accent hover:bg-hover cursor-pointer"
          >
            {tr('Показати всі ({0})', rows.length)}
          </button>
        )}
      </div>
    </section>
  );
}

function Chip({ accent, children }: { accent?: boolean; children: ReactNode }): ReactElement {
  return <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold', accent ? 'bg-accent-bg text-accent' : 'bg-chip text-muted')}>{children}</span>;
}

function IssueRow({ issue, tag, onClick, pinned, onPin }: {
  issue: Issue; tag?: ReactNode; onClick: () => void; pinned: boolean; onPin: (id: number) => void;
}): ReactElement {
  return (
    <div className="group/pin flex items-center border-t border-line pr-2 first:border-t-0 hover:bg-hover">
      <button type="button" onClick={onClick} className="flex min-w-0 grow items-center gap-3 py-2.5 pl-3.5 text-left cursor-pointer">
        <div className="min-w-0 grow">
          <div className="truncate text-[14px] font-semibold">{issue.subject}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
            <StatusBadge name={issue.status.name} />
            <span className="truncate">#{issue.id} · {issue.project.name}</span>
          </div>
        </div>
        {tag}
      </button>
      <PinButton id={issue.id} pinned={pinned} onToggle={onPin} />
    </div>
  );
}

/* ---------------- Крок 2: скільки і що робив ---------------- */

export function LogDetails({ ctx, issue, date, from }: { ctx: PopupCtx; issue: Issue; date?: string; from?: 'tasks' | 'day' }): ReactElement {
  // Вибір задачі пам’ятає, що відкрито з екрана дня
  const toPick = (): void => (from === 'day' ? ctx.go.pick(date, true) : ctx.go.pick(date));
  // Відкрито з вкладки «Таски» — туди й повертаємось
  const back = from === 'tasks' ? ctx.go.tasks : toPick;
  const s = ctx.settings;
  const toast = useToast();
  const now = new Date();
  const today = todayISO(now);
  const open = openDates(now, s.rules, s.workdays, date);
  // Сьогодні завжди відкрите (місяць закривається лише в наступному місяці), тому дефолт — сьогодні
  const [day, setDay] = useState<string>(date && open.includes(date) ? date : today);
  const norm = normAfterAbsences(day, statsConfig(s, ctx.absences));
  const [hours, setHours] = useState<number>(1);
  const { pinned, toggle: togglePin } = usePinned();
  const [comment, setComment] = useState('');
  const [activities, setActivities] = useState<Activity[]>([]);
  const [activityId, setActivityId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recent = ctx.recent ?? [];
  const quick = useQuickHours(s, recent);

  useEffect(() => {
    getActivities(s)
      .then((list) => {
        setActivities(list);
        const remembered = s.form.rememberActivity ? ctx.meta.lastActivityId : null;
        const def = list.find((a) => a.id === remembered) ?? list.find((a) => a.is_default) ?? list[0];
        setActivityId(def?.id ?? null);
      })
      .catch(() => setActivities([]));
  }, [s, ctx.meta.lastActivityId]);

  const parts = splitHours(hours, s.rules.maxPerEntry);
  const dayEntries = entriesOn(ctx, day);
  const before = sumHours(dayEntries);
  // Недавні коментарі до цієї задачі — щоб не набирати те саме
  const comments = [...new Set([...recent].sort((a, b) => b.id - a.id).filter((e) => e.issue?.id === issue.id).map((e) => e.comments.trim()))].filter(Boolean).slice(0, 3);
  const canSave = hours > 0 && open.includes(day) && !saving;

  const save = async (): Promise<void> => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const created = await createEntries(s, {
        issue_id: issue.id, spent_on: day, activity_id: activityId ?? undefined, comments: comment.trim(),
      }, hours);
      if (activityId !== null) await updateMeta({ lastActivityId: activityId });
      await sendMessage({ type: 'entriesChanged' });
      await ctx.reload(false);
      if (from === 'tasks') ctx.go.tasks();
      else if (from === 'day') ctx.go.day(date as string); // з екрана дня дата є завжди
      else ctx.go.overview();
      toast({
        text: tr('Залоговано {0} год на #{1}', formatHours(hours), issue.id),
        duration: s.form.undoSeconds * 1000,
        undo: async () => {
          await deleteEntries(s, created.map((c) => c.id));
          await sendMessage({ type: 'entriesChanged' });
          await ctx.reload(false);
        },
      });
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  return (
    <>
      <ScreenHeader
        title={issue.subject} onBack={back}
        sub={<><IssueIdButton id={issue.id} /><span className="truncate">{issue.project.name}</span><StatusBadge name={issue.status.name} /></>}
        right={<>
          <PinButton id={issue.id} pinned={new Set(pinned).has(issue.id)} onToggle={togglePin} />
          <button type="button" title={tr('Змінити задачу')} onClick={toPick} className="press h-8 rounded-[11px] px-2 text-[13px] font-semibold text-accent hover:bg-accent-bg cursor-pointer">{tr('Змінити')}</button>
        </>}
      />
      <div className="scroll-thin flex grow flex-col gap-3.5 overflow-y-auto px-4 pb-4">
        <HoursPicker hours={hours} onChange={setHours} step={s.form.step} quick={quick} toNorm={round2(norm - before)}>
          {parts.length > 1 && (
            <div className="anim-expand rounded-xl bg-warn-bg px-3 py-1.5 text-[12px] text-warn">{trx('Максимум {0} год за запис — збережу як {1}', formatHours(s.rules.maxPerEntry), parts.map(formatHours).join(' + '))}</div>
          )}
        </HoursPicker>

        <CommentField value={comment} onChange={setComment} onSubmit={() => void save()} recent={comments} />

        <div className="flex flex-col gap-[7px]">
          <BlockTitle>{tr('Коли й тип роботи')}</BlockTitle>
          <DayChips open={open} day={day} today={today} onPick={setDay} />
          {activities.length > 0 && (
            <select
              aria-label={tr('Активність')}
              value={String(activityId) /* список показується лише після вибору активності за замовчуванням */}
              onChange={(e) => setActivityId(Number(e.target.value))}
              className={ACTIVITY_SELECT}
            >
              {activities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
        </div>

        {error && <div role="alert" className="anim-expand rounded-xl bg-bad-bg px-3.5 py-2.5 text-[13px] text-bad">{error}</div>}
      </div>
      <Footer>
        <DayResult day={day} today={today} entries={dayEntries.map((e) => e.hours)} added={hours} norm={norm} full={s.normHours} />
        <Button size="lg" variant="primary" disabled={!canSave} onClick={() => void save()}>
          {saving ? <Spinner size={14} /> : null}{tr('Зберегти {0} год', formatHours(hours))}</Button>
      </Footer>
    </>
  );
}

/* ---------------- Спільне для форми логування і редагування запису ---------------- */

/** Поле активності: форма логування й «Змінити запис» */
export const ACTIVITY_SELECT = 'h-10 w-full rounded-xl border-0 bg-card px-3 text-[14px] cursor-pointer';

/** Що вийде за день: міні-кільце й «Сьогодні стане 8 з 8 год». */
export function DayResult({ day, today, entries, added, norm, full }: {
  day: string; today: string;
  /** Години записів, що вже є (без того, що додаємо чи змінюємо) */
  entries: number[];
  added: number; norm: number; full: number;
}): ReactElement {
  const total = round2(entries.reduce((a, h) => a + h, 0) + added);
  const result = tr('{0} з {1} год', formatHours(total), formatHours(norm));
  const title = tr('{0} стане', dayLabel(day, today));
  return (
    <>
      <DayRing size={46} width={6} full={full} parts={[...entries, added]} away={round2(Math.max(0, full - norm))} done={total >= norm} label={`${title} ${result}`} />
      <span className="grow text-[13px] leading-tight">
        {title}<br />
        <b className={cx('text-[15px]', total > norm ? 'text-warn' : total === norm && 'text-good')}>{result}</b>
      </span>
    </>
  );
}

/** 4 швидкі значення годин: свої з налаштувань або найчастіші (мінімум 2, інакше стандартні). */
export function useQuickHours(s: Settings, recent: TimeEntry[]): number[] {
  return useMemo(() => {
    if (s.form.quickMode === 'custom') return s.form.customValues.slice(0, 4);
    const f = frequentHours(recent, 4);
    return f.length >= 2 ? f : [0.5, 1, 2, 4];
  }, [recent, s.form]);
}

/** Години великим числом з −/+ і швидкими значеннями; children — підказка під ними. */
export function HoursPicker({ hours, onChange, step, quick, toNorm, children }: {
  hours: number; onChange: (h: number) => void; step: number; quick: number[];
  /** Скільки бракує до норми дня — кнопка «До норми» (лише якщо бракує) */
  toNorm: number;
  children?: ReactNode;
}): ReactElement {
  const [text, setText] = useState(formatHours(hours));
  const set = (h: number): void => {
    const v = Math.max(0, round2(h));
    onChange(v);
    setText(formatHours(v));
  };
  return (
    <div className="flex shrink-0 flex-col items-center gap-3.5 rounded-2xl bg-card p-4">
      <div className="flex w-full items-center justify-between">
        <RoundBtn label={tr('Менше')} onClick={() => set(hours - step)}><Minus size={20} /></RoundBtn>
        <label className="flex flex-col items-center">
          <input
            value={text}
            inputMode="decimal"
            aria-label={tr('Години')}
            onChange={(e) => {
              setText(e.target.value);
              const n = Number(e.target.value.replace(',', '.'));
              if (Number.isFinite(n) && n >= 0) onChange(round2(n));
            }}
            onBlur={() => setText(formatHours(hours))}
            className="w-[150px] border-0 bg-transparent text-center text-[52px] leading-none font-bold tracking-[-0.03em] tabular-nums outline-none"
          />
          <span className="text-[12px] text-muted">{tr('години')}</span>
        </label>
        <RoundBtn label={tr('Більше')} onClick={() => set(hours + step)}><Plus size={20} /></RoundBtn>
      </div>
      <div className="flex w-full gap-1.5">
        {quick.map((h) => (
          <button
            key={h} type="button" onClick={() => set(h)}
            className={cx('press h-9 min-w-0 flex-1 rounded-[11px] text-[14px] font-semibold cursor-pointer', hours === h ? 'bg-accent-bg text-accent' : 'bg-chip hover:bg-hover')}
          >
            {formatHours(h)}
          </button>
        ))}
        {toNorm > 0 && (
          <button
            type="button" onClick={() => set(toNorm)}
            className={cx('press h-9 flex-[2] rounded-[11px] px-2 text-[14px] font-semibold whitespace-nowrap cursor-pointer', hours === toNorm ? 'bg-accent-bg text-accent' : 'bg-chip hover:bg-hover')}
          >
            {tr('До норми · {0}', formatHours(toNorm))}
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

/** «Що робив?»; Ctrl/⌘+Enter — зберегти. */
export function CommentField({ value, onChange, onSubmit, recent = [] }: {
  value: string; onChange: (v: string) => void; onSubmit: () => void;
  /** Недавні коментарі — підставити кліком */
  recent?: string[];
}): ReactElement {
  return (
    <div className="flex shrink-0 flex-col gap-[7px]">
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[12px] font-semibold text-muted">{tr('Що робив?')}</span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        placeholder={tr('Коротко про роботу')}
        className="resize-none rounded-2xl border-0 bg-card px-3.5 py-3 text-[14px] outline-none transition-shadow duration-200 placeholder:text-muted/70 focus:ring-4 focus:ring-accent/20"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onSubmit();
        }}
      />
    </label>
      {recent.length > 0 && (
        <div className="flex gap-1.5">
          {recent.map((c) => (
            <button key={c} type="button" title={c} onClick={() => onChange(c)} className="press h-[30px] min-w-0 truncate rounded-[11px] bg-card px-[11px] text-[12px] font-semibold hover:bg-accent-bg cursor-pointer">{c}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Вибір дати серед відкритих днів. */
export function DayChips({ open, day, today, onPick }: { open: string[]; day: string; today: string; onPick: (d: string) => void }): ReactElement {
  return (
    <div className="flex overflow-x-auto rounded-xl bg-chip p-[3px]" role="radiogroup" aria-label={tr('Дата')}>
      {open.map((d) => (
        <button
          key={d} type="button" role="radio" aria-checked={day === d} onClick={() => onPick(d)}
          className={cx('press h-[30px] flex-1 rounded-[9px] px-3 text-[13px] font-semibold whitespace-nowrap cursor-pointer', day === d ? 'bg-card shadow' : 'text-muted hover:text-fg')}
        >
          {dayLabel(d, today)}
        </button>
      ))}
    </div>
  );
}

function RoundBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }): ReactElement {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="press flex h-[46px] w-[46px] items-center justify-center rounded-full bg-chip hover:bg-accent-bg hover:text-accent cursor-pointer">
      {children}
    </button>
  );
}
