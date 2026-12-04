import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { browser } from 'wxt/browser';
import type { Issue, IssueStatus } from '../../types/redmine';
import { ACTION_ICON } from '../../components/actionIcons';
import { Chat, Check, Gear, Refresh, Search } from '../../components/icons';
import { CenterState, SkeletonRows, openOptions } from '../../components/States';
import { usePinned, usePinnedIssues } from '../../components/hooks';
import { PinButton } from '../../components/PinButton';
import { StatusBadge } from '../../components/StatusBadge';
import { useToast } from '../../components/Toast';
import { Button, IconButton, Spinner, cx } from '../../components/ui';
import { OPEN_FRESH_MS, getMe, getMrComments, getMyTasks, getStatuses, runAction, type Force } from '../../lib/data';
import { isReviewStatus, newCount, type MrComments, type MrSeen } from '../../lib/mrComments';
import { loadMrSeen, markMrSeen } from '../../lib/storage';
import { errorMessage } from '../../lib/redmine';
import {
  askDefault, describeValue, fieldLabel, groupIssues, isActionAvailable, needsForm, splitByAssignee,
  type ProjectGroup, type TaskAction,
} from '../../lib/taskActions';
import { TeamSection, TopTabs } from './parts';
import type { PopupCtx } from './types';

export default function Tasks({ ctx }: { ctx: PopupCtx }): ReactElement {
  const s = ctx.settings;
  const toast = useToast();
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [statuses, setStatuses] = useState<IssueStatus[]>([]);
  const [meId, setMeId] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<{ issueId: number; action: TaskAction } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [comments, setComments] = useState<Record<number, MrComments[]>>({});
  const [seen, setSeen] = useState<MrSeen>({});

  const load = useCallback(async (force: Force) => {
    setLoading(true);
    try {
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

  const tpl = ctx.sprint ? { sprint: ctx.sprint.sprint.number, version: ctx.sprint.version?.name } : null;

  const run = async (issue: Issue, action: TaskAction, asked: Record<number, string>): Promise<void> => {
    const key = `${issue.id}:${action.id}`;
    setBusy(key);
    try {
      const plan = await runAction(s, issue.id, action, asked, tpl);
      setForm(null);
      const done = plan.changes.length
        ? `#${issue.id} · ${action.name}: ${plan.changes.map((c) => `${c.label} → ${c.to.split('\n').length > 1 ? `${c.to.split('\n').length} посилання` : c.to}`).join(', ')}`
        : `#${issue.id} · ${action.name}: змінювати нічого`;
      toast({ text: [done, ...plan.warnings].join(' · '), duration: plan.warnings.length ? 6000 : 3500 });
      await load(true);
    } catch (e) {
      toast({ text: errorMessage(e), tone: 'error', duration: 7000 });
    } finally {
      setBusy(null);
    }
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
            actions={withActions ? actions.filter((a) => isActionAvailable(a, issue.status.name)) : []}
            busy={busy}
            mrs={withActions ? comments[issue.id] ?? [] : []}
            seen={seen}
            onOpenMr={openMr}
            form={form?.issueId === issue.id ? form.action : null}
            tpl={tpl}
            onAction={(a) => {
              if (a.type === 'log') ctx.go.details(issue, undefined, 'tasks');
              else if (needsForm(a)) setForm(form?.issueId === issue.id && form.action.id === a.id ? null : { issueId: issue.id, action: a });
              else void run(issue, a, {});
            }}
            onCancel={() => setForm(null)}
            onApply={(a, asked) => void run(issue, a, asked)}
            pinned={pinnedSet.has(issue.id)}
            onPin={togglePin}
          />
  );

  return (
    <>
      <div className="relative mb-3 flex shrink-0 items-center gap-2 border-b border-line px-4 pt-3 pb-2.5">
        <TopTabs tab="tasks" ctx={ctx} tasksCount={issues ? mineTotal : undefined} />
        <span className="grow" />
        {loading && issues && <Refresh size={14} className="animate-spin text-muted" />}
        <IconButton label="Оновити таски" onClick={() => void load(true)}><Refresh size={16} /></IconButton>
        <IconButton label="Налаштувати екшени" onClick={() => openOptions('tasks')}><Gear size={17} /></IconButton>
      </div>

      {total > 6 && (
        <div className="shrink-0 px-4 pb-2">
          <label className="flex h-9 items-center gap-2 rounded-xl bg-input px-3 focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--c-accent)_30%,transparent)]">
            <Search size={14} className="text-muted" />
            <input aria-label="Пошук тасок" placeholder="Номер, назва або проєкт" value={query} onChange={(e) => setQuery(e.target.value)}
              className="min-w-0 grow border-0 bg-transparent text-[13px] outline-none placeholder:text-muted/70" />
          </label>
        </div>
      )}

      <div className="scroll-thin flex grow flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-4">
        {!issues && !error && <div className="rounded-2xl bg-card p-4"><SkeletonRows rows={5} /></div>}
        {error !== null && !issues && (
          <CenterState title={errorMessage(error)} text="Не вдалося завантажити таски"
            action={<Button variant="primary" onClick={() => void load(true)}>Повторити</Button>} />
        )}
        {issues && mineTotal === 0 && (
          <CenterState
            icon={<span className="anim-pop flex h-12 w-12 items-center justify-center rounded-full bg-good-bg text-good"><Check size={22} /></span>}
            title="Відкритих тасок немає" text="На тобі зараз нічого не висить"
          />
        )}
        {pinnedList.length > 0 && (
          <section className="anim-rise flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 px-1 text-[12px] font-medium text-muted">
              <span>Закріплені</span>
              <span className="rounded-full bg-chip px-1.5 py-px text-[11px] font-semibold">{pinnedList.length}</span>
            </div>
            <div className="overflow-hidden rounded-2xl bg-card">{pinnedList.map((issue) => renderRow(issue, true))}</div>
          </section>
        )}

        {mineTotal > 0 && groups.length + pinnedList.length === 0 && <div className="py-6 text-center text-[13px] text-muted">Нічого не знайдено</div>}

        {renderGroups(groups, true)}

        {teamTotal > 0 && <TeamSection count={teamTotal}>{renderGroups(teamGroups, false)}</TeamSection>}
      </div>
    </>
  );
}

function TaskRow({
  issue, url, actions, busy, mrs, seen, onOpenMr, form, tpl, onAction, onCancel, onApply, pinned, onPin,
}: {
  issue: Issue; url: string; actions: TaskAction[]; busy: string | null; form: TaskAction | null;
  mrs: MrComments[]; seen: MrSeen; onOpenMr: (url: string) => void;
  tpl: { sprint: number; version?: string } | null;
  onAction: (a: TaskAction) => void; onCancel: () => void; onApply: (a: TaskAction, asked: Record<number, string>) => void;
  pinned: boolean; onPin: (id: number) => void;
}): ReactElement {
  return (
    <div className={cx('group/pin border-t border-line first:border-t-0 transition-colors', form && 'bg-hover')}>
      <div className="flex items-start gap-2.5 px-3.5 py-2.5">
        <div className="min-w-0 grow">
          <button
            type="button" title="Відкрити в Redmine"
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
            {actions.map((a) => {
              const Icon = ACTION_ICON[a.icon];
              const isBusy = busy === `${issue.id}:${a.id}`;
              return (
                <button
                  key={a.id} type="button" aria-label={a.name} title={a.name}
                  aria-expanded={needsForm(a) ? form?.id === a.id : undefined}
                  disabled={busy !== null}
                  onClick={() => onAction(a)}
                  className={cx(
                    'press flex h-8 w-8 items-center justify-center rounded-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-50',
                    form?.id === a.id ? 'bg-accent text-white' : 'bg-accent-bg text-accent hover:bg-accent hover:text-white',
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
        <ActionForm key={form.id} action={form} tpl={tpl} busy={busy === `${issue.id}:${form.id}`} onCancel={onCancel} onApply={(asked) => onApply(form, asked)} />
      )}
    </div>
  );
}

function ActionForm({ action, tpl, busy, onCancel, onApply }: {
  action: TaskAction; tpl: { sprint: number; version?: string } | null; busy: boolean;
  onCancel: () => void; onApply: (asked: Record<number, string>) => void;
}): ReactElement {
  const [asked, setAsked] = useState<Record<number, string>>(() => Object.fromEntries(
    action.changes.flatMap((c, i) => (c.value.kind === 'ask' ? [[i, askDefault(c.value, tpl)]] : [])),
  ));
  return (
    <form
      className="anim-expand flex flex-col gap-2.5 px-3.5 pb-3"
      onSubmit={(e) => { e.preventDefault(); onApply(asked); }}
    >
      <div className="text-[13px] font-semibold">{action.name}</div>
      <div className="flex flex-col gap-1.5">
        {action.changes.map((c, i) => (c.value.kind === 'ask' ? (
          <label key={i} className="flex flex-col gap-1">
            <span className="text-[12px] text-muted">{fieldLabel(c.field)}</span>
            <input
              aria-label={fieldLabel(c.field)}
              autoFocus={i === action.changes.findIndex((x) => x.value.kind === 'ask')}
              value={asked[i]}
              onChange={(e) => setAsked({ ...asked, [i]: e.target.value })}
              onFocus={(e) => { const el = e.currentTarget; el.setSelectionRange(el.value.length, el.value.length); }}
              className="h-9 rounded-xl border-0 bg-card px-3 text-[13px] outline-none"
            />
          </label>
        ) : (
          <div key={i} className="flex items-baseline gap-2 text-[12px]">
            <span className="text-muted">{fieldLabel(c.field)}</span>
            <span className="text-muted">→</span>
            <span className="min-w-0 truncate font-medium">{describeValue(c.value)}</span>
          </div>
        )))}
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>Скасувати</Button>
        <Button size="sm" variant="primary" type="submit" disabled={busy}>{busy && <Spinner size={12} />}Застосувати</Button>
      </div>
    </form>
  );
}

/** Бейдж коментарів у MR: скільки всього, скільки нових від інших; клік — відкрити MR і позначити переглянутим. */
function MrChip({ c, fresh, withIid, onOpen }: { c: MrComments; fresh: number; withIid: boolean; onOpen: () => void }): ReactElement {
  const label = [`MR !${c.iid}`, `коментарів: ${c.total}`, fresh > 0 && `нових: ${fresh}`, c.unresolved > 0 && `невирішених: ${c.unresolved}`]
    .filter(Boolean).join(' · ');
  return (
    <button
      type="button" aria-label={label} title={`${label} — відкрити в GitLab`} onClick={onOpen}
      className={cx(
        'press inline-flex items-center gap-1 rounded-full px-2 py-px text-[11px] font-semibold leading-[18px] cursor-pointer',
        fresh > 0 ? 'bg-accent text-white' : 'bg-chip text-muted hover:text-accent',
      )}
    >
      <Chat size={11} />
      {withIid && <span className="font-mono">!{c.iid}</span>}
      <span>{c.total}</span>
      {fresh > 0 && <span>· +{fresh} нов.</span>}
      {c.unresolved > 0 && fresh === 0 && <span className="text-warn">· {c.unresolved} невир.</span>}
    </button>
  );
}
