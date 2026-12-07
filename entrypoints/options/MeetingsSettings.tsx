import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import type { Activity } from '../../types/redmine';
import { ChevronDown, ChevronLeft, Plus, Trash } from '../../components/icons';
import { useDebounced } from '../../components/hooks';
import { useToast } from '../../components/Toast';
import { Button, IconButton, SectionLabel, Spinner, Switch, cx } from '../../components/ui';
import { getActivities, getVersions, resolveQuickIssue } from '../../lib/data';
import { formatDM, formatDMY, parseDMY, todayISO, weekdayLabels } from '../../lib/dates';
import { formatHours, parseHours } from '../../lib/format';
import { sendMessage } from '../../lib/messages';
import {
  DEFAULT_QUICK_TASKS, isOneClick, missingFields, newQuickTaskId, renderSubject, type QuickTask, type QuickVisibility,
} from '../../lib/quickTasks';
import { errorMessage } from '../../lib/redmine';
import type { Settings } from '../../lib/settings';
import { nextVersionName, sprintContext, SPRINTS_PER_VERSION, type VersionDef } from '../../lib/sprints';
import { cacheClear, saveSettings } from '../../lib/storage';
import { NumberField, Row, SelectField, TextField } from './fields';
import { tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

/** Перший стандартний шаблон — основа для нового (масив-константа не порожній). */
const TEMPLATE = DEFAULT_QUICK_TASKS[0] as QuickTask;

export default function MeetingsSettings({ settings, onBack }: { settings: Settings; onBack: () => void }): ReactElement {
  const toast = useToast();
  const [draft, setDraft] = useState<Settings>(settings);
  const [sel, setSel] = useState<string | null>(settings.quickTasks[0]?.id ?? null);
  const [saving, setSaving] = useState(false);
  const [versions, setVersions] = useState<VersionDef[]>(settings.sprints.versions);
  const [showVersions, setShowVersions] = useState(false);
  const [startText, setStartText] = useState(formatDMY(settings.sprints.schedule.anchorStart));
  // Лічильник скидання: перемонтовує поля з локальним текстом (години, дати релізу)
  const [rev, setRev] = useState(0);
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);

  const cancel = (): void => {
    setDraft(settings);
    setStartText(formatDMY(settings.sprints.schedule.anchorStart));
    setRev((r) => r + 1);
  };

  const sp = draft.sprints;
  useEffect(() => {
    // getVersions не відхиляється: при помилці сам повертає ручні версії (lib/data.ts)
    void getVersions(draft).then(setVersions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp.source, sp.redmineProject, sp.versions, sp.schedule]);

  const ctx = useMemo(() => sprintContext(todayISO(), sp.schedule, versions, draft.workdays), [sp.schedule, versions, draft.workdays]);

  const setSprints = (patch: Partial<Settings['sprints']>): void => setDraft((d) => ({ ...d, sprints: { ...d.sprints, ...patch } }));
  const setTasks = (tasks: QuickTask[]): void => setDraft((d) => ({ ...d, quickTasks: tasks }));
  const updateTask = (id: string, patch: Partial<QuickTask>): void => setTasks(draft.quickTasks.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      await saveSettings(draft);
      await cacheClear('quick:');
      await sendMessage({ type: 'settingsSaved' });
      toast({ text: tr('Збережено'), duration: 2500 });
    } catch (e) {
      toast({ text: errorMessage(e), tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const selected = draft.quickTasks.find((t) => t.id === sel) ?? null;
  const subjectCtx = { sprint: ctx.sprint.number, version: ctx.version?.name };

  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-7 px-6 pt-9 pb-28">
      <div className="flex items-center gap-2">
        <IconButton label={tr('Назад до налаштувань')} onClick={onBack}><ChevronLeft size={18} /></IconButton>
        <h1 className="text-[22px] font-semibold tracking-[-0.01em]">{tr('Спринти і шаблони мітингів')}</h1>
      </div>

      {/* Спринти */}
      <section className="flex flex-col">
        <SectionLabel>{tr('Спринти')}</SectionLabel>
        <div className="flex flex-col gap-3.5 rounded-2xl bg-card p-4">
          <div className="flex flex-wrap items-center gap-2 text-fg/85">{tr('Спринт')}<NumberField label={tr('Номер опорного спринту')} value={sp.schedule.anchorSprint} integer min={1} width={56}
              onChange={(n) => setSprints({ schedule: { ...sp.schedule, anchorSprint: n } })} />{tr('почався')}<input aria-label={tr('Дата початку')} value={startText}
              onChange={(e) => {
                setStartText(e.target.value);
                const iso = parseDMY(e.target.value);
                if (iso) setSprints({ schedule: { ...sp.schedule, anchorStart: iso } });
              }}
              className={cx('h-[30px] w-[110px] rounded-lg border-0 bg-input px-2 text-[13px] outline-none', !parseDMY(startText) && 'ring-1 ring-bad')} />{tr(', кожен по')}<NumberField label={tr('Днів у спринті')} value={sp.schedule.lengthDays} integer min={1} max={60} width={48}
              onChange={(n) => setSprints({ schedule: { ...sp.schedule, lengthDays: n } })} />{tr('днів')}</div>
          <div className="flex items-center gap-2.5 rounded-xl bg-bg/70 px-3 py-2.5">
            <span className="grow">{tr('Зараз:')}{' '}<b>{trx('Спринт {0}', ctx.sprint.number)}</b> · {formatDM(ctx.sprint.start)} – {formatDM(ctx.sprint.end)}
              {ctx.version && <>{' '}{tr('· версія')}{' '}<b>{ctx.version.name}</b></>}
              {ctx.stage === 'stabilization' && <>{' '}{tr('· стабілізація')}</>}
            </span>
            {ctx.release && <span className="text-[12px] text-muted">{trx('реліз {0}', formatDM(ctx.release))}</span>}
          </div>
          <Row label={tr('Джерело версій')}>
            <SelectField label={tr('Джерело версій')} value={sp.source} onChange={(v) => setSprints({ source: v })}
              options={[{ value: 'manual', label: tr('вручну') }, { value: 'redmine', label: tr('з Redmine') }]} />
          </Row>
          {sp.source === 'redmine' && (
            <Row label={tr('Проєкт у Redmine (id або identifier)')} hint={tr('Версії беруться з due_date; якщо не вдалося — використовуються ручні')}>
              <TextField label={tr('Проєкт')} value={sp.redmineProject} onChange={(v) => setSprints({ redmineProject: v.trim() })} width={160} />
            </Row>
          )}
          <button type="button" onClick={() => setShowVersions(!showVersions)} className="flex items-center gap-1 self-start text-[13px] text-accent cursor-pointer">{trx('Версії ({0}) — {1}', sp.versions.length, showVersions ? tr('сховати') : tr('змінити'))}<ChevronDown size={14} className={cx('transition-transform', showVersions && 'rotate-180')} />
          </button>
          {showVersions && <VersionsEditor key={rev} versions={sp.versions} onChange={(v) => setSprints({ versions: v })} />}
        </div>
      </section>

      {/* Шаблони */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center">
          <span className="grow text-[12px] font-semibold uppercase tracking-[.4px] text-muted">{tr('Шаблони мітингів')}</span>
          <Button size="sm" variant="ghost" onClick={() => { setTasks(DEFAULT_QUICK_TASKS); setSel(TEMPLATE.id); }}>{tr('Стандартні')}</Button>
          <Button size="sm" variant="primary" onClick={() => {
            const t: QuickTask = { ...TEMPLATE, id: newQuickTaskId(), name: tr('Новий шаблон'), subject: '', hours: null, comment: '' };
            setTasks([...draft.quickTasks, t]);
            setSel(t.id);
          }}><Plus size={14} />{tr('Шаблон')}</Button>
        </div>
        <div className="text-[13px] leading-relaxed text-muted">{tr('Є години і коментар — логується одним кліком. Чогось немає — спитаю лише це.')}</div>

        <div className="overflow-hidden rounded-2xl bg-card">
          {draft.quickTasks.length === 0 && <div className="px-4 py-3 text-[13px] text-muted">{tr('Шаблонів немає')}</div>}
          {draft.quickTasks.map((t) => {
            const one = isOneClick(t);
            const miss = missingFields(t);
            const tag = !t.enabled ? tr('вимкнено') : one ? tr('1 клік') : miss.includes('range') ? tr('спитає час') : miss.includes('hours') ? tr('спитає години') : tr('спитає коментар');
            return (
              <button key={t.id} type="button" onClick={() => setSel(t.id)}
                className={cx('flex w-full items-center gap-3 border-t border-line px-4 py-3 text-left first:border-t-0 cursor-pointer', sel === t.id ? 'bg-accent-bg' : 'hover:bg-hover')}>
                <div className="min-w-0 grow">
                  <div className="font-semibold">{t.name}</div>
                  <div className="truncate text-[12px] text-muted">
                    {t.subject}{t.hours ? tr(' · {0} год', formatHours(t.hours)) : ''}{t.comment ? ` · «${t.comment}»` : ''}
                  </div>
                </div>
                <span className={cx('shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold',
                  !t.enabled ? 'bg-chip text-muted' : one ? 'bg-good-bg text-good' : 'bg-chip text-fg/80')}>{tag}</span>
              </button>
            );
          })}
        </div>

        {selected && (
          <TaskEditor
            key={`${selected.id}:${rev}`}
            task={selected}
            settings={draft}
            subjectCtx={subjectCtx}
            onChange={(p) => updateTask(selected.id, p)}
            onDelete={() => { setTasks(draft.quickTasks.filter((t) => t.id !== selected.id)); setSel(null); }}
            onMove={(dir) => {
              const list = [...draft.quickTasks];
              const i = list.findIndex((t) => t.id === selected.id);
              const j = i + dir;
              if (j < 0 || j >= list.length) return;
              // межі перевірено вище — обидва елементи існують
              [list[i], list[j]] = [list[j] as QuickTask, list[i] as QuickTask];
              setTasks(list);
            }}
          />
        )}
      </section>

      <div className="fixed inset-x-0 bottom-0 border-t border-line bg-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-[720px] items-center gap-3 px-6 py-3">
          <span className="grow text-[13px] text-muted">{dirty ? tr('Є незбережені зміни') : tr('Усі зміни збережено')}</span>
          {dirty && <Button variant="ghost" onClick={cancel}>{tr('Скасувати')}</Button>}
          <Button variant="primary" size="lg" disabled={!dirty || saving} onClick={() => void save()}>{saving && <Spinner size={14} />}{tr('Зберегти')}</Button>
        </div>
      </div>
    </div>
  );
}

function VersionsEditor({ versions, onChange }: { versions: VersionDef[]; onChange: (v: VersionDef[]) => void }): ReactElement {
  const upd = (i: number, patch: Partial<VersionDef>): void => onChange(versions.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-[1fr_70px_70px_120px_32px] gap-2 px-1 text-[12px] text-muted">
        <span>{tr('Версія')}</span><span>{tr('Від S')}</span><span>{tr('До S')}</span><span>{tr('Реліз (опц.)')}</span><span />
      </div>
      {versions.map((v, i) => (
        <div key={i} className="grid grid-cols-[1fr_70px_70px_120px_32px] items-center gap-2">
          <TextField label={tr('Назва версії')} value={v.name} onChange={(name) => upd(i, { name })} width="100%" />
          <NumberField label={tr('Перший спринт')} value={v.firstSprint} integer min={1} width={60} onChange={(n) => upd(i, { firstSprint: n })} />
          <NumberField label={tr('Останній спринт')} value={v.lastSprint} integer min={1} width={60} onChange={(n) => upd(i, { lastSprint: n })} />
          <ReleaseField value={v.release} onChange={(release) => upd(i, { release })} />
          <IconButton label={tr('Видалити версію')} onClick={() => onChange(versions.filter((_, j) => j !== i))}><Trash size={14} /></IconButton>
        </div>
      ))}
      <Button size="sm" className="self-start" onClick={() => {
        const last = versions[versions.length - 1];
        const first = last ? last.lastSprint + 1 : 1;
        const name = (last && nextVersionName(last.name)) ?? '';
        onChange([...versions, { name, firstSprint: first, lastSprint: first + SPRINTS_PER_VERSION - 1 }]);
      }}><Plus size={14} />{tr('Версія')}</Button>
      <div className="text-[12px] text-muted">{tr('Без дати релізу — наступний день після останнього спринту. Останній спринт версії — стабілізація. Після останньої версії наступні рахуються автоматично: по 3 спринти, номер +1.')}</div>
    </div>
  );
}

function ReleaseField({ value, onChange }: { value?: string; onChange: (v: string | undefined) => void }): ReactElement {
  const [text, setText] = useState(value ? formatDMY(value) : '');
  return (
    <input aria-label={tr('Дата релізу')} placeholder={tr('ДД.ММ.РРРР')} value={text}
      onChange={(e) => {
        setText(e.target.value);
        if (e.target.value.trim() === '') onChange(undefined);
        else {
          const iso = parseDMY(e.target.value);
          if (iso) onChange(iso);
        }
      }}
      className="h-[30px] w-[120px] rounded-lg border-0 bg-input px-2 text-[13px] outline-none" />
  );
}

function TaskEditor({ task, settings, subjectCtx, onChange, onDelete, onMove }: {
  task: QuickTask; settings: Settings; subjectCtx: { sprint: number; version?: string };
  onChange: (p: Partial<QuickTask>) => void; onDelete: () => void; onMove: (dir: -1 | 1) => void;
}): ReactElement {
  const [hoursText, setHoursText] = useState(task.hours ? formatHours(task.hours) : '');
  const [activities, setActivities] = useState<Activity[]>([]);
  const [found, setFound] = useState<string>('');
  const [foundOk, setFoundOk] = useState(false);
  const subject = renderSubject(task.subject, subjectCtx);
  const deb = useDebounced(`${subject}|${task.trackerName}|${task.projectId}`, 500);

  useEffect(() => {
    getActivities(settings).then(setActivities).catch(() => setActivities([]));
  }, [settings]);

  useEffect(() => {
    if (!subject.trim()) {
      setFound('');
      return;
    }
    let alive = true;
    setFound(tr('шукаю…'));
    resolveQuickIssue(settings, subject, task.trackerName, task.projectId, true)
      .then((i) => { if (alive) { setFound(i ? `#${i.id} ✓` : tr('не знайдено')); setFoundOk(Boolean(i)); } })
      .catch((e) => { if (alive) { setFound(errorMessage(e)); setFoundOk(false); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deb]);

  const vis = task.visibility;
  const setVis = (v: QuickVisibility): void => onChange({ visibility: v });

  return (
    <div className="mt-2 flex flex-col gap-3.5 rounded-2xl bg-card p-[18px]">
      <div className="flex items-center gap-2">
        <span className="grow font-semibold">{task.name || tr('Без назви')}</span>
        <IconButton label={tr('Вище')} onClick={() => onMove(-1)}><ChevronDown size={16} className="rotate-180" /></IconButton>
        <IconButton label={tr('Нижче')} onClick={() => onMove(1)}><ChevronDown size={16} /></IconButton>
        <Switch label={tr('Увімкнено')} checked={task.enabled} onChange={(enabled) => onChange({ enabled })} />
      </div>
      <Field label={tr('Назва')}>
        <input value={task.name} onChange={(e) => onChange({ name: e.target.value })} className="h-[38px] rounded-xl border-0 bg-input px-3 outline-none" />
      </Field>
      <Field label={tr('Задача в Redmine (тема)')}>
        <input value={task.subject} onChange={(e) => onChange({ subject: e.target.value })} className="h-[38px] rounded-xl border-0 bg-input px-3 font-mono text-[13px] outline-none" />
        <span className="text-[12px] text-muted">{tr('Підстановки:')}{' '}<Code>{'{sprint}'}</Code> <Code>{'{sprint+1}'}</Code> <Code>{'{sprint-1}'}</Code> <Code>{'{version}'}</Code>
          {subject && <>{' '}{tr('· зараз:')}{' '}<span className="text-fg">{subject}</span> → <span className={foundOk ? 'text-good' : 'text-warn'}>{found}</span></>}
        </span>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={task.mode === 'range' ? tr('Години (з інтервалу)') : tr('Години')}>
          <input value={task.mode === 'range' ? '' : hoursText} disabled={task.mode === 'range'} placeholder={task.mode === 'range' ? tr('спитаю з–до') : tr('порожньо — спитаю')}
            onChange={(e) => { setHoursText(e.target.value); onChange({ hours: parseHours(e.target.value) }); }}
            className="h-[38px] rounded-xl border-0 bg-input px-3 outline-none disabled:opacity-50" />
        </Field>
        <Field label={tr('Коментар')}>
          <input value={task.comment} placeholder={tr('порожньо — спитаю')} onChange={(e) => onChange({ comment: e.target.value })}
            className="h-[38px] rounded-xl border-0 bg-input px-3 outline-none" />
        </Field>
      </div>
      <details className="text-[13px]">
        <summary className="cursor-pointer text-muted">{tr('Додатково: трекер, проєкт, активність, коли показувати, інтервал з–до')}</summary>
        <div className="mt-2.5 flex flex-col gap-1">
          <Row label={tr('Трекер (назва)')} hint={tr('Звужує пошук задачі')}>
            <TextField label={tr('Трекер')} value={task.trackerName} onChange={(trackerName) => onChange({ trackerName })} />
          </Row>
          <Row label={tr('Проєкт (id або identifier)')}>
            <TextField label={tr('Проєкт')} value={task.projectId} onChange={(projectId) => onChange({ projectId: projectId.trim() })} />
          </Row>
          <Row label={tr('Активність')}>
            <select aria-label={tr('Активність')} value={task.activityId ?? ''} onChange={(e) => onChange({ activityId: e.target.value ? Number(e.target.value) : null })}
              className="h-[30px] max-w-[200px] rounded-lg border-0 bg-input px-2 text-[13px] cursor-pointer">
              <option value="">{tr('остання використана')}</option>
              {activities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </Row>
          <Row label={tr('Режим')}>
            <SelectField label={tr('Режим')} value={task.mode} onChange={(mode) => onChange({ mode })}
              options={[{ value: 'simple', label: tr('години') }, { value: 'range', label: tr('інтервал з–до') }]} />
          </Row>
          <Row label={tr('Коли показувати')}>
            <span className="flex items-center gap-1.5">
              <SelectField label={tr('Коли показувати')} value={vis.kind}
                onChange={(k) => setVis(k === 'always' ? { kind: 'always' } : k === 'weekdays' ? { kind: 'weekdays', days: [0] } : { kind: k, days: 1 })}
                options={[
                  { value: 'always', label: tr('завжди') },
                  { value: 'firstDays', label: tr('перші N днів спринту') },
                  { value: 'lastDays', label: tr('останні N днів спринту') },
                  { value: 'weekdays', label: tr('у дні тижня') },
                ]} />
              {(vis.kind === 'firstDays' || vis.kind === 'lastDays') && (
                <NumberField label={tr('Днів')} value={vis.days} integer min={1} max={30} width={48} onChange={(n) => setVis({ kind: vis.kind, days: n })} />
              )}
            </span>
          </Row>
          {vis.kind === 'weekdays' && (
            <div className="flex gap-1 px-3 py-1">
              {weekdayLabels().map((l, i) => (
                <button key={l} type="button" aria-pressed={vis.days.includes(i)}
                  onClick={() => setVis({ kind: 'weekdays', days: vis.days.includes(i) ? vis.days.filter((d) => d !== i) : [...vis.days, i] })}
                  className={cx('h-8 w-9 rounded-lg text-[12px] font-semibold cursor-pointer', vis.days.includes(i) ? 'bg-accent-bg text-accent' : 'bg-chip text-muted')}>
                  {l}
                </button>
              ))}
            </div>
          )}
        </div>
      </details>
      <div className="flex">
        <Button variant="danger" onClick={onDelete}><Trash size={14} />{tr('Видалити')}</Button>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] text-fg/80">{label}</span>
      {children}
    </label>
  );
}

function Code({ children }: { children: string }): ReactElement {
  return <code className="rounded-md bg-chip px-1.5 py-px font-mono text-[12px]">{children}</code>;
}
