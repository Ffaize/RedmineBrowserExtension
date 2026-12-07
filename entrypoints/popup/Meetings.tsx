import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { Activity, Issue } from '../../types/redmine';
import { EmptyState, openOptions } from '../../components/States';
import { useToast } from '../../components/Toast';
import { Button, Spinner, TextInput, cx } from '../../components/ui';
import { Check, Users } from '../../components/icons';
import { createEntries, deleteEntries, getActivities, resolveQuickIssue } from '../../lib/data';
import { todayISO } from '../../lib/dates';
import { formatHours, parseHours } from '../../lib/format';
import { sendMessage } from '../../lib/messages';
import { describeTask, isVisible, missingFields, rangeHours, renderSubject, type QuickTask } from '../../lib/quickTasks';
import { errorMessage } from '../../lib/redmine';
import { issueHoursOnDay } from '../../lib/stats';
import { updateMeta } from '../../lib/storage';
import { ScreenHeader } from './parts';
import type { PopupCtx } from './types';

type Resolved = Issue | null | 'loading' | { error: string };

export default function Meetings({ ctx }: { ctx: PopupCtx }): ReactElement {
  const s = ctx.settings;
  const toast = useToast();
  const now = new Date();
  const today = todayISO(now);
  const sp = ctx.sprint;
  const [resolved, setResolved] = useState<Record<string, Resolved>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);

  const tasks = useMemo(() => {
    if (!sp) return [];
    return s.quickTasks
      .filter((t) => isVisible(t, { date: today, workdayIndex: sp.workdayIndex, workdayTotal: sp.workdayTotal }))
      .map((t) => ({ task: t, subject: renderSubject(t.subject, { sprint: sp.sprint.number, version: sp.version?.name }) }));
  }, [s.quickTasks, sp, today]);

  useEffect(() => {
    getActivities(s).then(setActivities).catch(() => setActivities([]));
    for (const { task, subject } of tasks) {
      setResolved((r) => ({ ...r, [task.id]: 'loading' }));
      resolveQuickIssue(s, subject, task.trackerName, task.projectId)
        .then((i) => setResolved((r) => ({ ...r, [task.id]: i })))
        .catch((e) => setResolved((r) => ({ ...r, [task.id]: { error: errorMessage(e) } })));
    }
  }, [s, tasks]);

  const logged = useMemo(() => issueHoursOnDay(ctx.recent ?? [], today), [ctx.recent, today]);
  // Сьогодні завжди відкрите для логування (інваріант lib/rules, див. tests/libEdges)

  const log = async (t: QuickTask, issue: Issue, hours: number, comment: string): Promise<void> => {
    setBusy(t.id);
    try {
      const def = activities.find((a) => a.id === ctx.meta.lastActivityId) ?? activities.find((a) => a.is_default);
      const activityId = t.activityId ?? def?.id;
      const created = await createEntries(s, { issue_id: issue.id, spent_on: today, activity_id: activityId, comments: comment }, hours);
      if (activityId !== undefined && t.activityId === null) await updateMeta({ lastActivityId: activityId });
      await sendMessage({ type: 'entriesChanged' });
      await ctx.reload(false);
      setExpanded(null);
      toast({
        text: `${t.name}: ${formatHours(hours)} год залоговано`,
        duration: s.form.undoSeconds * 1000,
        undo: async () => {
          await deleteEntries(s, created.map((c) => c.id));
          await sendMessage({ type: 'entriesChanged' });
          await ctx.reload(false);
        },
      });
    } catch (e) {
      toast({ text: errorMessage(e), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const available = tasks.filter(({ task }) => {
    const r = resolved[task.id];
    return r === undefined || r === 'loading' || (r !== null && 'id' in r);
  });
  const missing = tasks.filter(({ task }) => resolved[task.id] === null);
  const failed = tasks.flatMap(({ task }) => {
    const r = resolved[task.id];
    return typeof r === 'object' && r !== null && 'error' in r ? [{ task, error: r.error }] : [];
  });

  return (
    <>
      <ScreenHeader
        title="Мітинги"
        sub={sp ? `Спринт ${sp.sprint.number} · день ${sp.workdayIndex} з ${sp.workdayTotal} · логується на сьогодні` : undefined}
        onBack={ctx.go.overview}
      />
      <div className="scroll-thin flex grow flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-4">
        {tasks.length === 0 && (
          <EmptyState
            icon={<Users size={20} />} title="Немає шаблонів для сьогодні" text="Додай шаблони мітингів або зміни, у які дні вони показуються."
            action={<Button size="sm" onClick={() => openOptions('meetings')}>Налаштувати</Button>}
          />
        )}
        {available.length > 0 && (
          <div className="overflow-hidden rounded-2xl bg-card">
            {available.map(({ task, subject }) => {
              const r = resolved[task.id];
              const issue = r && r !== 'loading' && 'id' in r ? r : null;
              return (
                <TaskRow
                  key={task.id}
                  task={task}
                  subject={subject}
                  issue={issue}
                  loading={r === undefined || r === 'loading'}
                  loggedHours={issue ? logged.get(issue.id) : undefined}
                  expanded={expanded === task.id}
                  busy={busy === task.id}
                  disabled={busy !== null && busy !== task.id}
                  onExpand={() => setExpanded(expanded === task.id ? null : task.id)}
                  // кнопка логування вимкнена, поки задачу не знайдено (!issue)
                  onLog={(h, c) => log(task, issue as Issue, h, c)}
                />
              );
            })}
          </div>
        )}
        {failed.map(({ task, error }) => (
          <div key={task.id} className="text-[12px] text-bad">
            {task.name}: {error}
          </div>
        ))}
        {missing.length > 0 && (
          <div className="text-[12px] leading-relaxed text-muted">
            Ще немає задач: {missing.map(({ task, subject }) => `${task.name} (${subject})`).join(', ')}.{' '}
            <button type="button" className="font-semibold text-accent cursor-pointer" onClick={() => openOptions('meetings')}>Шаблони</button>
          </div>
        )}
      </div>
    </>
  );
}

function TaskRow({
  task, subject, issue, loading, loggedHours, expanded, busy, disabled, onExpand, onLog,
}: {
  task: QuickTask; subject: string; issue: Issue | null; loading: boolean; loggedHours?: number;
  expanded: boolean; busy: boolean; disabled: boolean;
  onExpand: () => void; onLog: (hours: number, comment: string) => Promise<void>;
}): ReactElement {
  const missing = missingFields(task);
  const oneClick = missing.length === 0;
  const [hoursText, setHoursText] = useState(task.hours ? formatHours(task.hours) : '');
  const [comment, setComment] = useState(task.comment);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const hours = missing.includes('range') ? rangeHours(from, to) : missing.includes('hours') ? parseHours(hoursText) : task.hours;
  const ready = hours !== null && hours > 0 && comment.trim() !== '';

  const click = (): void => {
    if (oneClick && task.hours) void onLog(task.hours, task.comment);
    else onExpand();
  };

  return (
    <div className="border-t border-line px-3 py-2.5 first:border-t-0">
      <div className="flex items-center gap-3">
        <div className="min-w-0 grow">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold">
            {task.name}
            {loggedHours !== undefined && (
              <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-good"><Check size={12} />{formatHours(loggedHours)}</span>
            )}
          </div>
          <div className="truncate text-[12px] text-muted" title={issue ? `#${issue.id} ${issue.subject}` : subject}>
            {describeTask(task)}
          </div>
        </div>
        <Button size="sm" variant={oneClick ? 'primary' : 'secondary'} disabled={disabled || loading || busy || !issue} onClick={click}>
          {busy || loading ? <Spinner size={12} /> : null}
          {oneClick ? 'Залогувати' : expanded ? 'Сховати' : 'Залогувати…'}
        </Button>
      </div>
      {expanded && !oneClick && (
        <div className="mt-2.5 flex flex-col gap-2">
          {missing.includes('hours') && (
            <div className="flex items-center gap-1.5">
              {[0.25, 0.5, 1, 1.5, 2].map((h) => (
                <button
                  key={h} type="button" onClick={() => setHoursText(formatHours(h))}
                  className={cx('h-7 rounded-lg px-2.5 text-[12px] font-semibold cursor-pointer', parseHours(hoursText) === h ? 'bg-accent-bg text-accent' : 'bg-chip hover:bg-hover')}
                >
                  {formatHours(h)}
                </button>
              ))}
              <TextInput className="h-7 w-16 text-[12px]" value={hoursText} onChange={(e) => setHoursText(e.target.value)} placeholder="год" aria-label="Години" />
            </div>
          )}
          {missing.includes('range') && (
            <div className="flex items-center gap-2 text-[12px] text-muted">
              з <TextInput type="time" className="h-8 w-[96px]" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="З" />
              до <TextInput type="time" className="h-8 w-[96px]" value={to} onChange={(e) => setTo(e.target.value)} aria-label="До" />
              {hours !== null && <b className="text-fg">= {formatHours(hours)} год</b>}
            </div>
          )}
          {missing.includes('comment') && (
            <TextInput value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Коментар" aria-label="Коментар" autoFocus />
          )}
          <Button size="sm" variant="primary" className="self-end" disabled={!ready || busy} onClick={() => hours && void onLog(hours, comment.trim())}>
            Залогувати {hours ? `${formatHours(hours)} год` : ''}
          </Button>
        </div>
      )}
    </div>
  );
}
