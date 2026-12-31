import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import type { Issue } from '../../types/redmine';
import { useToast } from '../../components/Toast';
import { Check, Copy, ListTodo, Search, X } from '../../components/icons';
import { EmptyState } from '../../components/States';
import { Button, IconButton, Spinner, cx } from '../../components/ui';
import { buildDaily, dailyItems, defaultStatus, isInProgress, issueTitle, type DailyItem } from '../../lib/asyncDaily';
import { getEntries, getIssuesByIds, getMe, getMyTasks, searchIssues } from '../../lib/data';
import { formatDayShort } from '../../lib/dates';
import { formatHours, plural } from '../../lib/format';
import { errorMessage } from '../../lib/redmine';
import type { Settings } from '../../lib/settings';
import { emptyDailyDraft, loadDailyDraft, saveDailyDraft, type DailyDraft } from '../../lib/storage';
import { splitByAssignee } from '../../lib/taskActions';
import { Footer, ScreenHeader } from './parts';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';

const EMPTY = emptyDailyDraft();
const FIELD = 'w-full rounded-xl border-0 bg-input px-3 py-2 text-[12px] text-fg outline-none placeholder:text-muted/70 focus:ring-4 focus:ring-accent/20';

/** Рядок блоку: задача з галочкою, кнопки праворуч, поля — під нею, коли вибрана. */
interface RowData {
  issue: Issue;
  checked: boolean;
  sub?: string;
  /** Додана вручну — можна прибрати зі списку */
  added: boolean;
}

/**
 * AsyncDaily за день у форматі команди. Два блоки з галочками:
 * «Задачі» (із записів дня + додані) зі статусом і блокерами, «План на сьогодні» (мої In Progress + додані) з описом.
 * Задачу можна знайти в Redmine і додати в будь-який блок або скопіювати з одного блоку в інший.
 */
export default function AsyncDaily({ ctx, date, onBack }: { ctx: PopupCtx; date: string; onBack: () => void }): ReactElement {
  const s = ctx.settings;
  const toast = useToast();
  const [items, setItems] = useState<DailyItem[] | null>(null);
  const [inProgress, setInProgress] = useState<Issue[]>([]);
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
    };
    load().catch(setError);
    // План не обов’язковий: збій — без задач In Progress
    Promise.all([getMyTasks(s), getMe(s)])
      .then(([tasks, me]) => setInProgress(splitByAssignee(tasks, me.id).mine.filter(isInProgress)))
      .catch(() => setInProgress([]));
  }, [s, date]);

  const d = draft ?? EMPTY;
  const save = (next: DailyDraft): void => {
    setDraft(next);
    void saveDailyDraft(date, next);
  };

  // Блок «Задачі»: записи дня (мітинги за замовчуванням вимкнені) + додані
  const logged = items ?? [];
  const byId = new Map(logged.map((it) => [it.issue.id, it]));
  const reportRows: RowData[] = [
    ...logged.map((it) => ({
      issue: it.issue, checked: d.picked[it.issue.id] ?? !it.meeting, added: false,
      sub: `${tr('{0} год', formatHours(it.hours))}${it.meeting ? tr(' · мітинг') : ''}${it.comments.length ? ` · ${it.comments.join('; ')}` : ''}`,
    })),
    // Додана задача завжди має галочку в чернетці (add ставить true)
    ...d.added.filter((i) => !byId.has(i.id)).map((issue) => ({ issue, checked: d.picked[issue.id] !== false, added: true })),
  ];
  // Блок «План»: мої In Progress + додані
  const progressIds = new Set(inProgress.map((i) => i.id));
  const planRows: RowData[] = [
    ...inProgress.map((issue) => ({ issue, checked: d.planPicked[issue.id] ?? true, added: false })),
    ...d.planAdded.filter((i) => !progressIds.has(i.id)).map((issue) => ({ issue, checked: d.planPicked[issue.id] !== false, added: true })),
  ];

  const statusOf = (i: Issue): string => {
    const it = byId.get(i.id);
    return d.status[i.id] ?? (it ? defaultStatus(it) : '');
  };
  const reportOn = reportRows.filter((r) => r.checked);
  const planOn = planRows.filter((r) => r.checked);
  const report = buildDaily(
    reportOn.map(({ issue }) => ({ issue, status: statusOf(issue), blockers: d.blockers[issue.id] ?? '' })),
    planOn.map(({ issue }) => ({ issue, text: d.plan[issue.id] ?? '' })),
    s.url,
  );

  const edit = (field: 'status' | 'blockers' | 'plan', id: number, value: string): void =>
    save({ ...d, [field]: { ...d[field], [id]: value } });
  const toggle = (field: 'picked' | 'planPicked', r: RowData): void =>
    save({ ...d, [field]: { ...d[field], [r.issue.id]: !r.checked } });
  /** Додати в блок (пошук або копія з іншого блоку): задача з’являється вибраною. */
  const add = (toPlan: boolean, issue: Issue): void => {
    const list = toPlan ? 'planAdded' : 'added';
    const picked = toPlan ? 'planPicked' : 'picked';
    save({ ...d, [list]: [...d[list].filter((i) => i.id !== issue.id), issue], [picked]: { ...d[picked], [issue.id]: true } });
  };
  const remove = (toPlan: boolean, id: number): void => {
    const list = toPlan ? 'planAdded' : 'added';
    save({ ...d, [list]: d[list].filter((i) => i.id !== id) });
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
      <ScreenHeader title="AsyncDaily" sub={tr('за {0}', formatDayShort(date))} onBack={onBack} />
      <div className="scroll-thin flex grow flex-col gap-3 overflow-y-auto px-4 pb-4">
        {error !== null ? (
          <div role="alert" className="rounded-xl bg-bad-bg px-3.5 py-2.5 text-[13px] text-bad">{errorMessage(error)}</div>
        ) : items === null ? (
          <div className="flex justify-center py-6"><Spinner /></div>
        ) : (
          <>
            <Block title={tr('Задачі')}>
              {reportRows.length === 0 ? (
                <EmptyState icon={<ListTodo size={20} />} title={tr('За цей день немає записів на задачі')} text={tr('AsyncDaily збирається із записів часу на задачі — залогуй час або додай задачу пошуком нижче.')} />
              ) : (
                <Card>
                  {reportRows.map((r) => (
                    <Row
                      key={r.issue.id} row={r} onToggle={() => toggle('picked', r)}
                      onCopy={() => add(true, r.issue)} copyLabel={tr('Додати #{0} у план', r.issue.id)} copyText={tr('+ план')}
                      onRemove={r.added ? () => remove(false, r.issue.id) : undefined}
                    >
                      <textarea
                        rows={2} value={statusOf(r.issue)} onChange={(e) => edit('status', r.issue.id, e.target.value)}
                        aria-label={tr('Статус #{0}', r.issue.id)} placeholder={tr('Коротко про статус')}
                        className={cx(FIELD, 'resize-y')}
                      />
                      <input
                        value={d.blockers[r.issue.id] ?? ''} onChange={(e) => edit('blockers', r.issue.id, e.target.value)}
                        aria-label={tr('Блокери #{0}', r.issue.id)} placeholder={tr('Блокери, якщо є')}
                        className={cx(FIELD, 'h-8')}
                      />
                    </Row>
                  ))}
                </Card>
              )}
              <AddIssue s={s} label={tr('Додати задачу в звіт')} exclude={reportRows} onPick={(i) => add(false, i)} />
            </Block>
            <Block title={tr('План на сьогодні')}>
              {planRows.length > 0 && (
                <Card>
                  {planRows.map((r) => (
                    <Row
                      key={r.issue.id} row={r} onToggle={() => toggle('planPicked', r)}
                      onCopy={() => add(false, r.issue)} copyLabel={tr('Додати #{0} у задачі', r.issue.id)} copyText={tr('+ задачі')}
                      onRemove={r.added ? () => remove(true, r.issue.id) : undefined}
                    >
                      <input
                        value={d.plan[r.issue.id] ?? ''} onChange={(e) => edit('plan', r.issue.id, e.target.value)}
                        aria-label={tr('План #{0}', r.issue.id)} placeholder={tr('Що робитиму')}
                        className={cx(FIELD, 'h-8')}
                      />
                    </Row>
                  ))}
                </Card>
              )}
              <AddIssue s={s} label={tr('Додати задачу в план')} exclude={planRows} onPick={(i) => add(true, i)} />
            </Block>
          </>
        )}
        {report.text && (
          <Block title={tr('Буде скопійовано')}>
            <pre aria-label={tr('Прев’ю')} className="rounded-2xl bg-card px-3.5 py-3 font-sans text-[12px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{report.text}</pre>
          </Block>
        )}
      </div>
      <Footer>
        <span className="grow text-[13px] text-muted">{reportOn.length} {plural(reportOn.length, 'задача', 'задачі', 'задач')}{planOn.length ? tr(' · план: {0}', planOn.length) : ''}</span>
        <Button variant="primary" disabled={report.text === ''} onClick={() => void copy()}><Copy size={14} />{tr('Копіювати')}</Button>
      </Footer>
    </>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    // shrink-0: інакше flex стискає блок до висоти екрана й обрізає рядки замість прокрутки
    <section className="anim-rise flex shrink-0 flex-col gap-2">
      <div className="px-1 text-[12px] font-medium text-muted">{title}</div>
      {children}
    </section>
  );
}

function Card({ children }: { children: ReactNode }): ReactElement {
  return <div className="overflow-hidden rounded-2xl bg-card">{children}</div>;
}

function Row({ row, onToggle, onCopy, copyLabel, copyText, onRemove, children }: {
  row: RowData; onToggle: () => void; onCopy: () => void; copyLabel: string; copyText: string; onRemove?: () => void; children: ReactNode;
}): ReactElement {
  const { issue, checked, sub } = row;
  return (
    <div className="border-t border-line first:border-t-0">
      <div className="flex items-start gap-1 pr-2 hover:bg-hover">
        <button
          type="button" role="checkbox" aria-checked={checked} aria-label={`#${issue.id}`} onClick={onToggle}
          className="flex min-w-0 grow cursor-pointer items-start gap-3 py-2.5 pl-3.5 text-left"
        >
          <span className={cx('mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md transition-colors', checked ? 'bg-accent text-on-accent' : 'ring-1 ring-line')}>
            {checked && <Check size={12} />}
          </span>
          <span className="min-w-0 grow">
            <span className="block truncate text-[13px] font-medium">{issueTitle(issue)}</span>
            {sub && <span className="mt-0.5 block text-[12px] text-muted">{sub}</span>}
          </span>
        </button>
        <button
          type="button" aria-label={copyLabel} title={copyLabel} onClick={onCopy}
          className="press mt-2 shrink-0 cursor-pointer rounded-lg px-1.5 py-0.5 text-[12px] font-semibold text-accent hover:bg-chip"
        >
          {copyText}
        </button>
        {onRemove && (
          <IconButton label={tr('Прибрати #{0}', issue.id)} onClick={onRemove} className="mt-0.5 h-7 w-7 shrink-0">
            <X size={14} />
          </IconButton>
        )}
      </div>
      {checked && <div className="flex flex-col gap-1.5 px-3.5 pb-3 pl-[44px]">{children}</div>}
    </div>
  );
}

/** Пошук задачі в Redmine (номер або назва) і додавання в блок; задачі, що вже є в блоці, не показуються. */
function AddIssue({ s, label, exclude, onPick }: {
  s: Settings; label: string; exclude: readonly RowData[]; onPick: (i: Issue) => void;
}): ReactElement {
  const [query, setQuery] = useState('');
  // Результат прив’язаний до запиту: відповідь на старий запит не показується
  const [found, setFound] = useState<{ q: string; list: Issue[] } | null>(null);
  const q = query.trim();

  useEffect(() => {
    if (q === '') return;
    searchIssues(s, q)
      .then((list) => setFound({ q, list }))
      .catch(() => setFound({ q, list: [] }));
  }, [q, s]);

  const ids = new Set(exclude.map((r) => r.issue.id));
  const list = q !== '' && found?.q === q ? found.list.filter((i) => !ids.has(i.id)).slice(0, 8) : null;
  const pick = (i: Issue): void => {
    onPick(i);
    setQuery('');
  };

  return (
    <div>
      <label className="flex h-9 items-center gap-2 rounded-xl bg-input px-3 ring-accent/20 transition-shadow duration-200 focus-within:ring-4">
        <Search size={15} className="text-muted" />
        <input
          value={query} onChange={(e) => setQuery(e.target.value)}
          aria-label={label} placeholder={tr('Додати задачу: номер або назва')}
          className="h-full min-w-0 grow border-0 bg-transparent text-[12px] outline-none placeholder:text-muted/70"
        />
        {q !== '' && list === null && <Spinner size={12} />}
      </label>
      {list && (
        <div className="mt-1.5 overflow-hidden rounded-xl bg-card">
          {list.length === 0 ? (
            <div className="px-3.5 py-2.5 text-[12px] text-muted">{tr('Нічого не знайдено')}</div>
          ) : list.map((i) => (
            <button
              key={i.id} type="button" onClick={() => pick(i)}
              className="block w-full cursor-pointer truncate border-t border-line px-3.5 py-2 text-left text-[12px] first:border-t-0 hover:bg-hover"
            >
              {issueTitle(i)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
