import { useEffect, useState, type ReactElement } from 'react';
import type { Issue } from '../../types/redmine';
import { useToast } from '../../components/Toast';
import { Check, Copy, ListTodo } from '../../components/icons';
import { EmptyState } from '../../components/States';
import { Button, Spinner, cx } from '../../components/ui';
import { buildDaily, dailyItems, defaultStatus, isInProgress, issueTitle, type DailyItem } from '../../lib/asyncDaily';
import { getEntries, getIssuesByIds, getMe, getMyTasks } from '../../lib/data';
import { formatDayShort } from '../../lib/dates';
import { formatHours, plural } from '../../lib/format';
import { errorMessage } from '../../lib/redmine';
import { loadDailyDraft, saveDailyDraft, type DailyDraft } from '../../lib/storage';
import { splitByAssignee } from '../../lib/taskActions';
import { Footer, ScreenHeader } from './parts';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';

const EMPTY: DailyDraft = { status: {}, blockers: {}, plan: {} };
const FIELD = 'w-full rounded-xl border-0 bg-input px-3 py-2 text-[12px] text-fg outline-none placeholder:text-muted/70 focus:ring-4 focus:ring-accent/20';

/**
 * AsyncDaily за день у форматі команди: «Задача / Статус / Блокери» по вибраних задачах
 * + «План на сьогодні» (мої задачі In Progress з описом). Статус, блокери й план редагуються тут.
 */
export default function AsyncDaily({ ctx, date }: { ctx: PopupCtx; date: string }): ReactElement {
  const s = ctx.settings;
  const toast = useToast();
  const [items, setItems] = useState<DailyItem[] | null>(null);
  const [on, setOn] = useState<Set<number>>(new Set());
  const [plan, setPlan] = useState<Issue[]>([]);
  const [draft, setDraft] = useState<DailyDraft | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    const load = async (): Promise<void> => {
      const entries = await getEntries(s, date, date);
      const ids = [...new Set(entries.flatMap((e) => (e.issue ? [e.issue.id] : [])))];
      const issues = await getIssuesByIds(s, ids);
      const list = dailyItems(entries, date, new Map(issues.map((i) => [i.id, i])), s.quickTasks);
      setDraft(await loadDailyDraft(date));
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

  const d = draft ?? EMPTY;
  const statusOf = (it: DailyItem): string => d.status[it.issue.id] ?? defaultStatus(it);

  const selected = (items ?? []).filter((i) => on.has(i.issue.id));
  const report = buildDaily(
    selected.map((it) => ({ issue: it.issue, status: statusOf(it), blockers: d.blockers[it.issue.id] ?? '' })),
    plan.map((issue) => ({ issue, text: d.plan[issue.id] ?? '' })),
    s.url,
  );

  const edit = (field: keyof DailyDraft, id: number, value: string): void => {
    const next = { ...d, [field]: { ...d[field], [id]: value } };
    setDraft(next);
    void saveDailyDraft(date, next);
  };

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
              const id = it.issue.id;
              const checked = on.has(id);
              return (
                <div key={id} className="border-t border-line first:border-t-0">
                  <button
                    type="button" role="checkbox" aria-checked={checked} aria-label={`#${id}`}
                    onClick={() => toggle(id)}
                    className="flex w-full cursor-pointer items-start gap-3 px-3.5 py-2.5 text-left hover:bg-hover"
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
                  {checked && (
                    <div className="flex flex-col gap-1.5 px-3.5 pb-3 pl-[44px]">
                      <textarea
                        rows={2} value={statusOf(it)} onChange={(e) => edit('status', id, e.target.value)}
                        aria-label={tr('Статус #{0}', id)} placeholder={tr('Коротко про статус')}
                        className={cx(FIELD, 'resize-y')}
                      />
                      <input
                        value={d.blockers[id] ?? ''} onChange={(e) => edit('blockers', id, e.target.value)}
                        aria-label={tr('Блокери #{0}', id)} placeholder={tr('Блокери, якщо є')}
                        className={cx(FIELD, 'h-8')}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {plan.length > 0 && (
          <div className="shrink-0">
            <div className="mb-1.5 px-1 text-[12px] font-medium text-muted">{tr('План на сьогодні')}</div>
            <div className="flex flex-col gap-2.5 rounded-2xl bg-card px-3.5 py-3">
              {plan.map((issue) => (
                <div key={issue.id} className="flex flex-col gap-1.5">
                  <span className="truncate text-[13px] font-medium">{issueTitle(issue)}</span>
                  <input
                    value={d.plan[issue.id] ?? ''} onChange={(e) => edit('plan', issue.id, e.target.value)}
                    aria-label={tr('План #{0}', issue.id)} placeholder={tr('Що робитиму')}
                    className={cx(FIELD, 'h-8')}
                  />
                </div>
              ))}
            </div>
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
