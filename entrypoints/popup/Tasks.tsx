import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { browser } from 'wxt/browser';
import type { Issue, IssueStatus } from '../../types/redmine';
import { ACTION_ICON } from '../../components/actionIcons';
import { Check, Gear, Refresh, Search } from '../../components/icons';
import { CenterState, SkeletonRows, openOptions } from '../../components/States';
import { useToast } from '../../components/Toast';
import { Button, IconButton, Spinner, cx } from '../../components/ui';
import { getMyTasks, getStatuses, runAction } from '../../lib/data';
import { errorMessage } from '../../lib/redmine';
import {
  askDefault, describeValue, fieldLabel, groupIssues, isActionAvailable, needsForm, normName, type TaskAction,
} from '../../lib/taskActions';
import { TopTabs } from './parts';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';

export default function Tasks({ ctx }: { ctx: PopupCtx }): ReactElement {
  const s = ctx.settings;
  const toast = useToast();
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [statuses, setStatuses] = useState<IssueStatus[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<{ issueId: number; action: TaskAction } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (force: boolean) => {
    setLoading(true);
    try {
      const [list, st] = await Promise.all([getMyTasks(s, force), getStatuses(s, force)]);
      setIssues(list);
      setStatuses(st);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [s]);

  useEffect(() => {
    void load(false);
  }, [load]);

  const groups = useMemo(() => {
    const q = query.trim().replace(/^#/, '').toLowerCase();
    const list = (issues ?? []).filter((i) => !q || String(i.id).includes(q) || i.subject.toLowerCase().includes(q) || i.project.name.toLowerCase().includes(q));
    return groupIssues(list, statuses);
  }, [issues, statuses, query]);

  const tpl = ctx.sprint ? { sprint: ctx.sprint.sprint.number, version: ctx.sprint.version?.name } : null;

  const run = async (issue: Issue, action: TaskAction, asked: Record<number, string>): Promise<void> => {
    const key = `${issue.id}:${action.id}`;
    setBusy(key);
    try {
      const plan = await runAction(s, issue.id, action, asked, tpl);
      setForm(null);
      const done = plan.changes.length
        ? `#${issue.id} · ${action.name}: ${plan.changes.map((c) => `${c.label} → ${c.to.split('\n').length > 1 ? tr('{0} посилання', c.to.split('\n').length) : c.to}`).join(', ')}`
        : tr('#{0} · {1}: змінювати нічого', issue.id, action.name);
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

  return (
    <>
      <div className="relative flex shrink-0 items-center gap-2 px-4 pt-3 pb-1">
        <TopTabs tab="tasks" ctx={ctx} tasksCount={issues ? total : undefined} />
        <span className="grow" />
        {loading && issues && <Refresh size={14} className="animate-spin text-muted" />}
        <IconButton label={tr('Оновити таски')} onClick={() => void load(true)}><Refresh size={16} /></IconButton>
        <IconButton label={tr('Налаштувати екшени')} onClick={() => openOptions('tasks')}><Gear size={17} /></IconButton>
      </div>

      {total > 6 && (
        <div className="shrink-0 px-4 pt-1 pb-2">
          <label className="flex h-9 items-center gap-2 rounded-xl bg-input px-3 focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--c-accent)_30%,transparent)]">
            <Search size={14} className="text-muted" />
            <input aria-label={tr('Пошук тасок')} placeholder={tr('Номер, назва або проєкт')} value={query} onChange={(e) => setQuery(e.target.value)}
              className="min-w-0 grow border-0 bg-transparent text-[13px] outline-none placeholder:text-muted/70" />
          </label>
        </div>
      )}

      <div className="scroll-thin flex grow flex-col gap-3 overflow-y-auto px-4 pt-1 pb-4">
        {!issues && !error && <div className="rounded-2xl bg-card p-4"><SkeletonRows rows={5} /></div>}
        {error !== null && !issues && (
          <CenterState title={errorMessage(error)} text={tr('Не вдалося завантажити таски')}
            action={<Button variant="primary" onClick={() => void load(true)}>{tr('Повторити')}</Button>} />
        )}
        {issues && total === 0 && (
          <CenterState
            icon={<span className="anim-pop flex h-12 w-12 items-center justify-center rounded-full bg-good-bg text-good"><Check size={22} /></span>}
            title={tr('Відкритих тасок немає')} text={tr('На тобі зараз нічого не висить')}
          />
        )}
        {issues && total > 0 && groups.length === 0 && <div className="py-6 text-center text-[13px] text-muted">{tr('Нічого не знайдено')}</div>}

        {groups.map((g, gi) => (
          <section key={g.project.id} className="anim-rise flex flex-col gap-1.5" style={{ animationDelay: `${gi * 40}ms` }}>
            <div className="flex items-center gap-1.5 px-1 text-[12px] font-medium text-muted">
              <span className="truncate">{g.project.name}</span>
              <span className="rounded-full bg-chip px-1.5 py-px text-[11px] font-semibold">{g.issues.length}</span>
            </div>
            <div className="overflow-hidden rounded-2xl bg-card">
              {g.issues.map((issue) => (
                <TaskRow
                  key={issue.id}
                  issue={issue}
                  url={`${s.url}/issues/${issue.id}`}
                  actions={actions.filter((a) => isActionAvailable(a, issue.status.name))}
                  busy={busy}
                  form={form?.issueId === issue.id ? form.action : null}
                  tpl={tpl}
                  onAction={(a) => {
                    if (needsForm(a)) setForm(form?.issueId === issue.id && form.action.id === a.id ? null : { issueId: issue.id, action: a });
                    else void run(issue, a, {});
                  }}
                  onCancel={() => setForm(null)}
                  onApply={(a, asked) => void run(issue, a, asked)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

/** Колір чипа статусу за назвою (лише підказка оком). */
function statusTone(name: string): string {
  const n = normName(name);
  if (n.includes('progress')) return 'bg-accent-bg text-accent';
  if (n.includes('review')) return 'bg-warn-bg text-warn';
  if (n.includes('test')) return 'bg-good-bg text-good';
  if (n.includes('block') || n.includes('hold') || n.includes('feedback')) return 'bg-urgent-bg text-urgent';
  return 'bg-chip text-muted';
}

function TaskRow({
  issue, url, actions, busy, form, tpl, onAction, onCancel, onApply,
}: {
  issue: Issue; url: string; actions: TaskAction[]; busy: string | null; form: TaskAction | null;
  tpl: { sprint: number; version?: string } | null;
  onAction: (a: TaskAction) => void; onCancel: () => void; onApply: (a: TaskAction, asked: Record<number, string>) => void;
}): ReactElement {
  return (
    <div className={cx('border-t border-line first:border-t-0 transition-colors', form && 'bg-hover')}>
      <div className="flex items-start gap-2.5 px-3.5 py-2.5">
        <button
          type="button" title={tr('Відкрити в Redmine')}
          onClick={() => void browser.tabs.create({ url })}
          className="min-w-0 grow text-left cursor-pointer group"
        >
          <span className="flex items-center gap-1.5">
            <span className="font-mono text-[12px] text-muted group-hover:text-accent">#{issue.id}</span>
            <span className={cx('truncate rounded-full px-2 py-px text-[11px] font-semibold', statusTone(issue.status.name))}>{issue.status.name}</span>
          </span>
          <span className="mt-0.5 line-clamp-2 block text-[13px] leading-snug group-hover:text-accent">{issue.subject}</span>
        </button>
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
        <Button size="sm" variant="ghost" onClick={onCancel}>{tr('Скасувати')}</Button>
        <Button size="sm" variant="primary" type="submit" disabled={busy}>{busy && <Spinner size={12} />}{tr('Застосувати')}</Button>
      </div>
    </form>
  );
}
