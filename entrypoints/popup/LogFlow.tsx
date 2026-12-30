import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { Activity, Issue, TimeEntry } from '../../types/redmine';
import type { Settings } from '../../lib/settings';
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
import { frequentHours, hoursByDay, inRange, issueHoursOnDay, recentIssueIds } from '../../lib/stats';
import { updateMeta } from '../../lib/storage';
import { splitByAssignee } from '../../lib/taskActions';
import { Footer, ScreenHeader, TeamSection, entriesNear } from './parts';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

/* ---------------- Крок 1: на що логуємо ---------------- */

/** Скільки задач «На мені» показувати до «Показати всі» */
const MINE_LIMIT = 8;

export function LogPick({ ctx, date, fromDay }: { ctx: PopupCtx; date?: string; fromDay?: boolean }): ReactElement {
  const s = ctx.settings;
  const today = todayISO();
  // День, на який логуємо: від нього залежать «логував» і «оновлені»
  const day = date ?? today;
  const [query, setQuery] = useState('');
  const q = useDebounced(query, 300);
  const [found, setFound] = useState<Issue[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [known, setKnown] = useState<Map<number, Issue>>(new Map());
  const [assigned, setAssigned] = useState<{ mine: Issue[]; team: Issue[] } | null>(null);
  const [updated, setUpdated] = useState<{ mine: Issue[]; team: Issue[] } | null>(null);
  const [gitlab, setGitlab] = useState<Issue[]>([]);
  const [allMine, setAllMine] = useState(false);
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

  const pick = (i: Issue): void => (fromDay ? ctx.go.details(i, date, 'day') : ctx.go.details(i, date));
  const row = (i: Issue, hours?: number): ReactElement => (
    <IssueRow key={i.id} issue={i} hours={hours} onClick={() => pick(i)} pinned={pinnedSet.has(i.id)} onPin={togglePin} />
  );

  // Порядок: закріплені → логував цього дня → на мені → на команду → активність (GitLab, оновлені, нещодавні); без дублів
  const shown = new Set(pinnedIssues.map((i) => i.id));
  const take = (list: Issue[]): Issue[] => {
    const out = list.filter((i) => !shown.has(i.id));
    out.forEach((i) => shown.add(i.id));
    return out;
  };
  const loggedOnDay = take([...dayHours.keys()].flatMap((id) => known.get(id) ?? []));
  const mineList = take(assigned?.mine ?? []);
  const unique = (list: Issue[]): Issue[] => [...new Map(list.map((i) => [i.id, i])).values()];
  const teamList = take(unique([...(assigned?.team ?? []), ...(updated?.team ?? [])]));
  // З GitLab — лише те, що цього дня ще не логував
  const gitlabList = take(gitlab.filter((i) => !dayHours.has(i.id)));
  const updatedList = take(updated?.mine ?? []);
  const recentList = take(recentIds.flatMap((id) => known.get(id) ?? []));
  const loading = assigned === null || updated === null;

  return (
    <>
      <ScreenHeader
        title={tr('На що логуємо?')} sub={day !== today ? tr('на {0}', formatDayShort(day)) : undefined}
        onBack={fromDay ? () => ctx.go.day(day) : ctx.go.overview}
      />
      <div className="px-4 pb-2">
        <label className="flex h-11 items-center gap-2 rounded-xl bg-input px-3.5 ring-accent/20 transition-shadow duration-200 focus-within:ring-4">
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
            {found.map((i) => row(i, dayHours.get(i.id)))}
          </Group>
        ) : (
          <>
            {pinnedIssues.length > 0 && (
              <Group title={tr('Закріплені')}>
                {pinnedIssues.map((i) => row(i, dayHours.get(i.id)))}
              </Group>
            )}
            {loggedOnDay.length > 0 && (
              <Group title={loggedTitle(day, today)}>
                {loggedOnDay.map((i) => row(i, dayHours.get(i.id)))}
              </Group>
            )}
            {loading && <div className="flex justify-center py-4"><Spinner /></div>}
            {mineList.length > 0 && (
              <Group title={tr('На мені')}>
                {(allMine ? mineList : mineList.slice(0, MINE_LIMIT)).map((i) => row(i))}
                {!allMine && mineList.length > MINE_LIMIT && (
                  <button
                    type="button" onClick={() => setAllMine(true)}
                    className="w-full border-t border-line py-2 text-[12px] font-semibold text-accent hover:bg-hover cursor-pointer"
                  >
                    {tr('Показати всі ({0})', mineList.length)}
                  </button>
                )}
              </Group>
            )}
            {teamList.length > 0 && (
              <TeamSection count={teamList.length}>
                <Group title="">
                  {teamList.slice(0, MINE_LIMIT).map((i) => row(i))}
                </Group>
              </TeamSection>
            )}
            {gitlabList.length > 0 && (
              <Group title={tr('З GitLab сьогодні')}>
                {gitlabList.slice(0, 8).map((i) => row(i))}
              </Group>
            )}
            {updatedList.length > 0 && (
              <Group title={day >= today ? tr('Оновлені сьогодні') : tr('Оновлені з {0}', formatDayShort(day))}>
                {updatedList.slice(0, 8).map((i) => row(i))}
              </Group>
            )}
            {recentList.length > 0 && (
              <Group title={tr('Нещодавні')}>
                {recentList.slice(0, 10).map((i) => row(i))}
              </Group>
            )}
            {!loading && pinnedIssues.length + loggedOnDay.length + mineList.length + gitlabList.length + updatedList.length + teamList.length + recentList.length === 0 && (
              <div className="py-6 text-center text-[13px] text-muted">{tr('Знайди задачу за назвою або номером')}</div>
            )}
          </>
        )}
      </div>
    </>
  );
}

/** «Вже логував сьогодні» / «Логував вчора» / «Логував пн 30.11» */
function loggedTitle(day: string, today: string): string {
  if (day === today) return tr('Вже логував сьогодні');
  return day === addDays(today, -1) ? tr('Логував вчора') : tr('Логував {0}', formatDayShort(day));
}

function Group({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <div>
      {title && <div className="mb-1.5 px-1 text-[12px] font-medium text-muted">{title}</div>}
      <div className="anim-rise overflow-hidden rounded-2xl bg-card">{children}</div>
    </div>
  );
}

function IssueRow({ issue, hours, onClick, pinned, onPin }: {
  issue: Issue; hours?: number; onClick: () => void; pinned: boolean; onPin: (id: number) => void;
}): ReactElement {
  return (
    <div className="group/pin flex items-center border-t border-line pr-2 first:border-t-0 hover:bg-hover">
      <button type="button" onClick={onClick} className="flex min-w-0 grow items-center gap-3 py-2.5 pl-3.5 text-left cursor-pointer">
        <div className="min-w-0 grow">
          <div className="truncate text-[13px] font-medium">{issue.subject}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
            <StatusBadge name={issue.status.name} />
            <span className="truncate">#{issue.id} · {issue.project.name}</span>
          </div>
        </div>
        {hours !== undefined && <span className="shrink-0 rounded-full bg-accent-bg px-2 py-0.5 text-[12px] font-semibold text-accent">{trx('{0} год', formatHours(hours))}</span>}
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
  const dayTotal = round2((hoursByDay(entriesNear(ctx, day)).get(day) ?? 0) + hours);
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
      <ScreenHeader title={tr('Скільки і що робив?')} onBack={back} />
      <div className="scroll-thin flex grow flex-col gap-4 overflow-y-auto px-4 pb-4">
        <div className="group/pin flex items-center rounded-2xl bg-card pr-2 hover:bg-hover">
          {/* Клік будь-де міняє задачу; з клавіатури — кнопка-назва (її клік спливає сюди) */}
          <div onClick={toPick} className="min-w-0 grow px-3.5 py-3 cursor-pointer" title={tr('Змінити задачу')}>
            <button type="button" className="block w-full truncate text-left text-[13px] font-semibold cursor-pointer">{issue.subject}</button>
            <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
              <StatusBadge name={issue.status.name} />
              <IssueIdButton id={issue.id} />
              <span className="truncate">{trx('· {0} · змінити', issue.project.name)}</span>
            </div>
          </div>
          <PinButton id={issue.id} pinned={new Set(pinned).has(issue.id)} onToggle={togglePin} />
        </div>

        <HoursPicker hours={hours} onChange={setHours} step={s.form.step} quick={quick}>
          {parts.length > 1 && (
            <div className="anim-expand rounded-xl bg-warn-bg px-3 py-1.5 text-[12px] text-warn">{trx('Максимум {0} год за запис — збережу як {1}', formatHours(s.rules.maxPerEntry), parts.map(formatHours).join(' + '))}</div>
          )}
        </HoursPicker>

        <CommentField value={comment} onChange={setComment} onSubmit={() => void save()} />

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[12px] text-muted">
          <DayChips open={open} day={day} today={today} onPick={setDay} />
          {activities.length > 0 && (
            <select
              aria-label={tr('Активність')}
              value={String(activityId) /* список показується лише після вибору активності за замовчуванням */}
              onChange={(e) => setActivityId(Number(e.target.value))}
              className="h-7 max-w-[150px] rounded-full border-0 bg-transparent px-2 text-[12px] font-semibold text-muted hover:bg-hover cursor-pointer"
            >
              {activities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
        </div>

        {error && <div role="alert" className="anim-expand rounded-xl bg-bad-bg px-3.5 py-2.5 text-[13px] text-bad">{error}</div>}
      </div>
      <Footer>
        <span className="grow text-[13px] text-muted">
          {trx('{0} стане', dayLabel(day, today))}{' '}<b className={cx(dayTotal > norm ? 'text-warn' : 'text-fg')}>{formatHours(dayTotal)}</b> / {formatHours(norm)}
        </span>
        <Button variant="primary" disabled={!canSave} onClick={() => void save()}>
          {saving ? <Spinner size={14} /> : null}{tr('Зберегти')}</Button>
      </Footer>
    </>
  );
}

/* ---------------- Спільне для форми логування і редагування запису ---------------- */

/** «Сьогодні» / «Вчора» / «пн 30.11» */
export function dayLabel(d: string, today: string): string {
  return d === today ? tr('Сьогодні') : d === addDays(today, -1) ? tr('Вчора') : formatDayShort(d);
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
export function HoursPicker({ hours, onChange, step, quick, children }: {
  hours: number; onChange: (h: number) => void; step: number; quick: number[]; children?: ReactNode;
}): ReactElement {
  const [text, setText] = useState(formatHours(hours));
  const set = (h: number): void => {
    const v = Math.max(0, round2(h));
    onChange(v);
    setText(formatHours(v));
  };
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex items-center gap-4">
        <RoundBtn label={tr('Менше')} onClick={() => set(hours - step)}><Minus size={20} /></RoundBtn>
        <div className="flex items-baseline gap-1">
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
            className="w-[92px] border-0 bg-transparent text-center text-[44px] font-bold leading-none tabular-nums outline-none"
          />
          <span className="text-[15px] text-muted">{tr('год')}</span>
        </div>
        <RoundBtn label={tr('Більше')} onClick={() => set(hours + step)}><Plus size={20} /></RoundBtn>
      </div>
      <div className="flex gap-1.5">
        {quick.map((h) => (
          <button
            key={h} type="button" onClick={() => set(h)}
            className={cx('press h-8 min-w-[52px] rounded-full px-3 text-[13px] font-semibold cursor-pointer', hours === h ? 'bg-accent-bg text-accent' : 'bg-chip hover:bg-hover')}
          >
            {formatHours(h)}
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}

/** «Що робив?»; Ctrl/⌘+Enter — зберегти. */
export function CommentField({ value, onChange, onSubmit }: { value: string; onChange: (v: string) => void; onSubmit: () => void }): ReactElement {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold">{tr('Що робив?')}</span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        placeholder={tr('Коротко про роботу')}
        className="resize-none rounded-2xl border-0 bg-card px-3.5 py-3 text-[13px] outline-none ring-1 ring-line transition-shadow duration-200 placeholder:text-muted/70 focus:ring-4 focus:ring-accent/20"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onSubmit();
        }}
      />
    </label>
  );
}

/** Вибір дати серед відкритих днів. */
export function DayChips({ open, day, today, onPick }: { open: string[]; day: string; today: string; onPick: (d: string) => void }): ReactElement {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label={tr('Дата')}>
      {open.map((d) => (
        <button
          key={d} type="button" role="radio" aria-checked={day === d} onClick={() => onPick(d)}
          className={cx('press h-7 rounded-full px-3 font-semibold cursor-pointer', day === d ? 'bg-accent-bg text-accent' : 'hover:bg-hover')}
        >
          {dayLabel(d, today)}
        </button>
      ))}
    </div>
  );
}

function RoundBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }): ReactElement {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="press flex h-11 w-11 items-center justify-center rounded-full bg-chip text-muted hover:bg-accent-bg hover:text-accent cursor-pointer">
      {children}
    </button>
  );
}
