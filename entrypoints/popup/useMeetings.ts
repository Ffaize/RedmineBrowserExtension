import { useEffect, useMemo, useState } from 'react';
import type { Activity, Issue } from '../../types/redmine';
import { useToast } from '../../components/Toast';
import { createEntries, deleteEntries, getActivities, resolveQuickIssue } from '../../lib/data';
import type { ISODate } from '../../lib/dates';
import { formatHours } from '../../lib/format';
import { tr } from '../../lib/i18n';
import { sendMessage } from '../../lib/messages';
import { isVisible, renderSubject, type QuickTask } from '../../lib/quickTasks';
import { errorMessage } from '../../lib/redmine';
import { sprintContext, type SprintContext } from '../../lib/sprints';
import { issueHoursOnDay } from '../../lib/stats';
import { updateMeta } from '../../lib/storage';
import { entriesNear } from './parts';
import type { PopupCtx } from './types';

export interface MeetingRow {
  task: QuickTask;
  subject: string;
  issue: Issue | null;
  state: 'loading' | 'ready' | 'missing' | 'error';
  error: string;
  /** Уже залоговано того дня */
  logged?: number;
}

type Resolved = Issue | null | { error: string };

export interface MeetingsState {
  rows: MeetingRow[];
  /** Спринт того дня, на який логуємо: вчора міг бути ще попередній */
  sprint: SprintContext;
  /** id шаблону, що саме логується */
  busy: string | null;
  /** true — залоговано; помилка — у тості */
  log: (t: QuickTask, issue: Issue, hours: number, comment: string) => Promise<boolean>;
}

/** Шаблони мітингів на обраний день: задачі в Redmine, що вже залоговано, і логування зі «Скасувати». */
export function useMeetings(ctx: PopupCtx, date: ISODate): MeetingsState {
  const s = ctx.settings;
  const toast = useToast();
  const versions = ctx.versions;
  const [resolved, setResolved] = useState<Record<string, Resolved>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);

  const sp = useMemo(() => sprintContext(date, s.sprints.schedule, versions, s.workdays), [s, versions, date]);
  const tasks = useMemo(() => s.quickTasks
    .filter((t) => isVisible(t, { date, workdayIndex: sp.workdayIndex, workdayTotal: sp.workdayTotal }))
    .map((t) => ({ task: t, subject: renderSubject(t.subject, { sprint: sp.sprint.number, version: sp.version?.name }) })), [s, sp, date]);

  useEffect(() => {
    getActivities(s).then(setActivities).catch(() => setActivities([]));
  }, [s]);

  useEffect(() => {
    for (const { task, subject } of tasks) {
      const put = (v: Resolved): void => setResolved((r) => ({ ...r, [`${task.id}:${subject}`]: v }));
      resolveQuickIssue(s, subject, task.trackerName, task.projectId).then(put).catch((e) => put({ error: errorMessage(e) }));
    }
  }, [s, tasks]);

  const near = entriesNear(ctx, date);
  const hours = useMemo(() => issueHoursOnDay(near, date), [near, date]);

  const log = async (t: QuickTask, issue: Issue, h: number, comment: string): Promise<boolean> => {
    setBusy(t.id);
    try {
      const def = activities.find((a) => a.id === ctx.meta.lastActivityId) ?? activities.find((a) => a.is_default);
      const activityId = t.activityId ?? def?.id;
      const created = await createEntries(s, { issue_id: issue.id, spent_on: date, activity_id: activityId, comments: comment }, h);
      if (activityId !== undefined && t.activityId === null) await updateMeta({ lastActivityId: activityId });
      await sendMessage({ type: 'entriesChanged' });
      await ctx.reload(false);
      toast({
        text: tr('{0}: {1} год залоговано', t.name, formatHours(h)),
        duration: s.form.undoSeconds * 1000,
        undo: async () => {
          await deleteEntries(s, created.map((c) => c.id));
          await sendMessage({ type: 'entriesChanged' });
          await ctx.reload(false);
        },
      });
      return true;
    } catch (e) {
      toast({ text: errorMessage(e), tone: 'error' });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const rows = tasks.map(({ task, subject }): MeetingRow => {
    const r = resolved[`${task.id}:${subject}`];
    if (r === undefined) return { task, subject, issue: null, state: 'loading', error: '' };
    if (r === null) return { task, subject, issue: null, state: 'missing', error: '' };
    if ('error' in r) return { task, subject, issue: null, state: 'error', error: r.error };
    return { task, subject, issue: r, state: 'ready', error: '', logged: hours.get(r.id) };
  });
  return { rows, sprint: sp, busy, log };
}
