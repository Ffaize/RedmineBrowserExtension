import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { Issue } from '../../types/redmine';
import { useToast } from '../../components/Toast';
import { Check, Copy, ListTodo } from '../../components/icons';
import { EmptyState } from '../../components/States';
import { Button, Spinner, cx } from '../../components/ui';
import { buildDaily, dailyItems, isInProgress, issueTitle, type DailyItem } from '../../lib/asyncDaily';
import { getEntries, getIssuesByIds, getMe, getMyTasks } from '../../lib/data';
import { formatDayShort } from '../../lib/dates';
import { formatHours, plural } from '../../lib/format';
import { errorMessage } from '../../lib/redmine';
import { splitByAssignee } from '../../lib/taskActions';
import { Footer, ScreenHeader } from './parts';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';

/** Копіювати логи дня у форматі AsyncDaily: задачі з коментарями + план (мої задачі In Progress). */
export default function AsyncDaily({ ctx, date }: { ctx: PopupCtx; date: string }): ReactElement {
  const s = ctx.settings;
  const toast = useToast();
  const [items, setItems] = useState<DailyItem[] | null>(null);
  const [on, setOn] = useState<Set<number>>(new Set());
  const [plan, setPlan] = useState<Issue[]>([]);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    const load = async (): Promise<void> => {
      const entries = await getEntries(s, date, date);
      const ids = [...new Set(entries.flatMap((e) => (e.issue ? [e.issue.id] : [])))];
      const issues = await getIssuesByIds(s, ids);
      const list = dailyItems(entries, date, new Map(issues.map((i) => [i.id, i])), s.quickTasks);
      setItems(list);
      // Мітинги за замовчуванням вимкнені
      setOn(new Set(list.filter((i) => !i.meeting).map((i) => i.issue.id)));
    };
    load().catch(setError);
    // План не обов’язковий: збій — без плану
    Promise.all([getMyTasks(s), getMe(s)])
      .then(([tasks, me]) => setPlan(splitByAssignee(tasks, me.id).mine.filter(isInProgress)))
      .catch(() => setPlan([]));
  }, [s, date]);

  const selected = useMemo(() => (items ?? []).filter((i) => on.has(i.issue.id)), [items, on]);
  const report = useMemo(() => buildDaily(selected, plan, s.url), [selected, plan, s.url]);

  const toggle = (id: number): void => {
    const next = new Set(on);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOn(next);
  };

  const copy = async (): Promise<void> => {
    try {
      // Rich text (жирне, посилання) + простий текст для полів без форматування
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([report.html], { type: 'text/html' }),
        'text/plain': new Blob([report.text], { type: 'text/plain' }),
      })]);
      toast({ text: tr('AsyncDaily скопійовано') });
    } catch (e) {
      toast({ text: tr('Не вдалося скопіювати: {0}', errorMessage(e)), tone: 'error' });
    }
  };

  return (
    <>
      <ScreenHeader title="AsyncDaily" sub={tr('за {0}', formatDayShort(date))} onBack={ctx.go.overview} />
      <div className="scroll-thin flex grow flex-col gap-3 overflow-y-auto px-4 pb-4">
        {error !== null ? (
          <div role="alert" className="rounded-xl bg-bad-bg px-3.5 py-2.5 text-[13px] text-bad">{errorMessage(error)}</div>
        ) : items === null ? (
          <div className="flex justify-center py-6"><Spinner /></div>
        ) : items.length === 0 ? (
          <EmptyState icon={<ListTodo size={20} />} title={tr('За цей день немає записів на задачі')} text={tr('AsyncDaily збирається із записів часу на задачі — залогуй час, і тут з’явиться список.')} />
        ) : (
          // shrink-0: інакше flex стискає картку до висоти екрана й обрізає рядки замість прокрутки
          <div className="anim-rise shrink-0 overflow-hidden rounded-2xl bg-card">
            {items.map((it) => {
              const checked = on.has(it.issue.id);
              return (
                <button
                  key={it.issue.id} type="button" role="checkbox" aria-checked={checked} aria-label={`#${it.issue.id}`}
                  onClick={() => toggle(it.issue.id)}
                  className="flex w-full cursor-pointer items-start gap-3 border-t border-line px-3.5 py-2.5 text-left first:border-t-0 hover:bg-hover"
                >
                  <span className={cx('mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md transition-colors', checked ? 'bg-accent text-white' : 'ring-1 ring-line')}>
                    {checked && <Check size={12} />}
                  </span>
                  <span className="min-w-0 grow">
                    <span className="block truncate text-[13px] font-medium">{issueTitle(it.issue)}</span>
                    <span className="mt-0.5 block text-[12px] text-muted">
                      {tr('{0} год', formatHours(it.hours))}{it.meeting ? tr(' · мітинг') : ''}{it.comments.length ? ` · ${it.comments.join('; ')}` : ''}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {report.text && (
          <div className="shrink-0">
            <div className="mb-1.5 px-1 text-[12px] font-medium text-muted">{tr('Буде скопійовано')}</div>
            <pre aria-label={tr('Прев’ю')} className="rounded-2xl bg-card px-3.5 py-3 font-sans text-[12px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{report.text}</pre>
          </div>
        )}
      </div>
      <Footer>
        <span className="grow text-[13px] text-muted">{selected.length} {plural(selected.length, 'задача', 'задачі', 'задач')}{plan.length ? tr(' · план: {0}', plan.length) : ''}</span>
        <Button variant="primary" disabled={report.text === ''} onClick={() => void copy()}><Copy size={14} />{tr('Копіювати')}</Button>
      </Footer>
    </>
  );
}
