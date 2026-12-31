import { useCallback, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import type { TimeEntry } from '../../types/redmine';
import { DayRing } from '../../components/DayRing';
import { useAbsences, useOkMarks, useSettings, useTheme } from '../../components/hooks';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, Download, Refresh } from '../../components/icons';
import { EmptyState, ErrorState, NotConfigured, SkeletonRows } from '../../components/States';
import { Button, IconButton, Segmented, Spinner, cx } from '../../components/ui';
import { entriesToCsv } from '../../lib/csv';
import { getEntries, getIssuesByIds, getRecentEntries, getVersions } from '../../lib/data';
import { eachDay, formatDM, formatDMY, minDate, todayISO, weekdayShort, type ISODate } from '../../lib/dates';
import { daysWord, formatHours, plural } from '../../lib/format';
import { absenceText, absencesOn, normFor, type Absence } from '../../lib/absences';
import { statsConfig } from '../../lib/notifications';
import { isConfigured } from '../../lib/settings';
import { ruleVersions, type VersionDef } from '../../lib/sprints';
import {
  byActivity, byIssue, byProject, entriesByDay, heatLevel, hoursByDay, periodKpis, sumHours, summarizeDay, NO_ISSUE_KEY,
  type DaySummary, type GroupRow, type HeatLevel, type PeriodKpis,
} from '../../lib/stats';
import { loadMeta } from '../../lib/storage';
import { periodFor, shiftAnchor, type PeriodKind } from './period';
import { tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

const BAR: Record<HeatLevel, string> = {
  none: 'var(--c-muted)', future: 'var(--c-accent)', zero: 'var(--c-accent-2)', low: 'var(--c-accent-2)', full: 'var(--c-accent)', ok: 'var(--c-accent)', off: 'var(--c-away)',
};
/** Стільки днів з нестачею називаємо поіменно, решту — числом */
const MISSING_SHOWN = 3;

export default function App(): ReactElement {
  const { settings: s } = useSettings();
  const okMarks = useOkMarks();
  const absences = useAbsences();
  useTheme(s?.view.theme);
  const today = todayISO();

  const [kind, setKind] = useState<PeriodKind>('month');
  const [anchor, setAnchor] = useState<ISODate>(today);
  const [custom, setCustom] = useState({ from: today.slice(0, 8) + '01', to: today });
  const [versions, setVersions] = useState<VersionDef[]>([]);
  const [entries, setEntries] = useState<TimeEntry[] | null>(null);
  const [recent, setRecent] = useState<TimeEntry[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [projects, setProjects] = useState<Set<string>>(new Set());
  const [titles, setTitles] = useState<Map<number, string>>(new Map());
  const [best, setBest] = useState(0);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);

  useEffect(() => {
    // getVersions не відхиляється: при помилці сам повертає ручні версії
    if (s && isConfigured(s)) void getVersions(s).then(setVersions);
  }, [s]);

  const periodOrNull = useMemo(
    () => (s ? periodFor(kind, anchor, s.sprints.schedule, versions.length ? versions : ruleVersions(s.sprints.versionRule), custom) : null),
    [kind, anchor, s, versions, custom],
  );

  const load = useCallback(async (force: boolean) => {
    const period = periodOrNull;
    if (!s || !isConfigured(s) || !period) return;
    setLoading(true);
    try {
      const to = minDate(period.to, today);
      const [list, rec, meta] = await Promise.all([
        period.from <= to ? getEntries(s, period.from, to, force) : Promise.resolve([]),
        getRecentEntries(s, force),
        loadMeta(),
      ]);
      setEntries(list);
      setRecent(rec);
      setBest(meta.bestStreak);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [s, periodOrNull, today]);

  useEffect(() => {
    setEntries(null);
    void load(false);
  }, [load]);

  useEffect(() => {
    if (!s || !entries) return;
    const ids = [...new Set(entries.flatMap((e) => (e.issue ? [e.issue.id] : [])))].slice(0, 100);
    getIssuesByIds(s, ids).then((l) => setTitles(new Map(l.map((i) => [i.id, i.subject])))).catch(() => undefined);
  }, [s, entries]);

  if (!s) return <div className="flex min-h-screen items-center justify-center"><Spinner size={24} /></div>;
  if (!isConfigured(s)) return <div className="flex min-h-screen"><NotConfigured /></div>;
  const period = periodOrNull as NonNullable<typeof periodOrNull>; // є налаштування ⇒ є період

  const cfg = statsConfig(s, absences);
  const allProjects = byProject(entries ?? []);
  const filtered = (entries ?? []).filter((e) => projects.size === 0 || projects.has(String(e.project.id)));
  // Норма й стрік — про весь час, фільтр проєктів їх не чіпає
  const list = entries ?? [];
  const kpi = periodKpis(list, period.from, period.to, today, cfg, okMarks, [...recent, ...list.filter((e) => !recent.some((r) => r.id === e.id))]);
  const byDay = entriesByDay(list);
  const missing = period.from <= today
    ? eachDay(period.from, minDate(period.to, today)).map((d) => summarizeDay(d, byDay, cfg, okMarks, new Date())).filter((d) => d.missing > 0).reverse()
    : [];

  const downloadCsv = (): void => {
    const blob = new Blob([entriesToCsv(filtered, s.url)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `redmine-time-${period.from}_${period.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="mx-auto flex max-w-[1160px] flex-col gap-4 p-7 text-[15px]">
      {/* Шапка */}
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="text-[26px] font-bold tracking-[-0.02em]">{tr('Статистика')}</h1>
        <span className="grow" />
        {(allProjects.length > 1 || projects.size > 0) && (
          <Button aria-expanded={projectsOpen} className="h-10 bg-card!" onClick={() => setProjectsOpen(!projectsOpen)}>
            {projects.size === 0 ? tr('Усі проєкти') : tr('Проєкти: {0}', projects.size)}<ChevronDown size={15} className={cx('transition-transform', projectsOpen && 'rotate-180')} />
          </Button>
        )}
        <IconButton label={tr('Оновити')} className="h-10 w-10 bg-card" onClick={() => void load(true)}>{loading ? <Spinner size={16} /> : <Refresh size={17} />}</IconButton>
        <Button className="h-10 bg-card!" disabled={!filtered.length} onClick={downloadCsv}><Download size={16} />CSV</Button>
      </div>

      {/* Період */}
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={kind} onChange={(k) => { setKind(k); setAnchor(today); }} options={[
          { value: 'week', label: tr('Тиждень') }, { value: 'sprint', label: tr('Спринт') }, { value: 'version', label: tr('Версія') },
          { value: 'month', label: tr('Місяць') }, { value: 'range', label: tr('Свій період') },
        ]} />
        {kind !== 'range' ? (
          <>
            <IconButton label={tr('Назад')} className="h-10 w-10" onClick={() => setAnchor(shiftAnchor(kind, anchor, -1, period))}><ChevronLeft /></IconButton>
            <b className="text-[16px]">{period.title}</b>
            <IconButton label={tr('Вперед')} disabled={period.to >= today} className="h-10 w-10 disabled:opacity-30" onClick={() => setAnchor(shiftAnchor(kind, anchor, 1, period))}><ChevronRight /></IconButton>
          </>
        ) : (
          <div className="flex items-center gap-2">
            <input type="date" aria-label={tr('Від')} value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })}
              className="h-10 rounded-xl border-0 bg-card px-3" />
            –
            <input type="date" aria-label={tr('До')} value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })}
              className="h-10 rounded-xl border-0 bg-card px-3" />
          </div>
        )}
      </div>

      {projectsOpen && (
        <div role="group" aria-label={tr('Проєкти')} className="anim-expand flex flex-wrap items-center gap-1.5">
          <Chip on={projects.size === 0} onClick={() => setProjects(new Set())}>{tr('Усі')}</Chip>
          {allProjects.map((p) => (
            <Chip key={p.key} on={projects.has(p.key)} onClick={() => {
              const next = new Set(projects);
              if (!next.delete(p.key)) next.add(p.key);
              setProjects(next);
            }}>{p.label}</Chip>
          ))}
        </div>
      )}

      {error && !entries ? (
        <div className="flex rounded-2xl bg-card"><ErrorState error={error} onRetry={() => void load(true)} /></div>
      ) : !entries ? (
        <DashboardSkeleton />
      ) : (
        <>
          <div className="flex flex-wrap gap-4">
            <Hero kpi={kpi} missing={missing} today={today} selected={projects.size > 0 ? sumHours(filtered) : null} />
            <div className="anim-rise flex flex-[1.3_1_420px] flex-wrap items-center gap-5 rounded-2xl bg-card px-6 py-5">
              <Kpi value={formatHours(kpi.avgPerWorkday)} label={tr('год на день')} sub={tr('у середньому')} />
              <Kpi value={String(kpi.daysWithoutLogs)} label={tr('днів без логів')} sub={tr('з {0} робочих', kpi.workdays)} bad={kpi.daysWithoutLogs > 0} />
              <Kpi value={String(kpi.streak)} label={tr('{0} поспіль', daysWord(kpi.streak))} sub={tr('рекорд {0} · у періоді {1}', Math.max(best, kpi.streak, kpi.bestStreak), kpi.bestStreak)} />
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="flex justify-center rounded-2xl bg-card py-6"><EmptyState icon={<Calendar size={20} />} title={tr('За цей період записів немає')} text={tr('Обери інший період або зніми фільтр проєктів.')} /></div>
          ) : (
            <>
              <Panel title={tr('Години по днях')}><DaysChart entries={filtered} from={period.from} to={period.to} today={today} cfg={cfg} ok={okMarks} /></Panel>
              <div className="flex flex-wrap items-start gap-4">
                <Panel title={tr('Проєкти')} className="flex-[1_1_320px]"><Bars rows={byProject(filtered)} /></Panel>
                <Panel title={tr('Що робив')} className="flex-[1_1_320px]"><Bars rows={byActivity(filtered)} /></Panel>
                <Panel title={tr('Топ задач')} className="flex-[1_1_320px]">
                  <Bars rows={byIssue(filtered).map((r) => (r.key === NO_ISSUE_KEY ? r : { ...r, label: `#${r.key} ${titles.get(Number(r.key)) ?? ''}`.trim(), href: `${s.url}/issues/${r.key}` }))} />
                </Panel>
              </div>
              <div className="overflow-hidden rounded-2xl bg-card">
                <button type="button" aria-expanded={tableOpen} onClick={() => setTableOpen(!tableOpen)} className="flex h-14 w-full items-center gap-2.5 px-5.5 hover:bg-hover cursor-pointer">
                  <b>{tr('Усі записи')}</b><span className="grow" />
                  <span className="text-muted">{filtered.length} {plural(filtered.length, 'запис', 'записи', 'записів')}</span>
                  <ChevronDown size={17} className={cx('text-muted transition-transform', tableOpen && 'rotate-180')} />
                </button>
                {tableOpen && <div className="anim-expand border-t border-line px-5.5 pb-4"><EntriesTable entries={filtered} titles={titles} baseUrl={s.url} /></div>}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }): ReactElement {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cx('h-7 rounded-full px-3 text-[12px] font-semibold cursor-pointer', on ? 'bg-accent-bg text-accent' : 'bg-chip text-muted hover:text-fg')}>
      {children}
    </button>
  );
}

/** Кільце періоду: скільки залоговано з максимуму й за які дні бракує; з фільтром — частка вибраних проєктів. */
function Hero({ kpi, missing, today, selected }: { kpi: PeriodKpis; missing: DaySummary[]; today: ISODate; selected: number | null }): ReactElement {
  const hours = selected ?? kpi.total;
  const full = selected === null ? kpi.periodNorm : kpi.total;
  const diff = kpi.diff;
  return (
    <div className="anim-rise flex flex-[1_1_400px] flex-wrap items-center gap-6 rounded-2xl bg-card px-6 py-5.5">
      <DayRing full={full} parts={[hours]} done={selected === null && hours >= full} size={176} width={17} label={tr('Залоговано {0} з {1} год', formatHours(hours), formatHours(full))}>
        <b className="text-[42px] leading-none tracking-[-0.03em]">{formatHours(hours)}</b>
        <span className="text-[14px] text-muted">{tr('з {0} год', formatHours(full))}</span>
      </DayRing>
      <div className="min-w-0">
        <div className="text-[22px] font-bold tracking-[-0.015em]">
          {selected !== null ? tr('{0}% усього часу', kpi.total ? Math.round((selected / kpi.total) * 100) : 0) : diff < 0 ? tr('Бракує {0} год', formatHours(-diff)) : tr('Норму виконано')}
        </div>
        <div className="mt-1.5 text-muted">
          {selected !== null ? tr('за вибраними проєктами') : (
            <>
              {diff > 0 && <div>{tr('+{0} год понад норму', formatHours(diff))}</div>}
              {missing.slice(0, MISSING_SHOWN).map((d) => (
                <div key={d.date}>
                  {d.date === today ? tr('{0} год за сьогодні', formatHours(d.missing)) : tr('{0} год за {1}', formatHours(d.missing), formatDM(d.date))}{d.closed && tr(', день закрито')}
                </div>
              ))}
              {missing.length > MISSING_SHOWN && <div>{tr('і ще {0} {1}', missing.length - MISSING_SHOWN, daysWord(missing.length - MISSING_SHOWN))}</div>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value, sub, bad = false }: { label: string; value: string; sub: string; bad?: boolean }): ReactElement {
  return (
    <div className="flex-[1_1_120px]">
      <div className={cx('text-[30px] leading-tight font-bold tracking-[-0.02em] tabular-nums', bad && 'text-bad')}>{value}</div>
      <div className="font-semibold">{label}</div>
      <div className="text-[13px] text-muted">{sub}</div>
    </div>
  );
}

function Panel({ title, className, children }: { title: string; className?: string; children: ReactNode }): ReactElement {
  return (
    <section aria-label={title} className={cx('anim-rise min-w-0 rounded-2xl bg-card px-5.5 py-5', className)}>
      <h2 className="mb-3.5 text-[16px] font-bold">{title}</h2>
      {children}
    </section>
  );
}

function DashboardSkeleton(): ReactElement {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="flex flex-wrap gap-4">
        <div className="skeleton h-[220px] flex-[1_1_400px] rounded-2xl" />
        <div className="skeleton h-[220px] flex-[1.3_1_420px] rounded-2xl" />
      </div>
      <div className="skeleton h-[240px] rounded-2xl" />
      <div className="rounded-2xl bg-card p-5"><SkeletonRows rows={6} /></div>
    </div>
  );
}

const CHART_H = 150;

/** Стовпчики по днях і пунктир норми; неповний день блідіший, відсутність — своїм кольором. */
function DaysChart({ entries, from, to, today, cfg, ok }: {
  entries: TimeEntry[]; from: ISODate; to: ISODate; today: ISODate; cfg: ReturnType<typeof statsConfig>; ok: ReturnType<typeof useOkMarks>;
}): ReactElement {
  const days = eachDay(from, to);
  const by = hoursByDay(entries);
  const scale = Math.max(cfg.normHours, ...by.values(), 0.01);
  const short = days.length <= 14;
  const dense = days.length > 45;
  return (
    <div className="scroll-thin overflow-x-auto">
      <ul className={cx('relative flex', dense ? 'gap-0.5' : 'gap-[5px]')}>
        {days.map((d) => {
          const h = by.get(d) ?? 0;
          const notes = [ok[d]?.reason, ...absencesOn(d, cfg.absences as Absence[] /* statsConfig завжди їх передає */).map(absenceText)].filter(Boolean);
          const level = heatLevel(d, h, today, cfg, ok);
          const day = Number(d.slice(8, 10));
          return (
            <li key={d} title={tr('{0}: {1} год{2}', formatDMY(d), formatHours(h), notes.map((n) => ` · ${n}`).join(''))} data-level={level} className="flex min-w-[7px] flex-1 flex-col items-center gap-1.5">
              <span className="flex w-full items-end" style={{ height: CHART_H }}>
                {h > 0
                  ? <span className="w-full rounded-md" style={{ height: `${(h / scale) * 100}%`, background: BAR[level] }} />
                  : <span className="h-[3px] w-full rounded-full" style={{ background: level === 'zero' ? 'var(--c-red)' : level === 'off' ? 'var(--c-away)' : 'var(--c-track)' }} />}
              </span>
              <span className="h-4 text-[12px] whitespace-nowrap text-muted">{short ? `${weekdayShort(d)} ${day}` : day === 1 ? formatDM(d) : day % 5 === 0 && day < 30 ? day : ''}</span>
            </li>
          );
        })}
        {normFor(days.find((d) => normFor(d, cfg) > 0) ?? from, cfg) > 0 && (
          <li aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-muted/50" style={{ top: CHART_H * (1 - cfg.normHours / scale) }} />
        )}
      </ul>
    </div>
  );
}

/** Рядки «назва — години — частка» зі смужкою. */
function Bars({ rows }: { rows: (GroupRow & { href?: string })[] }): ReactElement {
  const total = rows.reduce((a, r) => a + r.hours, 0) || 1; // записи на 0 год — без ділення на нуль
  const max = Math.max(...rows.map((r) => r.hours)) || 1;
  const [all, setAll] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      {(all ? rows : rows.slice(0, 5)).map((r) => (
        <div key={r.key} className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            {r.href
              ? <a href={r.href} target="_blank" rel="noreferrer" title={r.label} className="min-w-0 grow truncate hover:text-accent">{r.label}</a>
              : <span title={r.label} className="min-w-0 grow truncate">{r.label}</span>}
            <b className="tabular-nums">{formatHours(r.hours)}</b>
            <span className="w-[38px] text-right text-[13px] text-muted">{Math.round((r.hours / total) * 100)}%</span>
          </div>
          <div className="h-[7px] rounded-full bg-track"><div className="h-full rounded-full bg-accent" style={{ width: `${(r.hours / max) * 100}%` }} /></div>
        </div>
      ))}
      {rows.length > 5 && !all && <Button size="sm" variant="ghost" className="self-start text-accent!" onClick={() => setAll(true)}>{tr('Показати всі ({0})', rows.length)}</Button>}
    </div>
  );
}

function EntriesTable({ entries, titles, baseUrl }: { entries: TimeEntry[]; titles: Map<number, string>; baseUrl: string }): ReactElement {
  const [sort, setSort] = useState<{ by: 'date' | 'hours'; dir: 1 | -1 }>({ by: 'date', dir: -1 });
  const [limit, setLimit] = useState(50);
  const sorted = [...entries].sort((a, b) =>
    sort.dir * (sort.by === 'date' ? a.spent_on.localeCompare(b.spent_on) || a.id - b.id : a.hours - b.hours));
  const head = (by: 'date' | 'hours', label: string): ReactElement => (
    <button type="button" className="font-semibold cursor-pointer hover:text-fg" onClick={() => setSort({ by, dir: sort.by === by ? (sort.dir === 1 ? -1 : 1) : -1 })}>
      {label}{sort.by === by ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
    </button>
  );
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[13px]">
        <thead className="text-[12px] text-muted">
          <tr className="border-b border-line">
            <th className="py-2 pr-3 font-normal">{head('date', tr('Дата'))}</th>
            <th className="py-2 pr-3 text-right font-normal">{head('hours', tr('Год'))}</th>
            <th className="py-2 pr-3 font-semibold">{tr('Задача')}</th>
            <th className="py-2 pr-3 font-semibold">{tr('Активність')}</th>
            <th className="py-2 font-semibold">{tr('Коментар')}</th>
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, limit).map((e) => (
            <tr key={e.id} className="border-b border-line last:border-0">
              <td className="whitespace-nowrap py-2 pr-3 text-muted">{weekdayShort(e.spent_on)} {formatDM(e.spent_on)}</td>
              <td className="py-2 pr-3 text-right font-semibold tabular-nums">{formatHours(e.hours)}</td>
              <td className="max-w-[260px] py-2 pr-3">
                {e.issue ? (
                  <a href={`${baseUrl}/issues/${e.issue.id}`} target="_blank" rel="noreferrer" className="block truncate hover:text-accent">
                    #{e.issue.id} {titles.get(e.issue.id) ?? ''}
                  </a>
                ) : <span className="text-muted">{trx('Без задачі · {0}', e.project.name)}</span>}
              </td>
              <td className="whitespace-nowrap py-2 pr-3 text-muted">{e.activity.name}</td>
              <td className="max-w-[280px] truncate py-2 text-muted" title={e.comments}>{e.comments}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {sorted.length > limit && (
        <Button size="sm" variant="ghost" className="mt-2" onClick={() => setLimit(limit + 100)}>{trx('Показати ще ({0})', sorted.length - limit)}</Button>
      )}
    </div>
  );
}
