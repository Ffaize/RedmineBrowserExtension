import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { Activity } from '../../types/redmine';
import { Calendar, Check, Plus, Trash, Users } from '../../components/icons';
import { EmptyState } from '../../components/States';
import { useDebounced } from '../../components/hooks';
import { Button, IconButton, cx } from '../../components/ui';
import { getActivities, getVersions, resolveQuickIssue } from '../../lib/data';
import { formatDM, formatDMY, parseDMY, todayISO, weekdayLabels } from '../../lib/dates';
import { formatHours, parseHours } from '../../lib/format';
import {
  DEFAULT_QUICK_TASKS, isOneClick, missingFields, newQuickTaskId, renderSubject, type QuickTask, type QuickVisibility,
} from '../../lib/quickTasks';
import { errorMessage } from '../../lib/redmine';
import type { Settings } from '../../lib/settings';
import { releaseDate, ruleVersions, sprintContext, type VersionDef } from '../../lib/sprints';
import { Group, NumberField, Result, Row, SelectField, TextField, inputCls } from './fields';
import { Field, SortList, editorInput } from './SortList';
import type { SectionProps } from './useAutosave';
import { tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

/** Перший стандартний шаблон — основа для нового (масив-константа не порожній). */
const TEMPLATE = DEFAULT_QUICK_TASKS[0] as QuickTask;

export default function MeetingsSettings({ draft, set, rev }: SectionProps): ReactElement {
  const [open, setOpen] = useState<string | null>(null);
  const [versions, setVersions] = useState<VersionDef[]>(() => ruleVersions(draft.sprints.versionRule));
  const sp = draft.sprints;
  const tasks = draft.quickTasks;
  useEffect(() => {
    // getVersions не відхиляється: при помилці сам повертає версії за правилом (lib/data.ts)
    void getVersions(draft).then(setVersions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp.source, sp.redmineProject, sp.versionRule, sp.schedule]);

  const ctx = useMemo(() => sprintContext(todayISO(), sp.schedule, versions, draft.workdays), [sp.schedule, versions, draft.workdays]);
  const setSprints = (patch: Partial<Settings['sprints']>): void => set('sprints', { ...sp, ...patch });
  const setTasks = (list: QuickTask[]): void => set('quickTasks', list);
  const subjectCtx = { sprint: ctx.sprint.number, version: ctx.version?.name };

  return (
    <>
      <Group title={tr('Спринт')}>
        <div data-setting={tr('Спринт')} className="flex flex-wrap items-center gap-2 px-5 pt-4 pb-4">
          {tr('Спринт')}
          <NumberField label={tr('Номер опорного спринту')} value={sp.schedule.anchorSprint} integer min={1} width={60} onChange={(n) => setSprints({ schedule: { ...sp.schedule, anchorSprint: n } })} />
          {tr('почався')}
          <StartDate key={rev} value={sp.schedule.anchorStart} onChange={(anchorStart) => setSprints({ schedule: { ...sp.schedule, anchorStart } })} />
          {tr('і триває')}
          <NumberField label={tr('Днів у спринті')} value={sp.schedule.lengthDays} integer min={1} max={60} width={54} unit={tr('днів')} onChange={(n) => setSprints({ schedule: { ...sp.schedule, lengthDays: n } })} />
        </div>
        <Result icon={<Calendar size={17} />}>
          {trx('Зараз {0}, {1} – {2}, день {3} з {4}', <b key="s">S{ctx.sprint.number}{ctx.version && ` · ${ctx.version.name}`}</b>, formatDM(ctx.sprint.start), formatDM(ctx.sprint.end), ctx.workdayIndex, ctx.workdayTotal)}
          {ctx.stage === 'stabilization' && tr(' · стабілізація')}{ctx.release && tr('. Реліз {0}', formatDM(ctx.release))}
        </Result>
      </Group>

      <Group title={tr('Версії')}>
        <Row label={tr('Джерело версій')}>
          <SelectField label={tr('Джерело версій')} value={sp.source} onChange={(v) => setSprints({ source: v })}
            options={[{ value: 'manual', label: tr('за правилом') }, { value: 'redmine', label: tr('з Redmine') }]} />
        </Row>
        {sp.source === 'redmine' && (
          <Row label={tr('Проєкт у Redmine (id або identifier)')} hint={tr('Версії беруться з due_date; якщо не вдалося — рахуються за правилом нижче')}>
            <TextField label={tr('Проєкт версій')} value={sp.redmineProject} onChange={(v) => setSprints({ redmineProject: v.trim() })} />
          </Row>
        )}
        <VersionRuleEditor settings={draft} onChange={(versionRule) => setSprints({ versionRule })} />
      </Group>

      <Group title={tr('Шаблони')} action={<>
        <Button size="sm" variant="ghost" className="text-muted!" onClick={() => { setTasks(DEFAULT_QUICK_TASKS); setOpen(null); }}>{tr('Повернути стандартні')}</Button>
        <Button size="sm" variant="primary" onClick={() => {
          const t: QuickTask = { ...TEMPLATE, id: newQuickTaskId(), name: tr('Новий шаблон'), subject: '', hours: null, comment: '' };
          setTasks([...tasks, t]);
          setOpen(t.id);
        }}><Plus size={14} />{tr('Шаблон')}</Button>
      </>}>
        <div data-setting={tr('Шаблони')} className="border-b border-line px-5 py-3 text-[13px] text-muted">{tr('Є години і коментар — логується одним кліком. Чогось немає — спитаю лише це.')}</div>
        {tasks.length === 0 && <EmptyState icon={<Users size={20} />} title={tr('Шаблонів немає')} text={tr('Додай свій шаблон або поверни стандартні.')} />}
        <SortList
          items={tasks} onChange={setTasks} open={open} onOpen={setOpen}
          row={(t) => {
            const miss = missingFields(t);
            const good = isOneClick(t);
            return {
              title: t.name || tr('Без назви'),
              sub: [t.mode === 'simple' && t.hours && tr('{0} год', formatHours(t.hours)), t.comment && `«${t.comment}»`].filter(Boolean).join(' · ') || t.subject,
              tag: { good, text: good ? tr('1 клік') : miss.includes('range') ? tr('спитає з–до') : miss.includes('hours') ? tr('спитає години') : tr('спитає коментар') },
            };
          }}
        >
          {(t) => (
            <TaskEditor
              key={rev} task={t} settings={draft} subjectCtx={subjectCtx}
              onChange={(p) => setTasks(tasks.map((x) => (x.id === t.id ? { ...x, ...p } : x)))}
              onDelete={() => { setTasks(tasks.filter((x) => x.id !== t.id)); setOpen(null); }}
            />
          )}
        </SortList>
      </Group>
    </>
  );
}

/** Дата початку спринту: набране лишається в полі, а невірна дата підсвічується й не застосовується. */
function StartDate({ value, onChange }: { value: string; onChange: (iso: string) => void }): ReactElement {
  const [text, setText] = useState(formatDMY(value));
  return (
    <input aria-label={tr('Дата початку')} value={text} className={cx(inputCls, 'w-[116px] text-center', !parseDMY(text) && 'ring-2 ring-bad')}
      onChange={(e) => {
        setText(e.target.value);
        const iso = parseDMY(e.target.value);
        if (iso) onChange(iso);
      }} />
  );
}

/** Правило версій: назва першої версії, її перший спринт, спринтів у версії; далі — превʼю наступних. */
function VersionRuleEditor({ settings, onChange }: { settings: Settings; onChange: (r: Settings['sprints']['versionRule']) => void }): ReactElement {
  const { versionRule: rule, schedule } = settings.sprints;
  const today = sprintContext(todayISO(), schedule, ruleVersions(rule), settings.workdays);
  const all = ruleVersions(rule);
  // Поточна версія і дві наступні (або перші три, якщо поточної за правилом немає)
  const from = Math.max(0, all.findIndex((v) => v.name === today.version?.name));
  const preview = all.slice(from, from + 3);
  return (
    <div data-setting={tr('Версії')} className="flex flex-col gap-3 border-t border-line px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        {tr('Версія')}
        <TextField label={tr('Назва версії')} value={rule.name} onChange={(name) => onChange({ ...rule, name: name.trim() })} width={84} />
        {tr('починається зі спринту')}
        <NumberField label={tr('Перший спринт версії')} value={rule.firstSprint} integer min={1} width={56} onChange={(n) => onChange({ ...rule, firstSprint: n })} />
        {tr(', у кожній версії')}
        <NumberField label={tr('Спринтів у версії')} value={rule.sprintsPerVersion} integer min={1} max={20} width={48} onChange={(n) => onChange({ ...rule, sprintsPerVersion: n })} />
        {tr('спринти')}
      </div>
      <div className="flex flex-col gap-1 rounded-xl bg-bg px-3.5 py-2.5 text-[14px]" aria-label={tr('Наступні версії')}>
        {preview.map((v) => (
          <div key={v.name} className="flex items-center gap-2">
            <b className="w-16">{v.name}</b>
            <span className="text-muted">S{v.firstSprint}–S{v.lastSprint}</span>
            <span className="grow" />
            <span className="text-[12px] text-muted">{tr('реліз {0}', formatDM(releaseDate(v, schedule)))}</span>
          </div>
        ))}
      </div>
      <div className="text-[13px] text-muted">{tr('Далі версії рахуються самі: останнє число назви +1 (3.9.99 → 3.9.100). Реліз — наступний день після останнього спринту, він же — стабілізація.')}</div>
    </div>
  );
}

function TaskEditor({ task, settings, subjectCtx, onChange, onDelete }: {
  task: QuickTask; settings: Settings; subjectCtx: { sprint: number; version?: string };
  onChange: (p: Partial<QuickTask>) => void; onDelete: () => void;
}): ReactElement {
  const [hoursText, setHoursText] = useState(task.hours ? formatHours(task.hours) : '');
  const [activities, setActivities] = useState<Activity[]>([]);
  const [found, setFound] = useState<string>('');
  const [foundOk, setFoundOk] = useState(false);
  const [more, setMore] = useState(false);
  const subjectRef = useRef<HTMLInputElement>(null);
  const subject = renderSubject(task.subject, subjectCtx);
  const deb = useDebounced(`${subject}|${task.trackerName}|${task.projectId}`, 500);

  useEffect(() => {
    getActivities(settings).then(setActivities).catch(() => setActivities([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.url, settings.apiKey]);

  useEffect(() => {
    if (!subject.trim()) {
      setFound('');
      return;
    }
    let alive = true;
    setFound(tr('шукаю…'));
    setFoundOk(false);
    resolveQuickIssue(settings, subject, task.trackerName, task.projectId, true)
      .then((i) => { if (alive) { setFound(i ? tr('Знайшов #{0} «{1}»', i.id, i.subject) : tr('Не знайшов «{0}» у Redmine', subject)); setFoundOk(Boolean(i)); } })
      .catch((e) => { if (alive) { setFound(errorMessage(e)); setFoundOk(false); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deb]);

  const vis = task.visibility;
  const setVis = (v: QuickVisibility): void => onChange({ visibility: v });
  const range = task.mode === 'range';
  /** Вставляє підстановку туди, де стоїть курсор. */
  const insert = (token: string): void => {
    const el = subjectRef.current as HTMLInputElement;
    const at = el.selectionStart as number; // текстове поле
    onChange({ subject: task.subject.slice(0, at) + token + task.subject.slice(at) });
    el.focus();
  };

  return (
    <div className="flex flex-col gap-3.5 pl-7">
      <div className="flex flex-wrap gap-3">
        <Field label={tr('Назва')} className="flex-[1_1_200px]">
          <input aria-label={tr('Назва')} value={task.name} onChange={(e) => onChange({ name: e.target.value })} className={editorInput} />
        </Field>
        <Field label={tr('Коли показувати')} className="flex-[1_1_200px]">
          <span className="flex items-center gap-1.5">
            <select aria-label={tr('Коли показувати')} value={vis.kind} className={cx(editorInput, 'cursor-pointer')}
              onChange={(e) => {
                const k = e.target.value as QuickVisibility['kind'];
                setVis(k === 'always' ? { kind: k } : k === 'weekdays' ? { kind: k, days: [0] } : { kind: k, days: 1 });
              }}>
              <option value="always">{tr('завжди')}</option>
              <option value="firstDays">{tr('перші N днів спринту')}</option>
              <option value="lastDays">{tr('останні N днів спринту')}</option>
              <option value="weekdays">{tr('у дні тижня')}</option>
            </select>
            {(vis.kind === 'firstDays' || vis.kind === 'lastDays') && <NumberField label={tr('Днів')} value={vis.days} integer min={1} max={30} width={54} onChange={(n) => setVis({ kind: vis.kind, days: n })} />}
          </span>
          {vis.kind === 'weekdays' && (
            <span className="flex flex-wrap gap-1">
              {weekdayLabels().map((l, i) => (
                <button key={l} type="button" aria-pressed={vis.days.includes(i)}
                  onClick={() => setVis({ kind: 'weekdays', days: vis.days.includes(i) ? vis.days.filter((d) => d !== i) : [...vis.days, i] })}
                  className={cx('press h-8 w-9 rounded-[10px] text-[13px] font-semibold cursor-pointer', vis.days.includes(i) ? 'bg-accent text-on-accent' : 'bg-chip text-muted')}>
                  {l}
                </button>
              ))}
            </span>
          )}
        </Field>
      </div>
      <Field label={tr('Тема задачі в Redmine')}>
        <input ref={subjectRef} aria-label={tr('Тема задачі')} value={task.subject} onChange={(e) => onChange({ subject: e.target.value })} className={editorInput} />
      </Field>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        {([['{sprint}', tr('+ номер спринту')], ['{sprint+1}', tr('+ наступний спринт')], ['{sprint-1}', tr('+ попередній спринт')], ['{version}', tr('+ версія')]] as const).map(([token, label]) => (
          <button key={token} type="button" title={token} onClick={() => insert(token)} className="press h-[30px] rounded-[10px] bg-chip px-2.5 font-semibold hover:bg-track cursor-pointer">{label}</button>
        ))}
        {subject && <span className={cx('flex items-center gap-1.5', foundOk ? 'text-good' : 'text-warn')}>{foundOk && <Check size={15} />}{found}</span>}
      </div>
      <div className="flex flex-wrap gap-3">
        <Field label={range ? tr('Години (з інтервалу)') : tr('Години')} className="flex-[1_1_200px]">
          <input aria-label={tr('Години')} value={range ? '' : hoursText} disabled={range} placeholder={range ? tr('спитаю з–до') : tr('порожньо — спитаю')}
            onChange={(e) => { setHoursText(e.target.value); onChange({ hours: parseHours(e.target.value) }); }} className={editorInput} />
        </Field>
        <Field label={tr('Коментар')} className="flex-[1_1_200px]">
          <input aria-label={tr('Коментар')} value={task.comment} placeholder={tr('порожньо — спитаю')} onChange={(e) => onChange({ comment: e.target.value })} className={editorInput} />
        </Field>
      </div>
      {more && (
        <div className="anim-expand flex flex-wrap gap-3">
          <Field label={tr('Трекер (назва)')} className="flex-[1_1_200px]">
            <input aria-label={tr('Трекер')} value={task.trackerName} placeholder={tr('Звужує пошук задачі')} onChange={(e) => onChange({ trackerName: e.target.value })} className={editorInput} />
          </Field>
          <Field label={tr('Проєкт (id або identifier)')} className="flex-[1_1_200px]">
            <input aria-label={tr('Проєкт')} value={task.projectId} onChange={(e) => onChange({ projectId: e.target.value.trim() })} className={editorInput} />
          </Field>
          <Field label={tr('Активність')} className="flex-[1_1_200px]">
            <select aria-label={tr('Активність')} value={task.activityId ?? ''} onChange={(e) => onChange({ activityId: e.target.value ? Number(e.target.value) : null })} className={cx(editorInput, 'cursor-pointer')}>
              <option value="">{tr('остання використана')}</option>
              {activities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </Field>
          <Field label={tr('Як питати час')} className="flex-[1_1_200px]">
            <select aria-label={tr('Як питати час')} value={task.mode} onChange={(e) => onChange({ mode: e.target.value as QuickTask['mode'] })} className={cx(editorInput, 'cursor-pointer')}>
              <option value="simple">{tr('години')}</option>
              <option value="range">{tr('інтервал з–до')}</option>
            </select>
          </Field>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" className="-ml-3 text-accent!" aria-expanded={more} onClick={() => setMore(!more)}>{tr('Ще: трекер, проєкт, активність, час з–до')}</Button>
        <span className="grow" />
        <IconButton label={tr('Видалити шаблон')} className="text-bad!" onClick={onDelete}><Trash size={16} /></IconButton>
      </div>
    </div>
  );
}
