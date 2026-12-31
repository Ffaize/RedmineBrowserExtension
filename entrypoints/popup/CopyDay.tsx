import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { useToast } from '../../components/Toast';
import { Button, Spinner, cx } from '../../components/ui';
import { Check, Copy } from '../../components/icons';
import { EmptyState } from '../../components/States';
import { createEntries, deleteEntries, getIssuesByIds } from '../../lib/data';
import { normAfterAbsences } from '../../lib/absences';
import { formatDayShort, todayISO, type ISODate } from '../../lib/dates';
import { formatHours, parseHours, round2 } from '../../lib/format';
import { sendMessage } from '../../lib/messages';
import { statsConfig } from '../../lib/notifications';
import { errorMessage } from '../../lib/redmine';
import { openDates } from '../../lib/rules';
import { lastDayWithEntries, sumHours } from '../../lib/stats';
import type { TimeEntry } from '../../types/redmine';
import { Footer, ScreenHeader, entriesOn } from './parts';
import type { PopupCtx } from './types';
import { tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

interface Row {
  entry: TimeEntry;
  on: boolean;
  hours: string;
}

/** `from` — день, з якого копіюємо; без нього — останній день із записами до сьогодні. */
export default function CopyDay({ ctx, from }: { ctx: PopupCtx; from?: ISODate }): ReactElement {
  const s = ctx.settings;
  const toast = useToast();
  const now = new Date();
  const today = todayISO(now);
  const recent = useMemo(() => ctx.recent ?? [], [ctx.recent]);
  const source = useMemo(() => from ?? lastDayWithEntries(recent, today), [from, recent, today]);
  const open = openDates(now, s.rules, s.workdays).filter((d) => d !== source);
  // Сьогодні завжди відкрите; якщо копіюємо саме з нього — перший інший відкритий день
  const [target, setTarget] = useState(open[0] ?? today);
  const norm = normAfterAbsences(target, statsConfig(s, ctx.absences));
  const [rows, setRows] = useState<Row[]>([]);
  const [titles, setTitles] = useState<Map<number, string>>(new Map());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!source) return;
    const list = entriesOn(ctx, source);
    setRows(list.map((e) => ({ entry: e, on: true, hours: formatHours(e.hours) })));
    const ids = list.flatMap((e) => (e.issue ? [e.issue.id] : []));
    getIssuesByIds(s, ids).then((l) => setTitles(new Map(l.map((i) => [i.id, i.subject])))).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, recent, s]);

  const selected = rows.filter((r) => r.on && (parseHours(r.hours) ?? 0) > 0);
  const addHours = round2(selected.reduce((acc, r) => acc + (parseHours(r.hours) as number), 0)); // у selected години > 0
  const result = round2(sumHours(entriesOn(ctx, target)) + addHours);

  const copy = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    const created: number[] = [];
    try {
      for (const r of selected) {
        const e = r.entry;
        const list = await createEntries(s, {
          issue_id: e.issue?.id,
          project_id: e.issue ? undefined : e.project.id,
          spent_on: target,
          activity_id: e.activity.id,
          comments: e.comments,
        }, parseHours(r.hours) as number); // у selected лише рядки з годинами > 0
        created.push(...list.map((x) => x.id));
      }
      await sendMessage({ type: 'entriesChanged' });
      await ctx.reload(false);
      if (from) ctx.go.day(target);
      else ctx.go.overview();
      toast({
        text: tr('Скопійовано {0} зап. · {1} год', selected.length, formatHours(addHours)),
        duration: s.form.undoSeconds * 1000,
        undo: async () => {
          await deleteEntries(s, created);
          await sendMessage({ type: 'entriesChanged' });
          await ctx.reload(false);
        },
      });
    } catch (e) {
      setError(`${errorMessage(e)}${created.length ? tr(' (створено {0})', created.length) : ''}`);
      setSaving(false);
      if (created.length) void ctx.reload(false);
    }
  };

  return (
    <>
      <ScreenHeader title={tr('Копіювати день')} sub={source ? tr('з {0}', formatDayShort(source)) : undefined} onBack={from ? () => ctx.go.day(from) : ctx.go.overview} />
      <div className="scroll-thin flex grow flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-4">
        {!source ? (
          <EmptyState icon={<Copy size={20} />} title={tr('Немає записів за останні дні')} text={tr('Копіювати поки нічого — спершу залогуй хоча б один день.')} />
        ) : (
          <>
            <div className="overflow-hidden rounded-2xl bg-card">
              {rows.map((r, i) => (
                <div key={r.entry.id} className={cx('flex items-center gap-3 border-t border-line px-3 py-2.5 first:border-t-0', !r.on && 'opacity-50')}>
                  <button
                    type="button" role="checkbox" aria-checked={r.on} aria-label={tr('Копіювати запис')}
                    onClick={() => setRows(rows.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))}
                    className={cx('flex h-5 w-5 shrink-0 items-center justify-center rounded-md cursor-pointer', r.on ? 'bg-accent text-on-accent' : 'bg-chip')}
                  >
                    {r.on && <Check size={13} />}
                  </button>
                  <div className="min-w-0 grow">
                    <div className="truncate text-[13px] font-medium">
                      {r.entry.issue ? titles.get(r.entry.issue.id) ?? `#${r.entry.issue.id}` : r.entry.project.name}
                    </div>
                    <div className="truncate text-[12px] text-muted">
                      {r.entry.issue ? `#${r.entry.issue.id} · ` : ''}{r.entry.activity.name}{r.entry.comments ? ` · ${r.entry.comments}` : ''}
                    </div>
                  </div>
                  <input
                    value={r.hours} inputMode="decimal" aria-label={tr('Години')}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, hours: e.target.value } : x)))}
                    className="h-8 w-14 shrink-0 rounded-lg border-0 bg-input text-center text-[13px] font-semibold outline-none"
                  />
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted">{tr('Куди:')}{open.map((d) => (
                <button
                  key={d} type="button" onClick={() => setTarget(d)}
                  className={cx('h-7 rounded-lg px-2.5 font-semibold cursor-pointer', target === d ? 'bg-accent-bg text-accent' : 'hover:bg-hover')}
                >
                  {d === today ? tr('Сьогодні') : formatDayShort(d)}
                </button>
              ))}
            </div>
            {result > norm && (
              <div className="rounded-lg bg-warn-bg px-3 py-2 text-[12px] text-warn">{trx('Буде {0} год — більше норми {1}', formatHours(result), formatHours(norm))}</div>
            )}
            {error && <div role="alert" className="anim-expand rounded-xl bg-bad-bg px-3.5 py-2.5 text-[13px] text-bad">{error}</div>}
          </>
        )}
      </div>
      {source && (
        <Footer>
          <span className="grow text-[13px] text-muted">{trx('{0} стане', target === today ? tr('Сьогодні') : formatDayShort(target))}{' '}<b className="text-fg">{formatHours(result)}</b> / {formatHours(norm)}
          </span>
          <Button variant="primary" disabled={saving || selected.length === 0 || open.length === 0} onClick={() => void copy()}>
            {saving && <Spinner size={14} />}{trx('Скопіювати {0}', selected.length)}</Button>
        </Footer>
      )}
    </>
  );
}
