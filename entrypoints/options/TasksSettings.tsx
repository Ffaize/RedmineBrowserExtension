import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { IdName, IssueStatus } from '../../types/redmine';
import { ACTION_ICON } from '../../components/actionIcons';
import { ListTodo, Plus, Trash, X } from '../../components/icons';
import { EmptyState } from '../../components/States';
import { Button, IconButton, Segmented, Switch, cx } from '../../components/ui';
import { getMyTasks, getProjectCustomFields, getProjectMembers, getStatuses } from '../../lib/data';
import {
  ACTION_ICONS, DEFAULT_ACTIONS, INPUT_LABELS, INPUT_TYPES, STD_FIELD_LABELS, TEAM_PRESET, describeAction, fieldLabel, inputToken, newActionId,
  normName, sameUser, type FieldChange, type FieldRef, type StdField, type TaskAction, type ValueSpec,
} from '../../lib/taskActions';
import { Group } from './fields';
import { Field, SortList, editorInput } from './SortList';
import type { SectionProps } from './useAutosave';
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

export default function TasksSettings({ draft, set, rev }: SectionProps): ReactElement {
  const [open, setOpen] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<IssueStatus[]>([]);
  const [fields, setFields] = useState<IdName[]>([]);
  const [users, setUsers] = useState<IdName[]>([]);

  useEffect(() => {
    getStatuses(draft).then(setStatuses).catch(() => setStatuses([]));
    // Поля й люди — з проєктів моїх тасок: поля проєкту + поля самих задач, учасники проєктів
    void (async () => {
      const list = await getMyTasks(draft).catch(() => []);
      const projects = [...new Set(list.map((i) => i.project.id))];
      const all = <T,>(load: (id: number) => Promise<T[]>): Promise<T[]> =>
        Promise.all(projects.map((id) => load(id).catch(() => [] as T[]))).then((x) => x.flat());
      const [pf, members] = await Promise.all([all((id) => getProjectCustomFields(draft, id)), all((id) => getProjectMembers(draft, id))]);
      setFields(uniqueById([...pf, ...list.flatMap((i) => (i.custom_fields ?? []).map((f) => ({ id: f.id, name: f.name })))]));
      setUsers(uniqueById(members));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.url, draft.apiKey]);

  const actions = draft.tasks.actions;
  const setActions = (list: TaskAction[]): void => set('tasks', { ...draft.tasks, actions: list });

  return (
    <Group title={tr('Кнопки')} action={<>
      <Button size="sm" variant="ghost" className="text-muted!" onClick={() => { setActions(DEFAULT_ACTIONS); setOpen(null); }}>{tr('Повернути стандартні')}</Button>
      <Button size="sm" variant="ghost" className="text-muted!" onClick={() => { setActions(TEAM_PRESET); setOpen(null); }}>{tr('Набір команди')}</Button>
      <Button size="sm" variant="primary" onClick={() => {
        const a: TaskAction = {
          id: newActionId(), name: tr('Нова кнопка'), icon: 'flag', type: 'update', fromStatuses: [], confirm: false, enabled: true,
          changes: [{ field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: '' } }],
        };
        setActions([...actions, a]);
        setOpen(a.id);
      }}><Plus size={14} />{tr('Кнопка')}</Button>
    </>}>
      <div data-setting={tr('Кнопки')} className="border-b border-line px-5 py-3 text-[13px] text-muted">{tr('Кнопка з’являється біля таски у вибраних статусах і одним кліком змінює її поля. Перша доступна видна одразу, решта — за «⋯».')}</div>
      {actions.length === 0 && <EmptyState icon={<ListTodo size={20} />} title={tr('Кнопок немає')} text={tr('Додай свою або поверни стандартні.')} />}
      <SortList
        items={actions} onChange={setActions} open={open} onOpen={setOpen}
        row={(a) => {
          const Icon = ACTION_ICON[a.icon];
          return {
            title: a.name || tr('Без назви'),
            sub: `${a.fromStatuses.length ? tr('з {0}', a.fromStatuses.join(', ')) : tr('з будь-якого статусу')} · ${describeAction(a) || tr('нічого не змінює')}`,
            icon: <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]', a.enabled ? 'bg-accent-bg text-accent' : 'bg-chip text-muted')}><Icon size={15} /></span>,
          };
        }}
      >
        {(a) => (
          <ActionEditor
            key={rev} action={a} statuses={statuses} fields={fields} users={users}
            onChange={(p) => setActions(actions.map((x) => (x.id === a.id ? { ...x, ...p } : x)))}
            onDelete={() => { setActions(actions.filter((x) => x.id !== a.id)); setOpen(null); }}
          />
        )}
      </SortList>
    </Group>
  );
}

function ActionEditor({ action, statuses, fields, users, onChange, onDelete }: {
  action: TaskAction; statuses: IssueStatus[]; fields: IdName[]; users: IdName[];
  onChange: (p: Partial<TaskAction>) => void; onDelete: () => void;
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
    <div className="flex flex-col gap-4 pl-7">
      <Field label={tr('Назва')}>
        <input aria-label={tr('Назва кнопки')} value={action.name} onChange={(e) => onChange({ name: e.target.value })} className={editorInput} />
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
                className={cx('press flex h-9 w-9 items-center justify-center rounded-[11px] cursor-pointer',
                  action.icon === k ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-fg')}>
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
                unknown.includes(name) ? 'bg-warn-bg text-warn' : has(name) ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-fg')}>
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
        <div className="text-[13px] text-muted">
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
                className={cx(editorInput, 'cursor-pointer')}>
                <option value="">{tr('— не переводити —')}</option>
                {statuses.map((x) => <option key={x.id} value={x.name}>{x.name}</option>)}
              </select>
            </Field>
          )}

          <div className="flex items-center gap-3">
            <div className="grow">
              <div className="font-semibold">{tr('Перед запуском показати форму')}</div>
              <div className="text-[13px] text-muted">{tr('Що зміниться + поля вводу. Якщо в значеннях є {input}, форма буде завжди')}</div>
            </div>
            <Switch label={tr('Підтвердження')} checked={action.confirm} onChange={(confirm) => onChange({ confirm })} />
          </div>
        </>
      )}

      <div className="flex justify-end">
        <IconButton label={tr('Видалити кнопку')} className="text-bad!" onClick={onDelete}><Trash size={16} /></IconButton>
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
    ? tr('Такого поля немає в проєктах твоїх тасок — кнопка його пропустить')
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
    <div className="flex flex-col gap-1.5 rounded-xl bg-card p-2">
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

function Code({ children }: { children: string }): ReactElement {
  return <code className="rounded-md bg-chip px-1.5 py-px font-mono text-[12px]">{children}</code>;
}
