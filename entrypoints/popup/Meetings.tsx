import { useState, type ReactElement, type ReactNode } from 'react';
import type { Issue } from '../../types/redmine';
import { EmptyState, openOptions } from '../../components/States';
import { Button, IconButton, Spinner, TextInput, cx } from '../../components/ui';
import { Check, ChevronDown, Plus, Users } from '../../components/icons';
import { trx } from '../../components/trx';
import { todayISO, type ISODate } from '../../lib/dates';
import { formatHours, parseHours } from '../../lib/format';
import { tr } from '../../lib/i18n';
import { describeTask, missingFields, rangeHours, type MissingField } from '../../lib/quickTasks';
import { openDates } from '../../lib/rules';
import { DaySwitch, ScreenHeader } from './parts';
import type { PopupCtx } from './types';
import { useMeetings, type MeetingRow, type MeetingsState } from './useMeetings';

/** Мітинги спринту: логування в один клік або з одним уточненням, на сьогодні чи на інший відкритий день. */
export default function Meetings({ ctx, date }: { ctx: PopupCtx; date?: ISODate }): ReactElement {
  const s = ctx.settings;
  const now = new Date();
  const today = todayISO(now);
  const [day, setDay] = useState<ISODate>(date ?? today);
  const [expanded, setExpanded] = useState<string | null>(null);
  const { rows, sprint, busy, log } = useMeetings(ctx, day);

  const available = rows.filter((r) => r.state === 'ready' || r.state === 'loading');
  const missing = rows.filter((r) => r.state === 'missing');
  const groups: { title: string; list: MeetingRow[] }[] = [
    { title: tr('Одним кліком'), list: available.filter((r) => r.logged === undefined && missingFields(r.task).length === 0) },
    { title: tr('Треба уточнити'), list: available.filter((r) => r.logged === undefined && missingFields(r.task).length > 0) },
    { title: tr('Уже залоговано'), list: available.filter((r) => r.logged !== undefined) },
  ];

  return (
    <>
      <ScreenHeader
        title={tr('Мітинги')}
        sub={tr('Спринт {0} · день {1} з {2}', sprint.sprint.number, sprint.workdayIndex, sprint.workdayTotal)}
        onBack={ctx.go.overview}
        right={<DaySwitch days={openDates(now, s.rules, s.workdays, day)} day={day} today={today} onPick={(d) => { setDay(d); setExpanded(null); }} />}
      />
      <div className="scroll-thin flex grow flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-4">
        {rows.length === 0 && (
          <EmptyState
            icon={<Users size={20} />} title={tr('Немає шаблонів для цього дня')} text={tr('Додай шаблони мітингів або зміни, у які дні вони показуються.')}
            action={<Button size="sm" onClick={() => openOptions('meetings')}>{tr('Налаштувати')}</Button>}
          />
        )}
        {groups.map(({ title, list }) => list.length > 0 && (
          <section key={title} aria-label={title} className="flex flex-col gap-1.5">
            <h2 className="px-1 text-[12px] font-semibold text-muted">{title}</h2>
            <div className="overflow-hidden rounded-2xl bg-card">
              {list.map((r) => (
                <Row
                  key={`${r.task.id}:${day}`} row={r} busy={busy} expanded={expanded === r.task.id}
                  onExpand={() => setExpanded(expanded === r.task.id ? null : r.task.id)}
                  onLog={async (h, c) => {
                    // Кнопка логування вимкнена, поки задачу не знайдено
                    if (await log(r.task, r.issue as Issue, h, c)) setExpanded(null);
                  }}
                />
              ))}
            </div>
          </section>
        ))}
        {rows.filter((r) => r.state === 'error').map((r) => (
          <div key={r.task.id} className="text-[12px] text-bad">
            {r.task.name}: {r.error}
          </div>
        ))}
        {missing.length > 0 && (
          <div className="text-[12px] leading-relaxed text-muted">{trx('Ще немає задач: {0}.', missing.map((r) => `${r.task.name} (${r.subject})`).join(', '))}{' '}<button type="button" className="font-semibold text-accent cursor-pointer" onClick={() => openOptions('meetings')}>{tr('Шаблони')}</button>
          </div>
        )}
      </div>
    </>
  );
}

/** Напис на кнопці: чого бракує, щоб залогувати */
const ASK: Record<MissingField, string> = { range: 'З якої до якої?', hours: 'Скільки годин?', comment: 'Коментар?' };

function Row({ row, busy, expanded, onExpand, onLog }: {
  row: MeetingRow; busy: MeetingsState['busy']; expanded: boolean; onExpand: () => void; onLog: (hours: number, comment: string) => Promise<void>;
}): ReactElement {
  const { task, issue, logged } = row;
  const missing = missingFields(task);
  const working = busy === task.id;
  const locked = busy !== null || !issue;
  let action: ReactNode;
  if (missing.length === 0) {
    const hours = task.hours as number; // годин не бракує ⇒ вони є в шаблоні
    const label = tr('{0}: залогувати {1} год', task.name, formatHours(hours));
    const icon = working || row.state === 'loading' ? <Spinner size={13} /> : <Plus size={15} />;
    action = logged === undefined
      ? <Button size="sm" variant="primary" aria-label={label} disabled={locked} onClick={() => void onLog(hours, task.comment)}>{icon}{tr('{0} год', formatHours(hours))}</Button>
      : <IconButton label={label} disabled={locked} onClick={() => void onLog(hours, task.comment)}>{icon}</IconButton>;
  } else if (expanded) {
    action = <IconButton label={tr('Згорнути')} onClick={onExpand}><ChevronDown className="rotate-180" /></IconButton>;
  } else if (logged === undefined) {
    action = (
      <Button size="sm" disabled={locked} onClick={onExpand}>
        {row.state === 'loading' && <Spinner size={13} />}{tr(ASK[missing[0] as MissingField])}
      </Button>
    );
  } else {
    action = <IconButton label={tr('{0}: залогувати ще', task.name)} disabled={locked} onClick={onExpand}><Plus size={15} /></IconButton>;
  }
  return (
    <div className={cx('border-t border-line first:border-t-0', expanded && 'bg-accent-bg')} data-testid={`meeting-${task.id}`}>
      <div className="flex items-center gap-2 py-2 pr-2.5 pl-3.5">
        <div className="min-w-0 grow">
          <div className="truncate text-[14px] font-semibold">{task.name}</div>
          <div className="truncate text-[12px] text-muted" title={issue ? `#${issue.id} ${issue.subject}` : row.subject}>{describeTask(task)}</div>
        </div>
        {logged !== undefined && (
          <span title={tr('Уже залоговано')} className="flex shrink-0 items-center gap-1 font-bold text-good"><Check size={15} />{formatHours(logged)}</span>
        )}
        {action}
      </div>
      {expanded && <AskForm row={row} missing={missing} busy={busy !== null} onLog={onLog} />}
    </div>
  );
}

/** Лише те, чого бракує в шаблоні: години, інтервал «з–до» або коментар. */
function AskForm({ row, missing, busy, onLog }: {
  row: MeetingRow; missing: MissingField[]; busy: boolean; onLog: (hours: number, comment: string) => Promise<void>;
}): ReactElement {
  const { task } = row;
  const [hoursText, setHoursText] = useState('');
  const [comment, setComment] = useState(task.comment);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const hours = missing.includes('range') ? rangeHours(from, to) : missing.includes('hours') ? parseHours(hoursText) : task.hours;
  const ready = hours !== null && hours > 0 && comment.trim() !== '';
  const field = 'h-9 bg-card text-[14px]';
  return (
    <form
      className="anim-expand flex flex-col gap-2 pr-2.5 pb-3 pl-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        void onLog(hours as number, comment.trim()); // без годин або під час запису кнопка вимкнена — форма не відправляється
      }}
    >
      {missing.includes('hours') && (
        <div className="flex items-center gap-1.5">
          {[0.5, 1, 1.5, 2].map((h) => (
            <button
              key={h} type="button" aria-pressed={parseHours(hoursText) === h} onClick={() => setHoursText(formatHours(h))}
              className={cx('press h-9 flex-1 rounded-[11px] text-[13px] font-semibold cursor-pointer', parseHours(hoursText) === h ? 'bg-accent text-on-accent' : 'bg-card hover:bg-hover')}
            >
              {formatHours(h)}
            </button>
          ))}
          <TextInput className={cx(field, 'w-20 px-2 text-center')} inputMode="decimal" value={hoursText} onChange={(e) => setHoursText(e.target.value)} placeholder={tr('год')} aria-label={tr('Години')} />
        </div>
      )}
      {missing.includes('range') && (
        <div className="flex items-center gap-2 text-[12px] text-muted">
          {tr('з')} <TextInput type="time" className={field} value={from} onChange={(e) => setFrom(e.target.value)} aria-label={tr('З')} />
          {tr('до')} <TextInput type="time" className={field} value={to} onChange={(e) => setTo(e.target.value)} aria-label={tr('До')} />
        </div>
      )}
      {missing.includes('comment') && (
        <TextInput className={field} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={tr('Коментар')} aria-label={tr('Коментар')} autoFocus />
      )}
      <Button type="submit" variant="primary" className="self-end" disabled={!ready || busy}>
        {hours !== null && hours > 0 ? tr('Залогувати {0} год', formatHours(hours)) : tr('Залогувати')}
      </Button>
    </form>
  );
}
