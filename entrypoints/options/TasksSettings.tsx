import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import type { IdName, IssueStatus } from '../../types/redmine';
import { ACTION_ICON } from '../../components/actionIcons';
import { ChevronDown, ChevronLeft, ListTodo, Plus, Trash, X } from '../../components/icons';
import { EmptyState } from '../../components/States';
import { useToast } from '../../components/Toast';
import { Button, IconButton, SectionLabel, Segmented, Spinner, Switch, cx } from '../../components/ui';
import { getMyTasks, getProjectCustomFields, getProjectMembers, getStatuses } from '../../lib/data';
import { sendMessage } from '../../lib/messages';
import { errorMessage } from '../../lib/redmine';
import type { Settings } from '../../lib/settings';
import { cacheClear, saveSettings } from '../../lib/storage';
import {
  ACTION_ICONS, DEFAULT_ACTIONS, INPUT_LABELS, INPUT_TYPES, STD_FIELD_LABELS, TEAM_PRESET, describeAction, fieldLabel, inputToken, newActionId,
  normName, sameUser, type FieldChange, type FieldRef, type StdField, type TaskAction, type ValueSpec,
} from '../../lib/taskActions';
import { connectGitLab } from './connect';
import { Row, SelectField } from './fields';
import { tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

export const ICON_LABELS: Record<TaskAction['icon'], string> = {
  play: 'Старт', review: 'Рев’ю', test: 'Тест', log: 'Час', check: 'Готово', pause: 'Пауза', send: 'Надіслати', flag: 'Прапорець', undo: 'Повернути',
};

type Mode = ValueSpec['kind'];

export const MODE_LABELS: Record<Mode, string> = {
  value: 'значення', user: 'користувач', me: 'я', field: 'з поля задачі', mrLinks: 'посилання на MR', clear: 'очистити',
};

/** Які режими значення має сенс пропонувати для поля. */
function modesFor(f: FieldRef): Mode[] {
  if (f.kind === 'custom') return ['value', 'user', 'me', 'mrLinks', 'clear'];
  switch (f.field) {
    case 'assignee': return ['me', 'user', 'field', 'clear'];
    case 'fixedVersion': return ['value', 'clear'];
    default: return ['value'];
  }
}

function defaultValue(mode: Mode, prev: ValueSpec): ValueSpec {
  const text = prev.kind === 'value' ? prev.value : prev.kind === 'user' ? prev.name : '';
  switch (mode) {
    case 'value': return { kind: 'value', value: text };
    case 'user': return { kind: 'user', name: text };
    case 'me': return { kind: 'me' };
    case 'field': return { kind: 'field', name: '' };
    case 'mrLinks': return { kind: 'mrLinks' };
    case 'clear': return { kind: 'clear' };
  }
}

const OTHER = '__other';
const fieldKey = (f: FieldRef): string => (f.kind === 'std' ? `std:${f.field}` : `cf:${f.name}`);

export default function TasksSettings({ settings, onBack }: { settings: Settings; onBack: () => void }): ReactElement {
  const toast = useToast();
  const [draft, setDraft] = useState<Settings>(settings);
  const [sel, setSel] = useState<string | null>(settings.tasks.actions[0]?.id ?? null);
  const [saving, setSaving] = useState(false);
  const [rev, setRev] = useState(0);
  const [statuses, setStatuses] = useState<IssueStatus[]>([]);
  const [fields, setFields] = useState<IdName[]>([]);
  const [users, setUsers] = useState<IdName[]>([]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);

  useEffect(() => {
    getStatuses(settings).then(setStatuses).catch(() => setStatuses([]));
    // Поля й люди — з проєктів моїх тасок: поля проєкту + поля самих задач, учасники проєктів
    void (async () => {
      const list = await getMyTasks(settings).catch(() => []);
      const projects = [...new Set(list.map((i) => i.project.id))];
      const all = <T,>(load: (id: number) => Promise<T[]>): Promise<T[]> =>
        Promise.all(projects.map((id) => load(id).catch(() => [] as T[]))).then((x) => x.flat());
      const [pf, members] = await Promise.all([all((id) => getProjectCustomFields(settings, id)), all((id) => getProjectMembers(settings, id))]);
      setFields(uniqueById([...pf, ...list.flatMap((i) => (i.custom_fields ?? []).map((f) => ({ id: f.id, name: f.name })))]));
      setUsers(uniqueById(members));
    })();
  }, [settings]);

  const actions = draft.tasks.actions;
  const setActions = (list: TaskAction[]): void => setDraft((d) => ({ ...d, tasks: { ...d.tasks, actions: list } }));
  const update = (id: string, patch: Partial<TaskAction>): void => setActions(actions.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  const gl = draft.gitlab;
  const setGl = (patch: Partial<Settings['gitlab']>): void => setDraft((d) => ({ ...d, gitlab: { ...d.gitlab, ...patch } }));

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      const saved = await saveSettings(draft);
      setDraft(saved);
      await cacheClear('tasks:');
      await sendMessage({ type: 'settingsSaved' });
      toast({ text: tr('Збережено'), duration: 2500 });
    } catch (e) {
      toast({ text: errorMessage(e), tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const selected = actions.find((a) => a.id === sel) ?? null;

  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-7 px-6 pt-9 pb-28">
      <div className="flex items-center gap-2">
        <IconButton label={tr('Назад до налаштувань')} onClick={onBack}><ChevronLeft size={18} /></IconButton>
        <h1 className="text-[22px] font-semibold tracking-[-0.01em]">{tr('Таски й екшени')}</h1>
      </div>

      <section className="flex flex-col">
        <SectionLabel>{tr('GitLab — для пошуку merge requests')}</SectionLabel>
        <GitLabCard gitlab={gl} onChange={setGl} />
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-center">
          <span className="grow text-[12px] font-semibold uppercase tracking-[.4px] text-muted">{tr('Екшени')}</span>
          <Button size="sm" variant="ghost" onClick={() => { setActions(DEFAULT_ACTIONS); setSel((DEFAULT_ACTIONS[0] as TaskAction).id); }}>{tr('Стандартні')}</Button>
          <Button size="sm" variant="ghost" onClick={() => { setActions(TEAM_PRESET); setSel((TEAM_PRESET[0] as TaskAction).id); }}>{tr('Команда')}</Button>
          <Button size="sm" variant="primary" onClick={() => {
            const a: TaskAction = {
              id: newActionId(), name: tr('Новий екшен'), icon: 'flag', type: 'update', fromStatuses: [], confirm: false, enabled: true,
              changes: [{ field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: '' } }],
            };
            setActions([...actions, a]);
            setSel(a.id);
          }}><Plus size={14} />{tr('Екшен')}</Button>
        </div>
        <div className="text-[13px] leading-relaxed text-muted">{tr('Екшен — іконка біля таски в popup. Показується лише для вибраних статусів і за один клік змінює поля задачі. Значення задаються назвами (статус, користувач, поле) — id знайду сам.')}</div>

        <div className="overflow-hidden rounded-2xl bg-card">
          {actions.length === 0 && <EmptyState icon={<ListTodo size={20} />} title={tr('Екшенів немає')} text={tr('Додай екшен або поверни стандартні — і біля тасок у popup з’являться кнопки.')} />}
          {actions.map((a) => {
            const Icon = ACTION_ICON[a.icon];
            return (
              <button key={a.id} type="button" onClick={() => setSel(a.id)}
                className={cx('flex w-full items-center gap-3 border-t border-line px-4 py-3 text-left first:border-t-0 cursor-pointer', sel === a.id ? 'bg-accent-bg' : 'hover:bg-hover')}>
                <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', a.enabled ? 'bg-accent-bg text-accent' : 'bg-chip text-muted')}>
                  <Icon size={14} />
                </span>
                <div className="min-w-0 grow">
                  <div className="font-semibold">{a.name || tr('Без назви')}</div>
                  <div className="truncate text-[12px] text-muted">
                    {a.fromStatuses.length ? tr('з {0}', a.fromStatuses.join(', ')) : tr('з будь-якого статусу')} · {describeAction(a) || tr('нічого не змінює')}
                  </div>
                </div>
                {!a.enabled && <span className="shrink-0 rounded-full bg-chip px-2.5 py-0.5 text-[12px] font-semibold text-muted">{tr('вимкнено')}</span>}
              </button>
            );
          })}
        </div>

        {selected && (
          <ActionEditor
            key={`${selected.id}:${rev}`}
            action={selected}
            statuses={statuses}
            fields={fields}
            users={users}
            onChange={(p) => update(selected.id, p)}
            onDelete={() => { setActions(actions.filter((a) => a.id !== selected.id)); setSel(null); }}
            onMove={(dir) => {
              const list = [...actions];
              const i = list.findIndex((a) => a.id === selected.id);
              const j = i + dir;
              if (j < 0 || j >= list.length) return;
              // межі перевірено вище — обидва елементи існують
              [list[i], list[j]] = [list[j] as TaskAction, list[i] as TaskAction];
              setActions(list);
            }}
          />
        )}
      </section>

      <div className="fixed inset-x-0 bottom-0 border-t border-line bg-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-[720px] items-center gap-3 px-6 py-3">
          <span className="grow text-[13px] text-muted">{dirty ? tr('Є незбережені зміни') : tr('Усі зміни збережено')}</span>
          {dirty && <Button variant="ghost" onClick={() => { setDraft(settings); setRev((r) => r + 1); }}>{tr('Скасувати')}</Button>}
          <Button variant="primary" size="lg" disabled={!dirty || saving} onClick={() => void save()}>{saving && <Spinner size={14} />}{tr('Зберегти')}</Button>
        </div>
      </div>
    </div>
  );
}

function GitLabCard({ gitlab, onChange }: { gitlab: Settings['gitlab']; onChange: (p: Partial<Settings['gitlab']>) => void }): ReactElement {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const check = async (): Promise<void> => {
    setBusy(true);
    const r = await connectGitLab(gitlab.url, gitlab.token);
    if (r.ok) onChange({ url: r.url });
    setResult(r.ok ? { ok: true, text: tr('Підключено як {0}', r.name) } : { ok: false, text: r.error });
    setBusy(false);
  };
  const input = 'h-[34px] rounded-lg border-0 bg-input px-2.5 text-[13px] outline-none';
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-card p-4">
      <Row label={tr('Адреса GitLab')}>
        <input aria-label={tr('Адреса GitLab')} placeholder="https://gitlab.example.com" value={gitlab.url}
          onChange={(e) => { onChange({ url: e.target.value }); setResult(null); }} className={input} style={{ width: 280 }} />
      </Row>
      <Row label="Personal access token" hint={tr('GitLab → Preferences → Access tokens, scope read_api. Зберігається лише локально')}>
        <input aria-label={tr('Токен GitLab')} type="password" autoComplete="off" value={gitlab.token}
          onChange={(e) => { onChange({ token: e.target.value.trim() }); setResult(null); }} className={input} style={{ width: 280 }} />
      </Row>
      <Row label={tr('Чиї MR шукати')} hint={tr('Номер задачі шукаю в назві гілки та заголовку відкритих MR')}>
        <SelectField label={tr('Чиї MR шукати')} value={gitlab.scope} onChange={(scope) => onChange({ scope })}
          options={[{ value: 'created_by_me', label: tr('створені мною') }, { value: 'assigned_to_me', label: tr('призначені на мене') }, { value: 'all', label: tr('усі доступні') }]} />
      </Row>
      <div className="flex items-center gap-3 pt-1">
        <Button size="sm" onClick={() => void check()} disabled={busy}>{busy && <Spinner size={12} />}{tr('Перевірити підключення')}</Button>
        {result && <span className={cx('text-[13px]', result.ok ? 'text-good' : 'text-bad')}>{result.text}</span>}
      </div>
    </div>
  );
}

function ActionEditor({ action, statuses, fields, users, onChange, onDelete, onMove }: {
  action: TaskAction; statuses: IssueStatus[]; fields: IdName[]; users: IdName[];
  onChange: (p: Partial<TaskAction>) => void; onDelete: () => void; onMove: (dir: -1 | 1) => void;
}): ReactElement {
  const [newStatus, setNewStatus] = useState('');
  const has = (name: string): boolean => action.fromStatuses.some((s) => normName(s) === normName(name));
  const toggle = (name: string): void => onChange({
    fromStatuses: has(name) ? action.fromStatuses.filter((s) => normName(s) !== normName(name)) : [...action.fromStatuses, name],
  });
  // Статуси з екшену, яких немає в Redmine, теж показуємо — щоб їх можна було прибрати
  const unknown = action.fromStatuses.filter((n) => statuses.length > 0 && !statuses.some((s) => normName(s.name) === normName(n)));
  const chips = statuses.length ? statuses.map((s) => s.name) : action.fromStatuses;
  const setChange = (i: number, c: FieldChange): void => onChange({ changes: action.changes.map((x, j) => (j === i ? c : x)) });

  return (
    <div className="mt-2 flex flex-col gap-4 rounded-2xl bg-card p-[18px]">
      <div className="flex items-center gap-2">
        <span className="grow font-semibold">{action.name || tr('Без назви')}</span>
        <IconButton label={tr('Вище')} onClick={() => onMove(-1)}><ChevronDown size={16} className="rotate-180" /></IconButton>
        <IconButton label={tr('Нижче')} onClick={() => onMove(1)}><ChevronDown size={16} /></IconButton>
        <Switch label={tr('Увімкнено')} checked={action.enabled} onChange={(enabled) => onChange({ enabled })} />
      </div>

      <Field label={tr('Назва (підказка на іконці)')}>
        <input aria-label={tr('Назва екшену')} value={action.name} onChange={(e) => onChange({ name: e.target.value })} className="h-[38px] rounded-xl border-0 bg-input px-3 outline-none" />
      </Field>

      <Field label={tr('Що робить')}>
        <Segmented
          value={action.type}
          onChange={(type) => onChange({ type })}
          options={[{ value: 'update', label: tr('Змінює поля') }, { value: 'log', label: tr('Залогувати час') }]}
        />
      </Field>

      <Field label={tr('Іконка')}>
        <div role="radiogroup" aria-label={tr('Іконка')} className="flex flex-wrap gap-1.5">
          {ACTION_ICONS.map((k) => {
            const Icon = ACTION_ICON[k];
            return (
              <button key={k} type="button" role="radio" aria-checked={action.icon === k} aria-label={tr(ICON_LABELS[k])} title={tr(ICON_LABELS[k])}
                onClick={() => onChange({ icon: k })}
                className={cx('press flex h-9 w-9 items-center justify-center rounded-full cursor-pointer',
                  action.icon === k ? 'bg-accent text-white' : 'bg-chip text-muted hover:text-fg')}>
                <Icon size={15} />
              </button>
            );
          })}
        </div>
      </Field>

      <Field label={tr('З яких статусів показувати{0}', action.fromStatuses.length ? '' : tr(' — зараз з будь-якого'))}>
        <div className="flex flex-wrap gap-1.5">
          {[...chips, ...unknown].map((name) => (
            <button key={name} type="button" aria-pressed={has(name)} onClick={() => toggle(name)}
              title={unknown.includes(name) ? tr('Такого статусу в Redmine немає') : undefined}
              className={cx('press h-7 rounded-full px-2.5 text-[12px] font-semibold cursor-pointer',
                unknown.includes(name) ? 'bg-warn-bg text-warn' : has(name) ? 'bg-accent text-white' : 'bg-chip text-muted hover:text-fg')}>
              {name}{unknown.includes(name) && <X size={11} className="ml-1 inline" />}
            </button>
          ))}
          {statuses.length === 0 && (
            <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); if (newStatus.trim()) { toggle(newStatus.trim()); setNewStatus(''); } }}>
              <input aria-label={tr('Додати статус')} placeholder={tr('+ статус')} value={newStatus} onChange={(e) => setNewStatus(e.target.value)}
                className="h-7 w-[120px] rounded-full border-0 bg-input px-2.5 text-[12px] outline-none" />
            </form>
          )}
        </div>
      </Field>

      {action.type === 'log' ? (
        <div className="rounded-xl bg-bg/60 px-3 py-2.5 text-[13px] text-muted">
          {tr('Відкриває форму логування часу з цією задачею: години, дата, активність, коментар. Після збереження повертає на вкладку «Таски».')}
        </div>
      ) : (
        <>
          <Field label={tr('Що змінити')}>
            <div className="flex flex-col gap-1.5">
              {action.changes.map((c, i) => (
                <ChangeRow key={i} change={c} statuses={statuses} fields={fields} users={users}
                  onChange={(nc) => setChange(i, nc)} onDelete={() => onChange({ changes: action.changes.filter((_, j) => j !== i) })} />
              ))}
              <Button size="sm" className="self-start" onClick={() => onChange({ changes: [...action.changes, { field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: '' } }] })}>
                <Plus size={14} />{tr('Поле')}
              </Button>
              <div className="text-[12px] text-muted">
                {trx('У значеннях: {0} {1} — поточна версія і спринт.', <Code key="v">{'{version}'}</Code>, <Code key="s">{'{sprint}'}</Code>)}{' '}
                {trx('{0} — поле вводу перед запуском (тип version, sprint, text або mr; можна {1}), текст довкола лишається.',
                  <Code key="i">{'{input;type:version}'}</Code>, <Code key="d">{'default:…'}</Code>)}{' '}
                {tr('«Посилання на MR» дописує відкриті MR з GitLab з нового рядка.')}
              </div>
            </div>
          </Field>
          {statuses.length > 0 && action.changes.some((c) => c.field.kind === 'std' && c.field.field === 'status') && (
            <Field label={tr('Якщо напряму не можна — спершу в статус')}>
              <select aria-label={tr('Проміжний статус')} value={action.via ?? ''} onChange={(e) => onChange({ via: e.target.value })}
                className="h-[38px] rounded-xl border-0 bg-input px-3 outline-none">
                <option value="">{tr('— не переводити —')}</option>
                {statuses.map((x) => <option key={x.id} value={x.name}>{x.name}</option>)}
              </select>
            </Field>
          )}

          <Row label={tr('Перед запуском показати форму')} hint={tr('Що зміниться + поля вводу. Якщо в значеннях є {input}, форма буде завжди')}>
            <Switch label={tr('Підтвердження')} checked={action.confirm} onChange={(confirm) => onChange({ confirm })} />
          </Row>
        </>
      )}

      <div className="flex">
        <Button variant="danger" onClick={onDelete}><Trash size={14} />{tr('Видалити')}</Button>
      </div>
    </div>
  );
}

function ChangeRow({ change, statuses, fields, users, onChange, onDelete }: {
  change: FieldChange; statuses: IssueStatus[]; fields: IdName[]; users: IdName[];
  onChange: (c: FieldChange) => void; onDelete: () => void;
}): ReactElement {
  const f = change.field;
  const v = change.value;
  const [editing, setEditing] = useState(false);
  const other = f.kind === 'custom' && (f.name === '' || editing);
  // Збережене поле, якого немає серед полів Redmine, теж лишаємо в списку — щоб було видно, що вибрано
  const known = f.kind === 'custom' ? fields.find((x) => x.id === f.id) ?? fields.find((x) => normName(x.name) === normName(f.name)) : undefined;
  const names = useMemo(() => {
    const list = [...new Set(fields.map((x) => x.name))].sort((a, b) => a.localeCompare(b));
    return f.kind === 'custom' && f.name && !known ? [...list, f.name] : list;
  }, [fields, f, known]);
  const sel = 'h-[34px] rounded-lg border-0 bg-input px-2 text-[13px] outline-none cursor-pointer';
  const isStatus = f.kind === 'std' && f.field === 'status';
  const textual = f.kind === 'custom' || (f.kind === 'std' && f.field === 'notes');

  const setField = (key: string): void => {
    if (key === OTHER) {
      setEditing(true);
      onChange({ field: { kind: 'custom', name: '' }, value: v });
      return;
    }
    setEditing(false);
    const nf: FieldRef = key.startsWith('std:')
      ? { kind: 'std', field: key.slice(4) as StdField }
      : { kind: 'custom', name: key.slice(3), ...idOf(fields.find((x) => x.name === key.slice(3))) };
    const modes = modesFor(nf);
    onChange({ field: nf, value: modes.includes(v.kind) ? v : defaultValue(modes[0] as Mode, v) });
  };

  // Попередження: що з цього Redmine не знає (списки завантажились, а значення там немає)
  const warn = f.kind === 'custom' && f.name && fields.length > 0 && !known
    ? tr('Такого поля немає в проєктах твоїх тасок — екшен його пропустить')
    : isStatus && v.kind === 'value' && v.value && statuses.length > 0 && !statuses.some((x) => normName(x.name) === normName(v.value))
      ? tr('Такого статусу в Redmine немає')
      : v.kind === 'user' && v.name && users.length > 0 && !users.some((u) => u.id === v.id || sameUser(u.name, v.name))
        ? tr('Цього користувача немає в проєктах твоїх тасок')
        : v.kind === 'field' && v.name && fields.length > 0 && !fields.some((x) => x.id === v.id || normName(x.name) === normName(v.name))
          ? tr('Такого поля немає в проєктах твоїх тасок — виконавець не зміниться')
          : null;

  let valueInput: ReactElement | null = null;
  if (v.kind === 'value' && isStatus && statuses.length > 0) {
    const has = statuses.some((x) => x.name === v.value);
    valueInput = (
      <select aria-label={tr('Значення: {0}', fieldLabel(f))} value={v.value} onChange={(e) => onChange({ field: f, value: { kind: 'value', value: e.target.value } })} className={cx(sel, 'grow')}>
        {!has && <option value={v.value}>{v.value || tr('— вибери статус —')}</option>}
        {statuses.map((x) => <option key={x.id} value={x.name}>{x.name}</option>)}
      </select>
    );
  } else if (v.kind === 'user' && users.length > 0) {
    const hit = users.find((u) => u.id === v.id) ?? users.find((u) => sameUser(u.name, v.name));
    valueInput = (
      <select aria-label={tr('Значення: {0}', fieldLabel(f) || tr('поле'))} value={hit ? String(hit.id) : ''}
        onChange={(e) => {
          const u = users.find((x) => String(x.id) === e.target.value) as IdName; // option лише з users
          onChange({ field: f, value: { kind: 'user', name: u.name, id: u.id } });
        }} className={cx(sel, 'grow')}>
        {!hit && <option value="">{v.name || tr('— вибери людину —')}</option>}
        {[...users].sort((a, b) => a.name.localeCompare(b.name)).map((u) => <option key={u.id} value={String(u.id)}>{u.name}</option>)}
      </select>
    );
  } else if (v.kind === 'field') {
    const hit = fields.find((x) => x.id === v.id) ?? fields.find((x) => normName(x.name) === normName(v.name));
    valueInput = (
      <select aria-label={tr('Значення: {0}', fieldLabel(f))} value={hit ? hit.name : v.name}
        onChange={(e) => onChange({ field: f, value: { kind: 'field', name: e.target.value, ...idOf(fields.find((x) => x.name === e.target.value)) } })}
        className={cx(sel, 'grow')}>
        {!hit && <option value={v.name}>{v.name || tr('— вибери поле —')}</option>}
        {[...fields].sort((a, b) => a.name.localeCompare(b.name)).map((x) => <option key={x.id} value={x.name}>{x.name}</option>)}
      </select>
    );
  } else if (v.kind === 'value' || v.kind === 'user') {
    const text = v.kind === 'value' ? v.value : v.name;
    valueInput = (
      <input
        aria-label={tr('Значення: {0}', fieldLabel(f) || tr('поле'))}
        placeholder={v.kind === 'user' ? tr('Ім’я Прізвище') : tr('значення')}
        value={text}
        onChange={(e) => onChange({ field: f, value: defaultValue(v.kind, { kind: 'value', value: e.target.value }) })}
        className="h-[34px] min-w-[140px] grow rounded-lg border-0 bg-input px-2 text-[13px] outline-none"
      />
    );
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-xl bg-bg/60 p-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <select aria-label={tr('Поле')} value={other ? OTHER : fieldKey(f)} onChange={(e) => setField(e.target.value)} className={cx(sel, 'max-w-[180px]')}>
          <optgroup label={tr('Стандартні')}>
            {(Object.keys(STD_FIELD_LABELS) as StdField[]).map((k) => <option key={k} value={`std:${k}`}>{tr(STD_FIELD_LABELS[k])}</option>)}
          </optgroup>
          <optgroup label={tr('Кастомні')}>
            {names.map((n) => <option key={n} value={`cf:${n}`}>{n}</option>)}
            <option value={OTHER}>{tr('інше поле…')}</option>
          </optgroup>
        </select>
        {other && (
          <input aria-label={tr('Назва поля')} placeholder={tr('Назва поля в Redmine')} value={(f as Extract<FieldRef, { kind: 'custom' }>).name /* other ⇒ кастомне поле */}
            onChange={(e) => onChange({ field: { kind: 'custom', name: e.target.value }, value: v })}
            className="h-[34px] w-[150px] rounded-lg border-0 bg-input px-2 text-[13px] outline-none" />
        )}
        <span className="text-muted">→</span>
        {modesFor(f).length > 1 && (
          <select aria-label={tr('Режим')} value={v.kind} onChange={(e) => onChange({ field: f, value: defaultValue(e.target.value as Mode, v) })} className={sel}>
            {modesFor(f).map((m) => <option key={m} value={m}>{tr(MODE_LABELS[m])}</option>)}
          </select>
        )}
        {valueInput}
        <span className="grow" />
        <IconButton label={tr('Прибрати поле')} onClick={onDelete}><Trash size={14} /></IconButton>
      </div>
      {v.kind === 'value' && textual && (
        <div className="flex flex-wrap items-center gap-1 pl-0.5">
          <span className="text-[12px] text-muted">{tr('Вставити поле вводу:')}</span>
          {INPUT_TYPES.map((t) => (
            <button key={t} type="button" onClick={() => onChange({ field: f, value: { kind: 'value', value: v.value + inputToken(t) } })}
              className="press h-6 rounded-full bg-chip px-2 text-[12px] font-semibold text-muted hover:text-fg cursor-pointer">
              + {tr(INPUT_LABELS[t])}
            </button>
          ))}
        </div>
      )}
      {warn && <div className="pl-0.5 text-[12px] text-warn">{warn}</div>}
    </div>
  );
}

const idOf = (x: IdName | undefined): { id?: number } => (x ? { id: x.id } : {});

function uniqueById(list: IdName[]): IdName[] {
  return [...new Map(list.map((x) => [x.id, x])).values()];
}

function Field({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] text-fg/80">{label}</span>
      {children}
    </div>
  );
}

function Code({ children }: { children: string }): ReactElement {
  return <code className="rounded-md bg-chip px-1.5 py-px font-mono text-[12px]">{children}</code>;
}
