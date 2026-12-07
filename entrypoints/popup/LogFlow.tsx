import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { Activity, Issue } from '../../types/redmine';
import { useDebounced } from '../../components/hooks';
import { Minus, Plus, Search } from '../../components/icons';
import { useToast } from '../../components/Toast';
import { Button, Spinner, cx } from '../../components/ui';
import { createEntries, deleteEntries, getActivities, getIssuesByIds, getUpdatedToday, searchIssues } from '../../lib/data';
import { addDays, formatDayShort, todayISO } from '../../lib/dates';
import { formatHours, round2 } from '../../lib/format';
import { sendMessage } from '../../lib/messages';
import { errorMessage } from '../../lib/redmine';
import { openDates, splitHours } from '../../lib/rules';
import { frequentHours, hoursByDay, inRange, issueHoursOnDay, recentIssueIds } from '../../lib/stats';
import { updateMeta } from '../../lib/storage';
import { Footer, ScreenHeader } from './parts';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

/* ---------------- Крок 1: на що логуємо ---------------- */

export function LogPick({ ctx, date }: { ctx: PopupCtx; date?: string }): ReactElement {
  const s = ctx.settings;
  const today = todayISO();
  const [query, setQuery] = useState('');
  const q = useDebounced(query, 300);
  const [found, setFound] = useState<Issue[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [known, setKnown] = useState<Map<number, Issue>>(new Map());
  const [updated, setUpdated] = useState<Issue[] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  const recent = ctx.recent ?? [];
  const todayHours = useMemo(() => issueHoursOnDay(recent, today), [recent, today]);
  const recentIds = useMemo(
    () => recentIssueIds(inRange(recent, addDays(today, -s.form.recentDays), today)),
    [recent, today, s.form.recentDays],
  );

  useEffect(() => {
    getIssuesByIds(s, recentIds.slice(0, 100))
      .then((list) => setKnown(new Map(list.map((i) => [i.id, i]))))
      .catch(() => undefined);
    getUpdatedToday(s).then(setUpdated).catch(() => setUpdated([]));
  }, [s, recentIds]);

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

  const pick = (i: Issue): void => ctx.go.details(i, date);

  const loggedToday = [...todayHours.keys()].map((id) => known.get(id)).filter((i): i is Issue => Boolean(i));
  const shown = new Set(loggedToday.map((i) => i.id));
  const updatedList = (updated ?? []).filter((i) => !shown.has(i.id));
  updatedList.forEach((i) => shown.add(i.id));
  const recentList = recentIds.map((id) => known.get(id)).filter((i): i is Issue => Boolean(i) && !shown.has((i as Issue).id));

  return (
    <>
      <ScreenHeader title={tr('На що логуємо?')} sub={date && date !== today ? tr('на {0}', formatDayShort(date)) : undefined} onBack={ctx.go.overview} />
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
      <div className="scroll-thin flex grow flex-col gap-3 overflow-y-auto px-4 pb-4">
        {found !== null ? (
          <Group title={tr('Знайдено')}>
            {found.length === 0 && !searching && <div className="px-3 py-3 text-[13px] text-muted">{tr('Нічого не знайдено')}</div>}
            {found.map((i) => <IssueRow key={i.id} issue={i} hours={todayHours.get(i.id)} onClick={() => pick(i)} />)}
          </Group>
        ) : (
          <>
            {loggedToday.length > 0 && (
              <Group title={tr('Вже логував сьогодні')}>
                {loggedToday.map((i) => <IssueRow key={i.id} issue={i} hours={todayHours.get(i.id)} onClick={() => pick(i)} />)}
              </Group>
            )}
            {updated === null ? (
              <div className="flex justify-center py-4"><Spinner /></div>
            ) : updatedList.length > 0 && (
              <Group title={tr('Оновлені сьогодні')}>
                {updatedList.slice(0, 8).map((i) => <IssueRow key={i.id} issue={i} onClick={() => pick(i)} />)}
              </Group>
            )}
            {recentList.length > 0 && (
              <Group title={tr('Нещодавні')}>
                {recentList.slice(0, 10).map((i) => <IssueRow key={i.id} issue={i} onClick={() => pick(i)} />)}
              </Group>
            )}
            {updated !== null && loggedToday.length + updatedList.length + recentList.length === 0 && (
              <div className="py-6 text-center text-[13px] text-muted">{tr('Знайди задачу за назвою або номером')}</div>
            )}
          </>
        )}
      </div>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <div>
      <div className="mb-1.5 px-1 text-[12px] font-medium text-muted">{title}</div>
      <div className="anim-rise overflow-hidden rounded-2xl bg-card">{children}</div>
    </div>
  );
}

function IssueRow({ issue, hours, onClick }: { issue: Issue; hours?: number; onClick: () => void }): ReactElement {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 border-t border-line px-3.5 py-2.5 text-left first:border-t-0 hover:bg-hover cursor-pointer">
      <div className="min-w-0 grow">
        <div className="truncate text-[13px] font-medium">{issue.subject}</div>
        <div className="truncate text-[12px] text-muted">#{issue.id} · {issue.project.name}</div>
      </div>
      {hours !== undefined && <span className="shrink-0 rounded-full bg-accent-bg px-2 py-0.5 text-[12px] font-semibold text-accent">{trx('{0} год', formatHours(hours))}</span>}
    </button>
  );
}

/* ---------------- Крок 2: скільки і що робив ---------------- */

export function LogDetails({ ctx, issue, date }: { ctx: PopupCtx; issue: Issue; date?: string }): ReactElement {
  const s = ctx.settings;
  const toast = useToast();
  const now = new Date();
  const today = todayISO(now);
  const open = openDates(now, s.rules, s.workdays);
  // Сьогодні завжди відкрите (місяць закривається лише в наступному місяці), тому дефолт — сьогодні
  const [day, setDay] = useState<string>(date && open.includes(date) ? date : today);
  const [hours, setHours] = useState<number>(1);
  const [hoursText, setHoursText] = useState('1');
  const [comment, setComment] = useState('');
  const [activities, setActivities] = useState<Activity[]>([]);
  const [activityId, setActivityId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recent = ctx.recent ?? [];
  const quick = useMemo(() => {
    if (s.form.quickMode === 'custom') return s.form.customValues.slice(0, 4);
    const f = frequentHours(recent, 4);
    return f.length >= 2 ? f : [0.5, 1, 2, 4];
  }, [recent, s.form]);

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

  const setH = (h: number): void => {
    const v = Math.max(0, round2(h));
    setHours(v);
    setHoursText(formatHours(v));
  };

  const parts = splitHours(hours, s.rules.maxPerEntry);
  const dayTotal = round2((hoursByDay(recent).get(day) ?? 0) + hours);
  const canSave = hours > 0 && open.includes(day) && !saving;
  const dayLabel = (d: string): string => (d === today ? tr('Сьогодні') : d === addDays(today, -1) ? tr('Вчора') : formatDayShort(d));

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
      ctx.go.overview();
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
      <ScreenHeader title={tr('Скільки і що робив?')} onBack={() => ctx.go.pick(date)} />
      <div className="scroll-thin flex grow flex-col gap-4 overflow-y-auto px-4 pb-4">
        <button type="button" onClick={() => ctx.go.pick(date)} className="rounded-2xl bg-card px-3.5 py-3 text-left hover:bg-hover cursor-pointer" title={tr('Змінити задачу')}>
          <div className="truncate text-[13px] font-semibold">{issue.subject}</div>
          <div className="truncate text-[12px] text-muted">{trx('#{0} · {1} · змінити', issue.id, issue.project.name)}</div>
        </button>

        <div className="flex flex-col items-center gap-3">
          <div className="flex items-center gap-4">
            <RoundBtn label={tr('Менше')} onClick={() => setH(hours - s.form.step)}><Minus size={20} /></RoundBtn>
            <div className="flex items-baseline gap-1">
              <input
                value={hoursText}
                inputMode="decimal"
                aria-label={tr('Години')}
                onChange={(e) => {
                  setHoursText(e.target.value);
                  const n = Number(e.target.value.replace(',', '.'));
                  if (Number.isFinite(n) && n >= 0) setHours(round2(n));
                }}
                onBlur={() => setHoursText(formatHours(hours))}
                className="w-[92px] border-0 bg-transparent text-center text-[44px] font-bold leading-none tabular-nums outline-none"
              />
              <span className="text-[15px] text-muted">{tr('год')}</span>
            </div>
            <RoundBtn label={tr('Більше')} onClick={() => setH(hours + s.form.step)}><Plus size={20} /></RoundBtn>
          </div>
          <div className="flex gap-1.5">
            {quick.map((h) => (
              <button
                key={h} type="button" onClick={() => setH(h)}
                className={cx('press h-8 min-w-[52px] rounded-full px-3 text-[13px] font-semibold cursor-pointer', hours === h ? 'bg-accent-bg text-accent' : 'bg-chip hover:bg-hover')}
              >
                {formatHours(h)}
              </button>
            ))}
          </div>
          {parts.length > 1 && (
            <div className="anim-expand rounded-xl bg-warn-bg px-3 py-1.5 text-[12px] text-warn">{trx('Максимум {0} год за запис — збережу як {1}', formatHours(s.rules.maxPerEntry), parts.map(formatHours).join(' + '))}</div>
          )}
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold">{tr('Що робив?')}</span>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={3}
            placeholder={tr('Коротко про роботу')}
            className="resize-none rounded-2xl border-0 bg-card px-3.5 py-3 text-[13px] outline-none ring-1 ring-line transition-shadow duration-200 placeholder:text-muted/70 focus:ring-4 focus:ring-accent/20"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save();
            }}
          />
        </label>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[12px] text-muted">
          <div className="flex gap-1" role="radiogroup" aria-label={tr('Дата')}>
            {open.map((d) => (
              <button
                key={d} type="button" role="radio" aria-checked={day === d} onClick={() => setDay(d)}
                className={cx('press h-7 rounded-full px-3 font-semibold cursor-pointer', day === d ? 'bg-accent-bg text-accent' : 'hover:bg-hover')}
              >
                {dayLabel(d)}
              </button>
            ))}
          </div>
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
        <span className="grow text-[13px] text-muted">{trx('{0} стане', dayLabel(day))}{' '}<b className={cx(dayTotal > s.normHours ? 'text-warn' : 'text-fg')}>{formatHours(dayTotal)}</b> / {formatHours(s.normHours)}
        </span>
        <Button variant="primary" disabled={!canSave} onClick={() => void save()}>
          {saving ? <Spinner size={14} /> : null}{tr('Зберегти')}</Button>
      </Footer>
    </>
  );
}

function RoundBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }): ReactElement {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="press flex h-11 w-11 items-center justify-center rounded-full bg-chip text-muted hover:bg-accent-bg hover:text-accent cursor-pointer">
      {children}
    </button>
  );
}
