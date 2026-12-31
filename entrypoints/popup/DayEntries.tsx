import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import type { Activity, Issue, TimeEntry, TimeEntryUpdate } from '../../types/redmine';
import { Calendar, Chat, Check, ChevronRight, Copy, Inbox, Lock, Palm, Plus, Tag, Trash } from '../../components/icons';
import { EmptyState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { useToast } from '../../components/Toast';
import { Button, Spinner, cx } from '../../components/ui';
import { createEntries, deleteEntries, entryValues, getActivities, getIssuesByIds, updateEntries, updateEntry } from '../../lib/data';
import { isActiveDay, normAfterAbsences, normFor } from '../../lib/absences';
import { formatDayShort, todayISO } from '../../lib/dates';
import { formatHours, round2 } from '../../lib/format';
import { sendMessage } from '../../lib/messages';
import { statsConfig } from '../../lib/notifications';
import { errorMessage } from '../../lib/redmine';
import { canLog, openDates } from '../../lib/rules';
import { BlockTitle, Footer, ScreenHeader, dayLabel, entriesOn, useOkToggle } from './parts';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

type Mode = 'date' | 'activity' | 'comment';

/**
 * Екран дня: усі записи й що ще можна з ним зробити (AsyncDaily, копія, «Це норм», відсутність).
 * «Вибрати» вмикає галочки: вибрані можна перенести на інший відкритий день,
 * змінити їм активність чи коментар або видалити — одним кліком, з «Скасувати» в тості.
 * Клік по запису — звичайний екран «Змінити запис», після нього — назад сюди. Закритий день — лише перегляд.
 */
export default function DayEntries({ ctx, date, onBack }: { ctx: PopupCtx; date: string; onBack: () => void }): ReactElement {
  const s = ctx.settings;
  const toast = useToast();
  const now = new Date();
  const today = todayISO(now);
  // Переносити можна лише на інші відкриті дні
  const targets = openDates(now, s.rules, s.workdays).filter((d) => d !== date);

  const toggleOk = useOkToggle(ctx);
  const { recent, monthEntries } = ctx;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- з ctx потрібні лише записи
  const entries = useMemo(() => entriesOn(ctx, date), [recent, monthEntries, date]);
  const closed = !canLog(date, now, s.rules, s.workdays);
  const cfg = statsConfig(s, ctx.absences);
  const total = round2(entries.reduce((a, e) => a + e.hours, 0));

  const isOk = Boolean(ctx.okMarks[date]);
  // Майбутній день ще не «нестача»
  const missing = date <= today && isActiveDay(date, cfg) ? round2(Math.max(0, normFor(date, cfg) - total)) : 0;

  /** Режим вибору: галочки й масові дії */
  const [selecting, setSelecting] = useState(false);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [mode, setMode] = useState<Mode | null>(null);
  const [comment, setComment] = useState('');
  const [issues, setIssues] = useState<Map<number, Issue>>(new Map());
  const [activities, setActivities] = useState<Activity[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ids = [...new Set(entries.flatMap((e) => (e.issue ? [e.issue.id] : [])))];
    getIssuesByIds(s, ids).then((l) => setIssues(new Map(l.map((i) => [i.id, i])))).catch(() => undefined);
  }, [s, entries]);
  useEffect(() => {
    getActivities(s).then(setActivities).catch(() => setActivities([]));
  }, [s]);

  // Після змін записи могли зникнути з дня — вибраними лишаються лише ті, що є
  const selected = entries.filter((e) => checked.has(e.id));
  const selHours = round2(selected.reduce((a, e) => a + e.hours, 0));
  const all = entries.length > 0 && selected.length === entries.length;

  const toggle = (id: number): void => {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChecked(next);
  };
  const toggleAll = (): void => setChecked(all ? new Set() : new Set(entries.map((e) => e.id)));

  const stopSelecting = (): void => {
    setSelecting(false);
    setChecked(new Set());
    setMode(null);
  };

  const openMode = (m: Mode): void => {
    setError(null);
    if (m === mode) {
      setMode(null);
      return;
    }
    // Однаковий коментар у всіх вибраних — підставляємо, щоб лише підправити
    if (m === 'comment') setComment(new Set(selected.map((e) => e.comments)).size === 1 ? (selected[0] as TimeEntry).comments /* size 1 — хоч один вибраний є */ : '');
    setMode(m);
  };

  const refresh = async (): Promise<void> => {
    await sendMessage({ type: 'entriesChanged' });
    await ctx.reload(false);
  };

  const run = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await action();
      stopSelecting();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const apply = (patch: TimeEntryUpdate, text: string): Promise<void> => {
    const list = selected;
    return run(async () => {
      await updateEntries(s, list, patch);
      await refresh();
      toast({
        text,
        duration: s.form.undoSeconds * 1000,
        undo: async () => {
          for (const e of list) await updateEntry(s, e.id, entryValues(e));
          await refresh();
        },
      });
    });
  };

  const applyComment = (): Promise<void> => apply({ comments: comment.trim() }, tr('Коментар змінено · {0} зап.', selected.length));

  const remove = (): Promise<void> => {
    const list = selected;
    return run(async () => {
      await deleteEntries(s, list.map((e) => e.id));
      await refresh();
      toast({
        text: tr('Видалено {0} зап. · {1} год', list.length, formatHours(selHours)),
        duration: s.form.undoSeconds * 1000,
        undo: async () => {
          for (const e of list) {
            await createEntries(s, {
              ...(e.issue ? { issue_id: e.issue.id } : { project_id: e.project.id }),
              spent_on: e.spent_on, activity_id: e.activity.id, comments: e.comments,
            }, e.hours);
          }
          await refresh();
        },
      });
    });
  };

  const sameActivity = new Set(selected.map((e) => e.activity.id)).size === 1 ? (selected[0] as TimeEntry).activity.id /* size 1 — хоч один вибраний є */ : null;

  return (
    <>
      <ScreenHeader
        title={dayLabel(date, today) === formatDayShort(date) ? formatDayShort(date) : `${dayLabel(date, today)}, ${formatDayShort(date)}`}
        sub={trx('{0} / {1} год · записів: {2}', formatHours(total), formatHours(normAfterAbsences(date, cfg)), entries.length)}
        onBack={onBack}
        right={entries.length > 0 && !closed && (
          <button type="button" aria-pressed={selecting} onClick={() => (selecting ? stopSelecting() : setSelecting(true))} className="press h-8 shrink-0 rounded-[11px] px-2 text-[13px] font-semibold text-accent hover:bg-accent-bg cursor-pointer">
            {selecting ? tr('Готово') : tr('Вибрати')}
          </button>
        )}
      />
      <div className="scroll-thin flex grow flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-4">
        {entries.length === 0 ? (
          <div className="rounded-2xl bg-card">
            <EmptyState icon={<Inbox size={20} />} title={tr('За цей день записів немає')} text={closed ? tr('День закрито для логування') : tr('Залогуй час кнопкою внизу.')} />
          </div>
        ) : (
          <div className="anim-rise shrink-0 overflow-hidden rounded-2xl bg-card">
            {selecting && <div className="flex items-center gap-3 px-3.5 py-2 text-[12px] text-muted">
              <Box on={all} label={tr('Вибрати всі')} onClick={toggleAll} />
              <span className="grow">
                {selected.length > 0 ? tr('Вибрано {0} з {1} · {2} год', selected.length, entries.length, formatHours(selHours)) : tr('Вибрати всі')}
              </span>
              {selected.length > 0 && (
                <button type="button" onClick={() => setChecked(new Set())} className="font-semibold text-accent hover:underline cursor-pointer">{tr('Зняти вибір')}</button>
              )}
            </div>}
            {entries.map((e) => {
              const issue = e.issue ? issues.get(e.issue.id) : undefined;
              const on = checked.has(e.id);
              return (
                <div key={e.id} className={cx('group flex items-center gap-3 border-t border-line pl-3.5 transition-colors duration-200 first:border-t-0', on ? 'bg-accent-bg/40' : 'hover:bg-hover')}>
                  {selecting && <Box on={on} label={tr('Вибрати запис')} onClick={() => toggle(e.id)} />}
                  <button
                    // У режимі вибору клік по рядку теж ставить галочку; закритий день не змінити
                    type="button" disabled={closed} onClick={() => (selecting ? toggle(e.id) : ctx.go.edit(e, true))} title={closed ? undefined : selecting ? tr('Вибрати запис') : tr('Змінити запис')}
                    className="flex min-w-0 grow items-center gap-2 py-2.5 pr-3 text-left cursor-pointer disabled:cursor-default"
                  >
                    <div className="min-w-0 grow">
                      <div className="truncate text-[14px] font-semibold">
                        {e.issue ? (issue?.subject ?? `#${e.issue.id}`) : tr('Без задачі')}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
                        {issue && <StatusBadge name={issue.status.name} />}
                        <span className="truncate">
                          {e.issue ? `#${e.issue.id} · ` : `${e.project.name} · `}{e.activity.name}{e.comments ? ` · ${e.comments}` : ''}
                        </span>
                      </div>
                    </div>
                    <span className="shrink-0 text-[15px] font-bold tabular-nums">{formatHours(e.hours)}</span>
                    {!closed && !selecting && <ChevronRight size={15} className="shrink-0 text-muted" />}
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {!selecting && (
          <section className="shrink-0">
            <BlockTitle>{tr('Що ще з цим днем')}</BlockTitle>
            <div className="overflow-hidden rounded-2xl bg-card">
              {entries.length > 0 && (
                <>
                  <DayAction icon={<Chat size={16} />} title="AsyncDaily" sub={tr('Зібрати звіт для чату з цих записів')} onClick={() => ctx.go.daily(date, true)} />
                  <DayAction icon={<Copy size={16} />} title={tr('Скопіювати в інший день')} sub={tr('Ті самі задачі, години можна змінити')} onClick={() => ctx.go.copy(date)} />
                </>
              )}
              {(isOk || missing > 0) && (
                <DayAction
                  icon={<Check size={16} className={cx(isOk && 'text-good')} />} title={isOk ? tr('Зняти позначку «Це норм»') : tr('Годин досить — «Це норм»')}
                  sub={isOk ? tr('Знову нагадувати про нестачу') : tr('Не нагадувати про нестачу {0} год', formatHours(missing))} onClick={() => void toggleOk(date)}
                />
              )}
              <DayAction
                icon={<Palm size={16} />} title={date < today ? tr('Мене не було') : tr('Мене не буде')} sub={tr('Відпустка, лікарняний або кілька годин')}
                onClick={() => ctx.go.calendar(date)}
              />
            </div>
          </section>
        )}
      </div>

      {/* Панель обраної дії — над кнопками, щоб не губилась під довгим списком */}
      {selected.length > 0 && mode !== null && (
        <div className="anim-expand shrink-0 border-t border-line/70 bg-bg px-4 pt-3">
          {mode === 'date' && (
            <Panel title={tr('Перенести на:')}>
              {targets.map((d) => (
                <Chip key={d} disabled={busy} onClick={() => void apply({ spent_on: d }, tr('Перенесено {0} зап. на {1}', selected.length, dayLabel(d, today)))}>
                  {dayLabel(d, today)}
                </Chip>
              ))}
            </Panel>
          )}
          {mode === 'activity' && (
            <Panel title={tr('Активність для вибраних:')}>
              {activities.length === 0 && <Spinner size={14} />}
              {activities.map((a) => (
                <Chip
                  key={a.id} active={a.id === sameActivity} disabled={busy || a.id === sameActivity}
                  onClick={() => void apply({ activity_id: a.id }, tr('Активність «{0}» · {1} зап.', a.name, selected.length))}
                >
                  {a.name}
                </Chip>
              ))}
            </Panel>
          )}
          {mode === 'comment' && (
            <div className="flex items-end gap-2">
              <textarea
                value={comment} onChange={(e) => setComment(e.target.value)} rows={2} autoFocus
                aria-label={tr('Коментар для вибраних')} placeholder={tr('Коментар для всіх вибраних')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void applyComment();
                }}
                className="min-w-0 grow resize-none rounded-xl border-0 bg-card px-3 py-2 text-[13px] outline-none ring-1 ring-line focus:ring-4 focus:ring-accent/20"
              />
              <Button size="sm" variant="primary" disabled={busy} onClick={() => void applyComment()}>{tr('Застосувати')}</Button>
            </div>
          )}
        </div>
      )}
      {error && <div role="alert" className="anim-expand mx-4 mb-2 rounded-xl bg-bad-bg px-3.5 py-2.5 text-[13px] text-bad">{error}</div>}

      <Footer>
        {selected.length > 0 ? (
          <>
            <Act active={mode === 'date'} disabled={busy || targets.length === 0} onClick={() => openMode('date')}>
              <Calendar size={14} />{tr('Дата')}
            </Act>
            <Act active={mode === 'activity'} disabled={busy} onClick={() => openMode('activity')}>
              <Tag size={14} />{tr('Активність')}
            </Act>
            <Act active={mode === 'comment'} disabled={busy} onClick={() => openMode('comment')}>
              <Chat size={14} />{tr('Коментар')}
            </Act>
            <span className="grow" />
            {busy && <Spinner size={14} />}
            <Act danger disabled={busy} onClick={() => void remove()} label={tr('Видалити вибрані')}>
              <Trash size={14} />
            </Act>
          </>
        ) : selecting ? (
          <span className="flex h-9 grow items-center text-[12px] text-muted">{tr('Познач записи, щоб змінити кілька одразу')}</span>
        ) : closed ? (
          <span className="flex h-9 grow items-center justify-center gap-1.5 text-[12px] text-muted"><Lock size={13} />{tr('День закрито для логування')}</span>
        ) : (
          <Button size="lg" variant="primary" className="grow" onClick={() => ctx.go.pick(date, true)}><Plus size={18} />{tr('Залогувати на цей день')}</Button>
        )}
      </Footer>
    </>
  );
}

/** Рядок «Що ще з цим днем». */
function DayAction({ icon, title, sub, onClick }: { icon: ReactNode; title: string; sub: string; onClick: () => void }): ReactElement {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2.5 border-t border-line px-3.5 py-2 text-left first:border-t-0 hover:bg-hover cursor-pointer">
      <span className="min-w-0 grow">
        <span className="block truncate text-[14px] font-semibold">{title}</span>
        <span className="block truncate text-[12px] text-muted">{sub}</span>
      </span>
      <span className="shrink-0 text-muted">{icon}</span>
    </button>
  );
}

/** Галочка вибору (role=checkbox). */
function Box({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }): ReactElement {
  return (
    <button
      type="button" role="checkbox" aria-checked={on} aria-label={label} onClick={onClick}
      className={cx('press flex h-5 w-5 shrink-0 items-center justify-center rounded-md transition-colors duration-200 cursor-pointer', on ? 'bg-accent text-on-accent' : 'bg-chip hover:bg-line')}
    >
      {on && <Check size={13} />}
    </button>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <div>
      <div className="mb-1.5 text-[12px] font-medium text-muted">{title}</div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function Chip({ active, disabled, onClick, children }: { active?: boolean; disabled: boolean; onClick: () => void; children: ReactNode }): ReactElement {
  return (
    <button
      type="button" disabled={disabled} onClick={onClick} aria-pressed={active}
      className={cx('press h-8 rounded-full px-3 text-[13px] font-semibold cursor-pointer disabled:cursor-default', active ? 'bg-accent-bg text-accent' : 'bg-chip hover:bg-hover disabled:opacity-50')}
    >
      {children}
    </button>
  );
}

/** Кнопка масової дії в нижній панелі; label — лише для кнопки без тексту. */
function Act({ label, active, danger, disabled, onClick, children }: {
  label?: string; active?: boolean; danger?: boolean; disabled: boolean; onClick: () => void; children: ReactNode;
}): ReactElement {
  return (
    <button
      type="button" aria-label={label} title={label} aria-pressed={danger ? undefined : active} disabled={disabled} onClick={onClick}
      className={cx(
        'press inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-[13px] font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-40',
        active ? 'bg-accent-bg text-accent' : danger ? 'bg-chip text-bad hover:bg-bad-bg' : 'bg-chip text-fg hover:bg-hover',
      )}
    >
      {children}
    </button>
  );
}
