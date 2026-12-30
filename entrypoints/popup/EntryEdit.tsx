import { useEffect, useState, type ReactElement } from 'react';
import type { Activity, Issue, TimeEntry, TimeEntryUpdate } from '../../types/redmine';
import { StatusBadge } from '../../components/StatusBadge';
import { useToast } from '../../components/Toast';
import { Button, Spinner, cx } from '../../components/ui';
import { createEntries, deleteEntries, entryValues, getActivities, getIssuesByIds, updateEntry } from '../../lib/data';
import { normAfterAbsences } from '../../lib/absences';
import { todayISO } from '../../lib/dates';
import { formatHours, round2 } from '../../lib/format';
import { sendMessage } from '../../lib/messages';
import { statsConfig } from '../../lib/notifications';
import { errorMessage } from '../../lib/redmine';
import { openDates } from '../../lib/rules';
import { hoursByDay } from '../../lib/stats';
import { CommentField, DayChips, HoursPicker, dayLabel, useQuickHours } from './LogFlow';
import { Footer, ScreenHeader, entriesNear } from './parts';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

/**
 * Змінити або видалити запис часу. Відкривається кліком по сегменту дня
 * лише для відкритих днів, тож дата запису — серед `openDates`.
 */
export default function EntryEdit({ ctx, entry, fromDay }: { ctx: PopupCtx; entry: TimeEntry; fromDay?: boolean }): ReactElement {
  // Відкрито з екрана дня — туди й повертаємось (на день, з якого відкрили)
  const back = fromDay ? () => ctx.go.day(entry.spent_on) : ctx.go.overview;
  const s = ctx.settings;
  const toast = useToast();
  const now = new Date();
  const today = todayISO(now);
  const open = openDates(now, s.rules, s.workdays, entry.spent_on);
  // Екран відкривається кліком по сегменту, а тижні показуються лише після завантаження записів (recent — у тому ж запиті)
  const recent = ctx.recent as TimeEntry[];
  const quick = useQuickHours(s, recent);

  const [day, setDay] = useState(entry.spent_on);
  const norm = normAfterAbsences(day, statsConfig(s, ctx.absences));
  const [hours, setHours] = useState(entry.hours);
  const [comment, setComment] = useState(entry.comments);
  const [activityId, setActivityId] = useState(entry.activity.id);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [issue, setIssue] = useState<Issue | null>(null);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getActivities(s).then(setActivities).catch(() => setActivities([]));
    if (entry.issue) {
      getIssuesByIds(s, [entry.issue.id]).then((l) => setIssue(l[0] ?? null)).catch(() => undefined);
    }
  }, [s, entry.issue]);

  // Неактивна (або ще не завантажена) активність запису теж має бути у списку
  const options: Activity[] = activities.some((a) => a.id === entry.activity.id) ? activities : [entry.activity, ...activities];

  const patch: TimeEntryUpdate = {};
  if (hours !== entry.hours) patch.hours = hours;
  if (day !== entry.spent_on) patch.spent_on = day;
  if (activityId !== entry.activity.id) patch.activity_id = activityId;
  if (comment.trim() !== entry.comments) patch.comments = comment.trim();
  const changed = Object.keys(patch).length > 0;
  const tooMuch = hours > s.rules.maxPerEntry;
  const canSave = changed && hours > 0 && !tooMuch && busy === null;

  const byDay = hoursByDay(entriesNear(ctx, day));
  const dayTotal = round2((byDay.get(day) ?? 0) - (day === entry.spent_on ? entry.hours : 0) + hours);

  const done = async (): Promise<void> => {
    await sendMessage({ type: 'entriesChanged' });
    await ctx.reload(false);
  };

  const save = async (): Promise<void> => {
    if (!canSave) return;
    setBusy('save');
    setError(null);
    try {
      await updateEntry(s, entry.id, patch);
      await done();
      back();
      toast({
        text: tr('Запис змінено'),
        duration: s.form.undoSeconds * 1000,
        undo: async () => {
          await updateEntry(s, entry.id, entryValues(entry));
          await done();
        },
      });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  };

  const remove = async (): Promise<void> => {
    setBusy('delete');
    setError(null);
    try {
      await deleteEntries(s, [entry.id]);
      await done();
      back();
      toast({
        text: tr('Видалено {0} год', formatHours(entry.hours)),
        duration: s.form.undoSeconds * 1000,
        undo: async () => {
          await createEntries(s, {
            ...(entry.issue ? { issue_id: entry.issue.id } : { project_id: entry.project.id }),
            spent_on: entry.spent_on, activity_id: entry.activity.id, comments: entry.comments,
          }, entry.hours);
          await done();
        },
      });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  };

  return (
    <>
      <ScreenHeader title={tr('Змінити запис')} sub={tr('{0} год · {1}', formatHours(entry.hours), dayLabel(entry.spent_on, today))} onBack={back} />
      <div className="scroll-thin flex grow flex-col gap-4 overflow-y-auto px-4 pb-4">
        <div className="rounded-2xl bg-card px-3.5 py-3">
          <div className="truncate text-[13px] font-semibold">
            {entry.issue ? (issue?.subject ?? `#${entry.issue.id}`) : tr('Без задачі')}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
            {issue && <StatusBadge name={issue.status.name} />}
            <span className="truncate">{entry.issue ? `#${entry.issue.id} · ` : ''}{entry.project.name}</span>
          </div>
        </div>

        <HoursPicker hours={hours} onChange={setHours} step={s.form.step} quick={quick}>
          {tooMuch && (
            <div className="anim-expand rounded-xl bg-warn-bg px-3 py-1.5 text-[12px] text-warn">
              {tr('Максимум {0} год за запис — решту залогуй окремим записом', formatHours(s.rules.maxPerEntry))}
            </div>
          )}
        </HoursPicker>

        <CommentField value={comment} onChange={setComment} onSubmit={() => void save()} />

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[12px] text-muted">
          <DayChips open={open} day={day} today={today} onPick={setDay} />
          <select
            aria-label={tr('Активність')}
            value={String(activityId)}
            onChange={(e) => setActivityId(Number(e.target.value))}
            className="h-7 max-w-[150px] rounded-full border-0 bg-transparent px-2 text-[12px] font-semibold text-muted hover:bg-hover cursor-pointer"
          >
            {options.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>

        {error && <div role="alert" className="anim-expand rounded-xl bg-bad-bg px-3.5 py-2.5 text-[13px] text-bad">{error}</div>}
      </div>
      <Footer>
        <Button variant="danger" disabled={busy !== null} onClick={() => void remove()}>
          {busy === 'delete' ? <Spinner size={14} /> : null}{tr('Видалити')}
        </Button>
        <span className="grow text-right text-[13px] text-muted">
          {trx('{0} стане', dayLabel(day, today))}{' '}<b className={cx(dayTotal > norm ? 'text-warn' : 'text-fg')}>{formatHours(dayTotal)}</b> / {formatHours(norm)}
        </span>
        <Button variant="primary" disabled={!canSave} onClick={() => void save()}>
          {busy === 'save' ? <Spinner size={14} /> : null}{tr('Зберегти')}
        </Button>
      </Footer>
    </>
  );
}
