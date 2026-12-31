import { Fragment, useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { browser } from 'wxt/browser';
import type { IdName, Issue, IssueStatus } from '../../types/redmine';
import { ACTION_ICON } from '../../components/actionIcons';
import { Alert, Chat, Check, Clock, Dots, External, Filter, Graph, LinkIcon, Pin, Search } from '../../components/icons';
import { CenterState, EmptyState, SkeletonRows } from '../../components/States';
import { usePinned, usePinnedIssues } from '../../components/hooks';
import { IssueIdButton } from '../../components/IssueIdButton';
import { StatusBadge } from '../../components/StatusBadge';
import { TRACKER_STYLE, TrackerBadge } from '../../components/TrackerBadge';
import { useToast } from '../../components/Toast';
import { Button, IconButton, Spinner, cx } from '../../components/ui';
import {
  OPEN_FRESH_MS, findMergeRequests, getAllowedStatuses, getFreshIssue, getIssueNet, getMe, getMrComments, getMyTasks, getStatuses, runAction, takeIssue, type Force,
} from '../../lib/data';
import { childrenOf, parentsOf, relatedOf, relationLabel, trackerKind, type RelatedIssue } from '../../lib/issueGraph';
import { isReviewStatus, newCount, type MrComments, type MrSeen } from '../../lib/mrComments';
import { cacheClear, loadMrSeen, loadTaskFilter, markMrSeen, saveTaskFilter } from '../../lib/storage';
import { todayISO } from '../../lib/dates';
import { daysWord } from '../../lib/format';
import { errorMessage } from '../../lib/redmine';
import {
  actionInputs, blockedReason, ChooseUserError, describeValue, fieldLabel, filterSize, groupByStage, inputDefault, isActionAvailable, keepsValue, matchesFilter,
  mrAnswerKey, MrNotFoundError, needsForm, NO_FILTER, PartialError, pendingInputs, planSummary, splitByAssignee, staleDays, takeAction, whoAnswerKey, type ActionInput, type TaskAction, type TaskFilter, type TaskStage,
} from '../../lib/taskActions';
import { PopupHeader } from './Header';
import { TaskFilters } from './TaskFilters';
import { TeamSection } from './parts';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';

/** Відкрита форма екшену: задача, поля якої вирішують, що питати; mrManual — MR вручну; choose — вибір людини. */
interface OpenForm {
  issue: Issue;
  action: TaskAction;
  mrManual?: boolean;
  choose?: { change: number; users: IdName[] };
}

/** Заголовки груп за тим, на кому зараз м’яч */
const STAGE_LABELS: Record<TaskStage, string> = { work: 'В роботі', wait: 'Чекає на інших', next: 'Далі' };

export default function Tasks({ ctx }: { ctx: PopupCtx }): ReactElement {
  const s = ctx.settings;
  const toast = useToast();
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [statuses, setStatuses] = useState<IssueStatus[]>([]);
  const [meId, setMeId] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<OpenForm | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [comments, setComments] = useState<Record<number, MrComments[]>>({});
  const [seen, setSeen] = useState<MrSeen>({});
  const [allowed, setAllowed] = useState<Record<number, IssueStatus[] | null>>({});

  const [net, setNet] = useState<Map<number, Issue>>(new Map());
  const [netFailed, setNetFailed] = useState(false);
  const [filter, setFilter] = useState<TaskFilter>(NO_FILTER);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const load = useCallback(async (force: Force) => {
    setLoading(true);
    try {
      // Дозволені переходи живуть у кеші тасок; повне оновлення тягне й їх
      if (force === true) await cacheClear('tasks:allowed:');
      const [list, st, me] = await Promise.all([getMyTasks(s, force), getStatuses(s, force === true), getMe(s)]);
      setMeId(me.id);
      setIssues(list);
      // Коментарі в MR — лише для моїх тасок на рев’ю/фідбеку; збій GitLab не ламає список
      const reviewIds = splitByAssignee(list, me.id).mine.filter((i) => isReviewStatus(i.status.name)).map((i) => i.id);
      void getMrComments(s, reviewIds, force).then(setComments, () => setComments({}));
      setStatuses(st);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [s]);

  // Спершу кеш (миттєво); перший раз за відкриття popup — оновлення, якщо кеш старший за хвилину
  const { freshOnce } = ctx;
  useEffect(() => {
    const fresh = freshOnce('tasks');
    void load(false).then(() => (fresh ? load(OPEN_FRESH_MS) : undefined));
  }, [load, freshOnce]);

  useEffect(() => {
    void loadMrSeen().then(setSeen);
    void loadTaskFilter().then((f) => {
      setFilter(f);
      setFiltersOpen(filterSize(f) > 0); // активний фільтр ховає задачі — хай буде видно чому
    });
  }, []);
  const changeFilter = (f: TaskFilter): void => {
    setFilter(f);
    void saveTaskFilter(f);
  };

  const openMr = (url: string): void => {
    void browser.tabs.create({ url });
    void markMrSeen([url]).then(setSeen);
  };

  // Redmine з assigned_to_id=me віддає і задачі на мої групи — показуємо їх окремо
  const split = useMemo(() => splitByAssignee(issues ?? [], meId as number /* issues є ⇒ meId теж */), [issues, meId]);
  const { pinned, toggle: togglePin } = usePinned();
  const pinnedAll = usePinnedIssues(s, pinned);

  // Батьки, діти й related — окремим запитом: без нього список лишається пласким, але робочим
  const netIds = useMemo(() => [...new Set([...(issues ?? []), ...pinnedAll].map((i) => i.id))].sort((a, b) => a - b).join(','), [issues, pinnedAll]);
  useEffect(() => {
    if (!netIds) return;
    let stale = false;
    getIssueNet(s, netIds.split(',').map(Number)).then(
      (list) => {
        if (stale) return;
        setNet(new Map(list.map((i) => [i.id, i])));
        setNetFailed(false);
      },
      () => { if (!stale) setNetFailed(true); },
    );
    return () => { stale = true; };
  }, [s, netIds, issues]);

  const { groups, team, pinnedList } = useMemo(() => {
    const q = query.trim().replace(/^#/, '').toLowerCase();
    const match = (i: Issue): boolean => matchesFilter(i, filter)
      && (!q || String(i.id).includes(q) || i.subject.toLowerCase().includes(q) || i.project.name.toLowerCase().includes(q));
    // Закріплені — окремим блоком угорі, з решти груп прибираються
    const isPinned = new Set(pinnedAll.map((i) => i.id));
    const rest = (list: Issue[]): Issue[] => list.filter((i) => match(i) && !isPinned.has(i.id));
    return {
      groups: groupByStage(rest(split.mine), statuses),
      team: groupByStage(rest(split.team), statuses).flatMap((g) => g.issues),
      // net скидається після екшенів, а кеш закріплених — ні: беремо свіжіше
      pinnedList: pinnedAll.map((i) => net.get(i.id) ?? i).filter(match),
    };
  }, [split, statuses, query, filter, pinnedAll, net]);
  const pinnedSet = new Set(pinned);

  // Куди воркфлоу дозволяє перевести мої й закріплені таски — щоб наперед засірити недоступні екшени
  const allowedIds = useMemo(() => [...new Set([...split.mine, ...pinnedAll].map((i) => i.id))].sort((a, b) => a - b).join(','), [split, pinnedAll]);
  useEffect(() => {
    if (!allowedIds) return;
    void getAllowedStatuses(s, allowedIds.split(',').map(Number)).then(setAllowed);
  }, [s, allowedIds, issues]);

  const take = takeAction();
  const tpl = ctx.sprint ? { sprint: ctx.sprint.sprint.number, version: ctx.sprint.version?.name } : null;

  const run = async (issue: Issue, action: TaskAction, answers: Record<string, string>): Promise<void> => {
    const key = `${issue.id}:${action.id}`;
    setBusy(key);
    try {
      if (action.id === take.id) {
        const { plan, undo } = await takeIssue(s, issue.id);
        toast({
          text: planSummary(issue.id, action.name, plan), duration: s.form.undoSeconds * 1000,
          undo: async () => { try { await undo(); } finally { await load(true); } },
        });
      } else {
        const plan = await runAction(s, issue.id, action, answers, tpl);
        setForm(null);
        toast({ text: planSummary(issue.id, action.name, plan), duration: plan.warnings.length ? 6000 : 3500 });
      }
      await load(true);
    } catch (e) {
      if (e instanceof MrNotFoundError || e instanceof ChooseUserError) {
        // Нічого не записано — даємо вставити посилання вручну чи вибрати людину
        const extra = e instanceof ChooseUserError ? { choose: { change: e.change, users: e.users } } : { mrManual: true };
        setForm((f) => ({ ...(f?.issue.id === issue.id && f.action.id === action.id ? f : { issue, action }), ...extra }));
        toast({ text: e.message, duration: 5000 });
      } else {
        toast({ text: errorMessage(e), tone: 'error', duration: 7000 });
        if (e instanceof PartialError) await load(true);
      }
    } finally {
      setBusy(null);
    }
  };

  const start = async (issue: Issue, action: TaskAction): Promise<void> => {
    if (form?.issue.id === issue.id && form.action.id === action.id) {
      setForm(null);
      return;
    }
    let target = issue;
    // Перед питаннями беремо свіжу задачу: заповнені поля не питаємо
    if (actionInputs(action).length > 0) {
      setBusy(`${issue.id}:${action.id}`);
      try {
        target = await getFreshIssue(s, issue.id);
      } catch (e) {
        toast({ text: errorMessage(e), tone: 'error', duration: 7000 });
        return;
      } finally {
        setBusy(null);
      }
    }
    if (needsForm(action, target)) setForm({ issue: target, action });
    else await run(issue, action, {});
  };

  const enabled = s.tasks.actions.filter((a) => a.enabled);
  // Час логується окремою кнопкою-годинником біля кожної задачі
  const actions = enabled.filter((a) => a.type !== 'log');
  const logName = enabled.find((a) => a.type === 'log')?.name ?? tr('Залогувати час');
  const isClosed = (i: Issue): boolean => statuses.find((x) => x.id === i.status.id)?.is_closed === true;
  const canTake = (i: Issue): boolean => i.assigned_to?.id !== meId && !isClosed(i);
  const total = issues?.length ?? 0;
  const mineTotal = split.mine.length;
  // Кілька проєктів — підписуємо, з якого задача
  const listed = new Set([...(issues ?? []), ...pinnedAll].map((i) => i.id));
  const manyProjects = new Set([...(issues ?? []), ...pinnedAll].map((i) => i.project.id)).size > 1;

  const renderGroup = (title: string, list: Issue[]): ReactElement => (
    <section key={title} aria-label={title} className="anim-rise flex shrink-0 flex-col gap-1.5">
      <h2 className="px-1 text-[12px] font-semibold text-muted">{title} · {list.length}</h2>
      <div className="overflow-hidden rounded-2xl bg-card">{list.map((issue) => renderRow(issue, true))}</div>
    </section>
  );

  const renderRow = (issue: Issue, withActions: boolean): ReactElement => (
    <TaskRow
      key={issue.id}
      issue={issue}
      project={manyProjects ? issue.project.name : null}
      parents={parentsOf(issue, net)}
      kids={childrenOf(issue.id, net, listed)}
      stale={issue.assigned_to?.id === meId && !isClosed(issue) ? staleDays(issue, todayISO()) : null}
      related={relatedOf({ ...net.get(issue.id), ...issue }, net)}
      urlOf={(id) => `${s.url}/issues/${id}`}
      actions={[...(canTake(issue) ? [take] : []), ...(withActions ? actions.filter((a) => isActionAvailable(a, issue.status.name)) : [])]
        .map((a) => ({ action: a, blocked: blockedReason(a, issue, statuses, allowed[issue.id]) }))}
      onTake={(kid) => void start(kid, take)}
      canTake={canTake}
      logName={withActions ? logName : null}
      onLog={() => ctx.go.details(issue, undefined, 'tasks')}
      busy={busy}
      mrs={withActions ? comments[issue.id] ?? [] : []}
      seen={seen}
      onOpenMr={openMr}
      form={form?.issue.id === issue.id ? form : null}
      tpl={tpl}
      onFindMr={() => findMergeRequests(s, issue.id)}
      onAction={(a, blocked) => {
        if (blocked) toast({ text: `#${issue.id} · ${a.name}: ${blocked}`, tone: 'error', duration: 5000 });
        else void start(issue, a);
      }}
      onCancel={() => setForm(null)}
      onApply={(a, answers) => void run(issue, a, answers)}
      pinned={pinnedSet.has(issue.id)}
      onPin={togglePin}
    />
  );

  return (
    <>
      <PopupHeader ctx={ctx} tab="tasks" tasksCount={issues ? mineTotal : undefined} busy={loading && issues !== null} onReload={() => load(true)} />

      {total > 0 && (
        <div className="flex shrink-0 items-center gap-[7px] px-4 pb-2.5">
          <label className="flex h-10 min-w-0 grow items-center gap-2 rounded-[13px] bg-card px-3 focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--c-accent)_30%,transparent)]">
            <Search size={16} className="text-muted" />
            <input aria-label={tr('Пошук тасок')} placeholder={tr('Номер, назва або проєкт')} value={query} onChange={(e) => setQuery(e.target.value)}
              className="min-w-0 grow border-0 bg-transparent text-[14px] outline-none placeholder:text-muted/70" />
          </label>
          <IconButton label={tr('Фільтри')} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)} className={cx('relative h-10 w-10 shrink-0 bg-card', filterSize(filter) > 0 && 'text-accent')}>
            <Filter size={17} />
            {filterSize(filter) > 0 && <span className="absolute top-0.5 right-0.5 rounded-full bg-accent px-1 text-[10px] font-semibold leading-[14px] text-on-accent">{filterSize(filter)}</span>}
          </IconButton>
          <IconButton label={tr('Граф задач')} className="h-10 w-10 shrink-0 bg-card" onClick={() => void browser.tabs.create({ url: browser.runtime.getURL('/graph.html') })}><Graph size={17} /></IconButton>
        </div>
      )}

      {total > 0 && filtersOpen && <TaskFilters issues={[...(issues as Issue[]), ...pinnedAll]} value={filter} onChange={changeFilter} />}

      <div className="scroll-thin flex grow flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-4">
        {!issues && !error && <div className="rounded-2xl bg-card p-4"><SkeletonRows rows={5} /></div>}
        {error !== null && !issues && (
          <CenterState
            icon={<span className="anim-pop flex h-12 w-12 items-center justify-center rounded-full bg-bad-bg text-bad"><Alert size={22} /></span>}
            title={errorMessage(error)} text={tr('Не вдалося завантажити таски')}
            action={<Button variant="primary" onClick={() => void load(true)}>{tr('Повторити')}</Button>} />
        )}
        {issues && mineTotal === 0 && (
          <CenterState
            icon={<span className="anim-pop flex h-12 w-12 items-center justify-center rounded-full bg-good-bg text-good"><Check size={22} /></span>}
            title={tr('Відкритих тасок немає')} text={tr('На тобі зараз нічого не висить')}
          />
        )}
        {netFailed && <div role="status" className="px-1 text-[12px] text-muted">{tr('Батьківські задачі й зв’язки не завантажились — показую простий список')}</div>}
        {pinnedList.length > 0 && renderGroup(tr('Закріплені'), pinnedList)}

        {mineTotal > 0 && groups.length + pinnedList.length === 0 && <EmptyState icon={<Search size={18} />} title={tr('Нічого не знайдено')} text={filterSize(filter) > 0 ? tr('Зміни або скинь фільтри.') : tr('Зміни запит або очисти пошук.')} />}

        {groups.map((g) => renderGroup(tr(STAGE_LABELS[g.stage]), g.issues))}

        {team.length > 0 && <TeamSection count={team.length}><div className="overflow-hidden rounded-2xl bg-card">{team.map((issue) => renderRow(issue, false))}</div></TeamSection>}
      </div>
    </>
  );
}

const CHIP = 'press inline-flex items-center gap-1 rounded-full px-2 py-px text-[12px] font-semibold leading-[18px] cursor-pointer';
const CHIP_MUTED = 'bg-chip text-muted hover:text-fg';
const MORE = 'press flex h-[30px] items-center gap-1.5 rounded-[10px] bg-chip px-2.5 text-[12px] font-semibold hover:bg-track cursor-pointer';

function TaskRow({
  issue, project, parents, kids, stale, related, urlOf, actions, onTake, canTake, logName, onLog, busy, mrs, seen, onOpenMr, form, tpl, onFindMr, onAction, onCancel, onApply, pinned, onPin,
}: {
  issue: Issue;
  /** Назва проєкту — лише коли в списку їх кілька */
  project: string | null;
  /** Батьки від кореня — хлібними крихтами над назвою */
  parents: Issue[];
  /** Чужі дочірні — згорнуті за чипом */
  kids: Issue[];
  stale: number | null; related: RelatedIssue[]; urlOf: (id: number) => string;
  /** Доступні екшени: перший без перешкод — кнопкою, решта — за «⋯» */
  actions: { action: TaskAction; blocked: string | null }[];
  onTake: (kid: Issue) => void; canTake: (i: Issue) => boolean;
  /** Підпис кнопки логування; null — задача не на мені, кнопки немає */
  logName: string | null; onLog: () => void;
  busy: string | null; form: OpenForm | null;
  mrs: MrComments[]; seen: MrSeen; onOpenMr: (url: string) => void;
  tpl: { sprint: number; version?: string } | null; onFindMr: () => Promise<string[]>;
  onAction: (a: TaskAction, blocked: string | null) => void; onCancel: () => void; onApply: (a: TaskAction, answers: Record<string, string>) => void;
  pinned: boolean; onPin: (id: number) => void;
}): ReactElement {
  const [panel, setPanel] = useState<'more' | 'related' | 'kids' | null>(null);
  const toggle = (p: 'more' | 'related' | 'kids'): void => setPanel(panel === p ? null : p);
  const openIssue = (id: number): void => void browser.tabs.create({ url: urlOf(id) });
  const main = actions.find((a) => !a.blocked) ?? actions[0];
  const rest = actions.filter((a) => a !== main);
  const tracker = TRACKER_STYLE[trackerKind(issue.tracker.name)];
  // Блокери стоять першими (relatedOf) — їх називаємо, решту лише рахуємо
  const block = related.find((r) => r.type === 'blocked' || r.type === 'blocks');

  const actionButton = ({ action: a, blocked }: { action: TaskAction; blocked: string | null }): ReactElement => {
    const Icon = ACTION_ICON[a.icon];
    const isOpen = form?.action.id === a.id;
    return (
      <button
        key={a.id} type="button" title={blocked ? `${a.name} — ${blocked}` : a.name}
        aria-expanded={needsForm(a, issue) && !blocked ? isOpen : undefined}
        aria-disabled={blocked ? true : undefined}
        disabled={busy !== null}
        onClick={() => onAction(a, blocked)}
        className={cx(
          'press flex h-[30px] max-w-full items-center gap-1.5 rounded-[10px] px-2.5 text-[12px] font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50',
          blocked ? 'bg-chip text-muted opacity-60 cursor-help' : isOpen ? 'bg-accent text-on-accent' : 'bg-accent-bg text-accent hover:bg-accent hover:text-on-accent',
        )}
      >
        {busy === `${issue.id}:${a.id}` ? <Spinner size={13} /> : <Icon size={14} className="shrink-0" />}<span className="truncate">{a.name}</span>
      </button>
    );
  };

  return (
    <div className={cx('border-t border-line first:border-t-0 transition-colors', form && 'bg-hover')} data-testid={`task-${issue.id}`}>
      <div className="py-2.5 pr-2.5 pl-3.5">
        <div className="flex items-start gap-1.5">
          <div className="min-w-0 grow">
            {(project || parents.length > 0) && (
              <div className="flex min-w-0 items-center gap-1 text-[12px] text-muted">
                {project && <span className="shrink-0">{project}</span>}
                {parents.map((p, i) => (
                  <Fragment key={p.id}>
                    {(project || i > 0) && <span aria-hidden="true">›</span>}
                    <button type="button" title={`#${p.id} ${p.subject}`} onClick={() => openIssue(p.id)} className="min-w-0 truncate hover:text-accent hover:underline cursor-pointer">{p.subject}</button>
                  </Fragment>
                ))}
              </div>
            )}
            <button type="button" title={tr('Відкрити в Redmine')} onClick={() => openIssue(issue.id)} className="block w-full text-left cursor-pointer hover:text-accent">
              <span className="line-clamp-2 text-[14px] leading-[1.3] font-semibold [overflow-wrap:anywhere]">{issue.subject}</span>
            </button>
          </div>
          {logName !== null && <IconButton label={logName} className="shrink-0 bg-chip text-fg" onClick={onLog}><Clock size={16} /></IconButton>}
          <IconButton label={tr('Інші дії')} aria-expanded={panel === 'more'} className="w-7 shrink-0" onClick={() => toggle('more')}><Dots size={17} /></IconButton>
        </div>
        <div className="mt-1.5 flex min-h-[30px] items-center gap-2">
          <div className="flex min-w-0 grow flex-wrap items-center gap-1.5">
            <span title={issue.tracker.name} className={cx('shrink-0', tracker.text)}><tracker.Icon size={14} /></span>
            <IssueIdButton id={issue.id} />
            <StatusBadge name={issue.status.name} />
            {related.length > 0 && (
              <button type="button" aria-expanded={panel === 'related'} aria-label={tr('Пов’язані: {0}', related.length)} title={tr('Пов’язані: {0}', related.length)}
                onClick={() => toggle('related')} className={cx(CHIP, block ? 'bg-bad-bg text-bad' : CHIP_MUTED)}>
                <LinkIcon size={12} />{block ? `${relationLabel(block.type)} ${block.id}` : related.length}
              </button>
            )}
            {kids.length > 0 && (
              <button type="button" aria-expanded={panel === 'kids'} onClick={() => toggle('kids')} className={cx(CHIP, CHIP_MUTED)}>{tr('Дочірні: {0}', kids.length)}</button>
            )}
            {mrs.map((c) => <MrChip key={c.url} c={c} fresh={newCount(c, seen)} withIid={mrs.length > 1} onOpen={() => onOpenMr(c.url)} />)}
            {stale !== null && (
              <span title={tr('Без змін у Redmine {0} {1}', stale, daysWord(stale))} className="shrink-0 rounded-full bg-warn-bg px-2 py-px text-[12px] leading-[18px] font-semibold text-warn">
                {tr('{0} {1} тихо', stale, daysWord(stale))}
              </span>
            )}
          </div>
          {main && <div className="max-w-[45%] shrink-0">{actionButton(main)}</div>}
        </div>
      </div>
      {panel === 'more' && (
        <div role="group" aria-label={tr('Інші дії')} className="anim-expand flex flex-wrap gap-1.5 px-3.5 pb-3">
          {rest.map(actionButton)}
          <button type="button" onClick={() => onPin(issue.id)} className={MORE}><Pin size={14} />{pinned ? tr('Відкріпити') : tr('Закріпити')}</button>
          <button type="button" onClick={() => openIssue(issue.id)} className={MORE}><External size={14} />{tr('Відкрити в Redmine')}</button>
        </div>
      )}
      {panel === 'kids' && kids.length > 0 && (
        <ul className="anim-expand mx-3.5 mb-2.5 flex flex-col gap-0.5 rounded-xl bg-bg p-1.5">
          {kids.map((k) => (
            <li key={k.id} className="flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-[12px]">
              <button type="button" onClick={() => openIssue(k.id)} title={k.subject} className="flex min-w-0 grow items-center gap-1.5 text-left hover:text-accent cursor-pointer">
                <StatusBadge name={k.status.name} /><span className="shrink-0 text-muted">#{k.id}</span><span className="truncate">{k.subject}</span>
              </button>
              {canTake(k) && <button type="button" disabled={busy !== null} onClick={() => onTake(k)} className="press h-6 shrink-0 rounded-lg px-1.5 font-semibold text-accent hover:bg-accent-bg cursor-pointer disabled:opacity-50">{tr('Взяти на себе')}</button>}
            </li>
          ))}
        </ul>
      )}
      {panel === 'related' && related.length > 0 && (
        <ul className="anim-expand mx-3.5 mb-2.5 flex flex-col gap-0.5 rounded-xl bg-bg p-1.5">
          {related.map((r) => (
            <li key={`${r.type}:${r.id}`}>
              <button type="button" onClick={() => openIssue(r.id)} title={r.issue?.subject ?? tr('Redmine не показує цю задачу')}
                className="flex w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-left text-[12px] hover:bg-hover cursor-pointer">
                <span className={cx('shrink-0 font-medium', r.type === 'blocked' ? 'text-bad' : 'text-muted')}>{relationLabel(r.type)}</span>
                {r.issue && <TrackerBadge name={r.issue.tracker.name} className="max-w-[80px]" />}
                <span className="shrink-0 text-muted">{`#${r.id}`}</span>
                <span className="min-w-0 truncate">{r.issue?.subject ?? '—'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {form && (
        <ActionForm key={form.action.id} form={form} tpl={tpl} onFindMr={onFindMr} busy={busy === `${issue.id}:${form.action.id}`} onCancel={onCancel} onApply={(answers) => onApply(form.action, answers)} />
      )}
    </div>
  );
}

function ActionForm({ form, tpl, busy, onFindMr, onCancel, onApply }: {
  form: OpenForm; tpl: { sprint: number; version?: string } | null; busy: boolean;
  onFindMr: () => Promise<string[]>; onCancel: () => void; onApply: (answers: Record<string, string>) => void;
}): ReactElement {
  const { action, issue, mrManual, choose } = form;
  const inputs = pendingInputs(action, issue);
  const wantsMr = inputs.some((i) => i.token.type === 'mr');
  const [answers, setAnswers] = useState<Record<string, string>>(() => Object.fromEntries(
    inputs.map((i) => [i.key, inputDefault(i.token, { tpl, mrLinks: [] })]),
  ));
  // {input;type:mr} — підставити знайдені MR, якщо користувач ще нічого не ввів
  const [mrLoading, setMrLoading] = useState(wantsMr);
  useEffect(() => {
    if (!wantsMr) return;
    void onFindMr().catch(() => [] as string[]).then((links) => {
      setAnswers((prev) => {
        const next = { ...prev };
        for (const i of inputs) if (i.token.type === 'mr' && i.token.default === null && !prev[i.key]) next[i.key] = links.join('\n');
        return next;
      });
      setMrLoading(false);
    });
  }, []); // один раз на відкриття форми
  // MR не знайдено — поля для посилань на кожну зміну «посилання на MR»; порожньо — свідомо без MR
  const mrKeys = mrManual ? action.changes.flatMap((c, ci) => (c.value.kind === 'mrLinks' ? [mrAnswerKey(ci)] : [])) : [];
  const first = mrKeys[0] ?? inputs[0]?.key;
  return (
    <form
      className="anim-expand flex flex-col gap-2.5 px-3.5 pb-3"
      onSubmit={(e) => { e.preventDefault(); onApply({
        ...answers,
        ...Object.fromEntries(mrKeys.map((k) => [k, answers[k] ?? ''])),
        // за замовчуванням — перша людина зі списку (їх тут щонайменше дві)
        ...(choose && { [whoAnswerKey(choose.change)]: answers[whoAnswerKey(choose.change)] ?? String((choose.users[0] as IdName).id) }),
      }); }}
    >
      <div className="text-[13px] font-semibold">{action.name}</div>
      <div className="flex flex-col gap-1.5">
        {action.changes.map((c, ci) => {
          const own = inputs.filter((i) => i.change === ci);
          if (choose?.change === ci) {
            const k = whoAnswerKey(ci);
            return (
              <label key={ci} className="flex flex-col gap-1">
                <span className="text-[12px] text-muted">{fieldLabel(c.field)}</span>
                <select aria-label={fieldLabel(c.field)} autoFocus value={answers[k]} onChange={(e) => setAnswers({ ...answers, [k]: e.target.value })}
                  className="h-9 rounded-xl border-0 bg-card px-3 text-[13px] outline-none cursor-pointer">
                  {choose.users.map((u) => <option key={u.id} value={String(u.id)}>{u.name}</option>)}
                </select>
              </label>
            );
          }
          if (mrManual && c.value.kind === 'mrLinks') {
            const k = mrAnswerKey(ci);
            return (
              <label key={ci} className="flex flex-col gap-1">
                <span className="text-[12px] text-muted">{tr('{0} — MR не знайдено, встав посилання (кожне з нового рядка)', fieldLabel(c.field))}</span>
                <textarea aria-label={fieldLabel(c.field)} autoFocus={k === first} rows={2} value={answers[k] ?? ''}
                  onChange={(e) => setAnswers({ ...answers, [k]: e.target.value })}
                  className="resize-y rounded-xl border-0 bg-card px-3 py-2 text-[13px] outline-none" />
              </label>
            );
          }
          if (own.length === 0) {
            return (
              <div key={ci} className="flex items-baseline gap-2 text-[12px]">
                <span className="text-muted">{fieldLabel(c.field)}</span>
                <span className="text-muted">→</span>
                <span className="min-w-0 truncate font-medium">{keepsValue(c, issue) ? tr('вже заповнено — не чіпаю') : describeValue(c.value)}</span>
              </div>
            );
          }
          // Текст довкола плейсхолдера (напр. «Зібрано в ‹версія›») — підказкою біля назви поля
          const around = own.length === 1 && (c.value as { value: string }).value.trim().length !== tokenLen(own[0] as ActionInput /* own.length === 1 */);
          return own.map((i) => {
            const common = {
              'aria-label': i.label,
              autoFocus: i.key === first,
              value: answers[i.key],
              className: 'rounded-xl border-0 bg-card px-3 text-[13px] outline-none',
            };
            return (
              <label key={i.key} className="flex flex-col gap-1">
                <span className="flex items-center gap-1.5 text-[12px] text-muted">
                  {i.label}{around && <span className="truncate opacity-70">· {describeValue(c.value)}</span>}
                  {i.token.type === 'mr' && mrLoading && <Spinner size={11} />}
                </span>
                {i.token.type === 'mr' ? (
                  <textarea {...common} rows={2} onChange={(e) => setAnswers({ ...answers, [i.key]: e.target.value })} className={cx(common.className, 'py-2 resize-y')} />
                ) : (
                  <input {...common}
                    onChange={(e) => setAnswers({ ...answers, [i.key]: e.target.value })}
                    onFocus={(e) => { const el = e.currentTarget; el.setSelectionRange(el.value.length, el.value.length); }}
                    className={cx(common.className, 'h-9')} />
                )}
              </label>
            );
          });
        })}
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>{tr('Скасувати')}</Button>
        <Button size="sm" variant="primary" type="submit" disabled={busy}>{busy && <Spinner size={12} />}{tr('Застосувати')}</Button>
      </div>
    </form>
  );
}

const tokenLen = (i: ActionInput): number => i.token.end - i.token.start;

/** Бейдж коментарів у MR: скільки всього, скільки нових від інших; клік — відкрити MR і позначити переглянутим. */
function MrChip({ c, fresh, withIid, onOpen }: { c: MrComments; fresh: number; withIid: boolean; onOpen: () => void }): ReactElement {
  const label = [`MR !${c.iid}`, tr('коментарів: {0}', c.total), fresh > 0 && tr('нових: {0}', fresh), c.unresolved > 0 && tr('невирішених: {0}', c.unresolved)]
    .filter(Boolean).join(' · ');
  return (
    <button
      type="button" aria-label={label} title={tr('{0} — відкрити в GitLab', label)} onClick={onOpen}
      className={cx(
        'press inline-flex items-center gap-1 rounded-full px-2 py-px text-[12px] font-semibold leading-[18px] cursor-pointer',
        fresh > 0 ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-accent',
      )}
    >
      <Chat size={11} />
      {withIid && <span className="font-mono">!{c.iid}</span>}
      <span>{c.total}</span>
      {fresh > 0 && <span>{tr('· +{0} нов.', fresh)}</span>}
      {c.unresolved > 0 && fresh === 0 && <span className="text-warn">{tr('· {0} невир.', c.unresolved)}</span>}
    </button>
  );
}
