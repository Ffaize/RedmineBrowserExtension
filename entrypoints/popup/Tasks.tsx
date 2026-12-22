import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { browser } from 'wxt/browser';
import type { IdName, Issue, IssueStatus } from '../../types/redmine';
import { ACTION_ICON } from '../../components/actionIcons';
import { Alert, Chat, Check, Search } from '../../components/icons';
import { CenterState, EmptyState, SkeletonRows } from '../../components/States';
import { usePinned, usePinnedIssues } from '../../components/hooks';
import { PinButton } from '../../components/PinButton';
import { StatusBadge } from '../../components/StatusBadge';
import { useToast } from '../../components/Toast';
import { Button, Spinner, cx } from '../../components/ui';
import {
  OPEN_FRESH_MS, findMergeRequests, getAllowedStatuses, getFreshIssue, getMe, getMrComments, getMyTasks, getStatuses, runAction, type Force,
} from '../../lib/data';
import { isReviewStatus, newCount, type MrComments, type MrSeen } from '../../lib/mrComments';
import { cacheClear, loadMrSeen, markMrSeen } from '../../lib/storage';
import { errorMessage } from '../../lib/redmine';
import {
  actionInputs, blockedReason, ChooseUserError, describeValue, fieldLabel, groupIssues, inputDefault, isActionAvailable, keepsValue,
  mrAnswerKey, MrNotFoundError, needsForm, PartialError, pendingInputs, splitByAssignee, whoAnswerKey, type ActionInput, type ProjectGroup, type TaskAction,
} from '../../lib/taskActions';
import { PopupHeader } from './Header';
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
  }, []);

  const openMr = (url: string): void => {
    void browser.tabs.create({ url });
    void markMrSeen([url]).then(setSeen);
  };

  // Redmine з assigned_to_id=me віддає і задачі на мої групи — показуємо їх окремо
  const split = useMemo(() => splitByAssignee(issues ?? [], meId as number /* issues є ⇒ meId теж */), [issues, meId]);
  const { pinned, toggle: togglePin } = usePinned();
  const pinnedAll = usePinnedIssues(s, pinned);
  const { groups, teamGroups, pinnedList } = useMemo(() => {
    const q = query.trim().replace(/^#/, '').toLowerCase();
    const match = (i: Issue): boolean => !q || String(i.id).includes(q) || i.subject.toLowerCase().includes(q) || i.project.name.toLowerCase().includes(q);
    // Закріплені — окремим блоком угорі, з груп проєктів прибираються
    const isPinned = new Set(pinnedAll.map((i) => i.id));
    const rest = (list: Issue[]): Issue[] => list.filter((i) => match(i) && !isPinned.has(i.id));
    return {
      groups: groupIssues(rest(split.mine), statuses),
      teamGroups: groupIssues(rest(split.team), statuses),
      pinnedList: pinnedAll.filter(match),
    };
  }, [split, statuses, query, pinnedAll]);
  const pinnedSet = new Set(pinned);

  // Куди воркфлоу дозволяє перевести мої й закріплені таски — щоб наперед засірити недоступні екшени
  const allowedIds = useMemo(() => [...new Set([...split.mine, ...pinnedAll].map((i) => i.id))].sort((a, b) => a - b).join(','), [split, pinnedAll]);
  useEffect(() => {
    if (!allowedIds) return;
    void getAllowedStatuses(s, allowedIds.split(',').map(Number)).then(setAllowed);
  }, [s, allowedIds, issues]);

  const tpl = ctx.sprint ? { sprint: ctx.sprint.sprint.number, version: ctx.sprint.version?.name } : null;

  const run = async (issue: Issue, action: TaskAction, answers: Record<string, string>): Promise<void> => {
    const key = `${issue.id}:${action.id}`;
    setBusy(key);
    try {
      const plan = await runAction(s, issue.id, action, answers, tpl);
      setForm(null);
      const done = plan.changes.length
        ? `#${issue.id} · ${action.name}: ${plan.changes.map((c) => `${c.label} → ${c.to.split('\n').length > 1 ? tr('{0} посилання', c.to.split('\n').length) : c.to}`).join(', ')}`
        : tr('#{0} · {1}: змінювати нічого', issue.id, action.name);
      toast({ text: [done, ...plan.warnings].join(' · '), duration: plan.warnings.length ? 6000 : 3500 });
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

  const actions = s.tasks.actions.filter((a) => a.enabled);
  const total = issues?.length ?? 0;
  const mineTotal = split.mine.length;
  const teamTotal = teamGroups.reduce((n, g) => n + g.issues.length, 0);

  const renderGroups = (list: ProjectGroup[], withActions: boolean): ReactElement[] => list.map((g, gi) => (
    <section key={g.project.id} className="anim-rise flex flex-col gap-1.5" style={{ animationDelay: `${gi * 40}ms` }}>
      <div className="flex items-center gap-1.5 px-1 text-[12px] font-medium text-muted">
        <span className="truncate">{g.project.name}</span>
        <span className="rounded-full bg-chip px-1.5 py-px text-[11px] font-semibold">{g.issues.length}</span>
      </div>
      <div className="overflow-hidden rounded-2xl bg-card">
        {g.issues.map((issue) => renderRow(issue, withActions))}
      </div>
    </section>
  ));

  const renderRow = (issue: Issue, withActions: boolean): ReactElement => (
          <TaskRow
            key={issue.id}
            issue={issue}
            url={`${s.url}/issues/${issue.id}`}
            actions={withActions ? actions.filter((a) => isActionAvailable(a, issue.status.name))
              .map((a) => ({ action: a, blocked: blockedReason(a, issue, statuses, allowed[issue.id]) })) : []}
            busy={busy}
            mrs={withActions ? comments[issue.id] ?? [] : []}
            seen={seen}
            onOpenMr={openMr}
            form={form?.issue.id === issue.id ? form : null}
            tpl={tpl}
            onFindMr={() => findMergeRequests(s, issue.id)}
            onAction={(a, blocked) => {
              if (blocked) toast({ text: `#${issue.id} · ${a.name}: ${blocked}`, tone: 'error', duration: 5000 });
              else if (a.type === 'log') ctx.go.details(issue, undefined, 'tasks');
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

      {total > 6 && (
        <div className="shrink-0 px-4 pb-2">
          <label className="flex h-9 items-center gap-2 rounded-xl bg-input px-3 focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--c-accent)_30%,transparent)]">
            <Search size={14} className="text-muted" />
            <input aria-label={tr('Пошук тасок')} placeholder={tr('Номер, назва або проєкт')} value={query} onChange={(e) => setQuery(e.target.value)}
              className="min-w-0 grow border-0 bg-transparent text-[13px] outline-none placeholder:text-muted/70" />
          </label>
        </div>
      )}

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
        {pinnedList.length > 0 && (
          <section className="anim-rise flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 px-1 text-[12px] font-medium text-muted">
              <span>{tr('Закріплені')}</span>
              <span className="rounded-full bg-chip px-1.5 py-px text-[11px] font-semibold">{pinnedList.length}</span>
            </div>
            <div className="overflow-hidden rounded-2xl bg-card">{pinnedList.map((issue) => renderRow(issue, true))}</div>
          </section>
        )}

        {mineTotal > 0 && groups.length + pinnedList.length === 0 && <EmptyState icon={<Search size={18} />} title={tr('Нічого не знайдено')} text={tr('Зміни запит або очисти пошук.')} />}

        {renderGroups(groups, true)}

        {teamTotal > 0 && <TeamSection count={teamTotal}>{renderGroups(teamGroups, false)}</TeamSection>}
      </div>
    </>
  );
}

function TaskRow({
  issue, url, actions, busy, mrs, seen, onOpenMr, form, tpl, onFindMr, onAction, onCancel, onApply, pinned, onPin,
}: {
  issue: Issue; url: string; actions: { action: TaskAction; blocked: string | null }[]; busy: string | null; form: OpenForm | null;
  mrs: MrComments[]; seen: MrSeen; onOpenMr: (url: string) => void;
  tpl: { sprint: number; version?: string } | null; onFindMr: () => Promise<string[]>;
  onAction: (a: TaskAction, blocked: string | null) => void; onCancel: () => void; onApply: (a: TaskAction, answers: Record<string, string>) => void;
  pinned: boolean; onPin: (id: number) => void;
}): ReactElement {
  return (
    <div className={cx('group/pin border-t border-line first:border-t-0 transition-colors', form && 'bg-hover')}>
      <div className="flex items-start gap-2.5 px-3.5 py-2.5">
        <div className="min-w-0 grow">
          <button
            type="button" title={tr('Відкрити в Redmine')}
            onClick={() => void browser.tabs.create({ url })}
            className="block w-full text-left cursor-pointer group"
          >
            <span className="flex items-center gap-1.5">
              <span className="font-mono text-[12px] text-muted group-hover:text-accent">#{issue.id}</span>
              <StatusBadge name={issue.status.name} />
            </span>
            <span className="mt-0.5 line-clamp-2 block text-[13px] leading-snug [overflow-wrap:anywhere] group-hover:text-accent">{issue.subject}</span>
          </button>
          {mrs.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {mrs.map((c) => <MrChip key={c.url} c={c} fresh={newCount(c, seen)} withIid={mrs.length > 1} onOpen={() => onOpenMr(c.url)} />)}
            </div>
          )}
        </div>
        <div className="pt-0.5"><PinButton id={issue.id} pinned={pinned} onToggle={onPin} /></div>
        {actions.length > 0 && (
          <div className="flex shrink-0 items-center gap-1 pt-0.5">
            {actions.map(({ action: a, blocked }) => {
              const Icon = ACTION_ICON[a.icon];
              const isBusy = busy === `${issue.id}:${a.id}`;
              return (
                <button
                  key={a.id} type="button" aria-label={a.name} title={blocked ? `${a.name} — ${blocked}` : a.name}
                  aria-expanded={needsForm(a, issue) && !blocked ? form?.action.id === a.id : undefined}
                  aria-disabled={blocked ? true : undefined}
                  disabled={busy !== null}
                  onClick={() => onAction(a, blocked)}
                  className={cx(
                    'press flex h-8 w-8 items-center justify-center rounded-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-50',
                    blocked ? 'bg-chip text-muted opacity-60 cursor-help'
                      : form?.action.id === a.id ? 'bg-accent text-white' : 'bg-accent-bg text-accent hover:bg-accent hover:text-white',
                  )}
                >
                  {isBusy ? <Spinner size={13} /> : <Icon size={14} />}
                </button>
              );
            })}
          </div>
        )}
      </div>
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
        'press inline-flex items-center gap-1 rounded-full px-2 py-px text-[11px] font-semibold leading-[18px] cursor-pointer',
        fresh > 0 ? 'bg-accent text-white' : 'bg-chip text-muted hover:text-accent',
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
