import { useCallback, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import {
  ArcElement, BarController, BarElement, CategoryScale, Chart as ChartJS, DoughnutController, Legend, LinearScale,
  LineController, LineElement, PointElement, Tooltip, type ChartData, type ChartOptions,
} from 'chart.js';
import { Chart, Doughnut } from 'react-chartjs-2';
import type { TimeEntry } from '../../types/redmine';
import { useAbsences, useOkMarks, useSettings, useTheme } from '../../components/hooks';
import { Calendar, ChevronLeft, ChevronRight, Download, External, Refresh } from '../../components/icons';
import { EmptyState, ErrorState, NotConfigured, SkeletonRows } from '../../components/States';
import { WeekCard } from '../../components/WeekCard';
import { Button, IconButton, Segmented, Spinner, cx } from '../../components/ui';
import { entriesToCsv } from '../../lib/csv';
import { getEntries, getIssuesByIds, getRecentEntries, getVersions } from '../../lib/data';
import { eachDay, formatDM, formatDMY, minDate, todayISO, weekdayIndex, weekdayLabels, weekdayShort, type ISODate } from '../../lib/dates';
import { formatHours, formatSigned } from '../../lib/format';
import { absenceText, absencesOn, isActiveDay, normFor, type Absence } from '../../lib/absences';
import { statsConfig } from '../../lib/notifications';
import { isConfigured } from '../../lib/settings';
import { ruleVersions, sprintContext, type VersionDef } from '../../lib/sprints';
import {
  byActivity, byIssue, byProject, heatLevel, hoursByDay, periodKpis, rangeWeeks, NO_ISSUE_KEY, type GroupRow, type HeatLevel,
} from '../../lib/stats';
import { loadMeta } from '../../lib/storage';
import { periodFor, shiftAnchor, type PeriodKind } from './period';
import { tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

ChartJS.register(
  BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale,
  DoughnutController, ArcElement, Tooltip, Legend,
);

// М'які підказки та плавна поява графіків
ChartJS.defaults.font.family = 'Inter, "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
ChartJS.defaults.animation = { duration: 700, easing: 'easeOutQuart' };
Object.assign(ChartJS.defaults.plugins.tooltip, {
  backgroundColor: 'rgba(37, 40, 51, 0.92)', padding: 10, cornerRadius: 10, boxPadding: 4, caretSize: 5, displayColors: false,
});

// Пастельна палітра: кольори розрізняються, але не «кричать»
const PALETTE = ['#7d93f2', '#f0b66e', '#5fc4b4', '#a3a8b6', '#e889a8', '#b195f0', '#72bde8', '#cfd06e', '#ec9a7f', '#8acb7c'];
const HEAT: Record<HeatLevel, string> = {
  none: 'var(--c-track)', future: 'transparent', zero: '#e08a83', low: '#ebc277', full: '#6cc79a', ok: '#7fcfc3', off: '#b195f0',
};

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
  const all = [...recent, ...filtered.filter((e) => !recent.some((r) => r.id === e.id))];
  const kpi = periodKpis(filtered, period.from, period.to, today, cfg, okMarks, all);
  const ctx = sprintContext(today, s.sprints.schedule, versions.length ? versions : ruleVersions(s.sprints.versionRule), s.workdays);

  const downloadCsv = (): void => {
    const blob = new Blob([entriesToCsv(filtered, s.url)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `redmine-time-${period.from}_${period.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="mx-auto flex max-w-[1280px] flex-col gap-5 px-8 py-7">
      {/* Шапка */}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[22px] font-semibold tracking-[-0.01em]">{tr('Дашборд')}</h1>
        <span className="rounded-full bg-chip px-2.5 py-1 text-[12px] font-semibold text-muted">
          {ctx.version ? `${ctx.version.name} · ` : ''}S{ctx.sprint.number} · {ctx.workdayIndex}/{ctx.workdayTotal}
        </span>
        <span className="grow" />
        {loading && <Spinner size={14} />}
        <Button size="sm" onClick={() => void load(true)}><Refresh size={14} />{tr('Оновити')}</Button>
        <Button size="sm" disabled={!filtered.length} onClick={downloadCsv}><Download size={14} />CSV</Button>
      </div>

      {/* Період */}
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={kind} onChange={(k) => { setKind(k); setAnchor(today); }} options={[
          { value: 'week', label: tr('Тиждень') }, { value: 'sprint', label: tr('Спринт') }, { value: 'version', label: tr('Версія') },
          { value: 'month', label: tr('Місяць') }, { value: 'range', label: tr('Діапазон') },
        ]} />
        {kind !== 'range' ? (
          <div className="flex items-center gap-1">
            <IconButton label={tr('Назад')} onClick={() => setAnchor(shiftAnchor(kind, anchor, -1, period))}><ChevronLeft /></IconButton>
            <span className="min-w-[220px] text-center font-semibold">{period.title}</span>
            <IconButton label={tr('Вперед')} disabled={period.to >= today} className="disabled:opacity-30" onClick={() => setAnchor(shiftAnchor(kind, anchor, 1, period))}><ChevronRight /></IconButton>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[13px]">
            <input type="date" aria-label={tr('Від')} value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })}
              className="h-8 rounded-lg border-0 bg-input px-2" />
            –
            <input type="date" aria-label={tr('До')} value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })}
              className="h-8 rounded-lg border-0 bg-input px-2" />
          </div>
        )}
      </div>

      {/* Фільтр проєктів */}
      {allProjects.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
          <span className="mr-1 text-muted">{tr('Проєкти:')}</span>
          <Chip on={projects.size === 0} onClick={() => setProjects(new Set())}>{tr('Усі')}</Chip>
          {allProjects.map((p) => (
            <Chip key={p.key} on={projects.has(p.key)} onClick={() => {
              const next = new Set(projects);
              if (next.has(p.key)) next.delete(p.key);
              else next.add(p.key);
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
          {/* KPI */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Kpi label={tr('Всього')} value={tr('{0} год', formatHours(kpi.total))} />
            <Kpi label={tr('Норма до сьогодні')} value={tr('{0} год', formatHours(kpi.norm))} />
            <Kpi label={tr('Різниця')} value={tr('{0} год', formatSigned(kpi.diff))} tone={kpi.diff < 0 ? 'bad' : 'good'} />
            <Kpi label={tr('Середнє за роб. день')} value={tr('{0} год', formatHours(kpi.avgPerWorkday))} />
            <Kpi label={tr('Днів без логів')} value={String(kpi.daysWithoutLogs)} tone={kpi.daysWithoutLogs > 0 ? 'bad' : undefined} />
            <Kpi label={tr('Стрік')} value={`🔥 ${kpi.streak}`} sub={tr('рекорд {0} · у періоді {1}', Math.max(best, kpi.streak), kpi.bestStreak)} />
          </div>

          {filtered.length === 0 ? (
            <div className="flex justify-center rounded-2xl bg-card py-6"><EmptyState icon={<Calendar size={20} />} title={tr('За цей період записів немає')} text={tr('Обери інший період або зніми фільтр проєктів.')} /></div>
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
                <Panel title={tr('Години по днях')}>
                  <DaysChart entries={filtered} from={period.from} to={minDate(period.to, today)} cfg={cfg} />
                </Panel>
                <Panel title={tr('Календар')}>
                  <Heatmap entries={filtered} from={period.from} to={period.to} today={today} cfg={cfg} ok={okMarks} />
                </Panel>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <Panel title={tr('Проєкти')}><Donut rows={byProject(filtered)} /></Panel>
                <Panel title={tr('Активності')}><Donut rows={byActivity(filtered)} /></Panel>
              </div>

              <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
                <div className="flex flex-col gap-3">
                  <div className="text-[13px] font-semibold text-muted">{tr('Тижні')}</div>
                  {rangeWeeks(filtered, period.from, period.to, today, cfg, okMarks, new Date()).map((w) => (
                    <WeekCard key={w.from} week={w} today={today} issueTitles={titles} />
                  ))}
                </div>
                <div className="flex flex-col gap-4">
                  <Panel title={tr('Топ задач')}><TopIssues rows={byIssue(filtered)} titles={titles} baseUrl={s.url} /></Panel>
                  <Panel title={tr('Записи ({0})', filtered.length)}><EntriesTable entries={filtered} titles={titles} baseUrl={s.url} /></Panel>
                </div>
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

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'bad' }): ReactElement {
  return (
    <div className="anim-rise rounded-2xl bg-card px-4 py-3.5">
      <div className="text-[12px] text-muted">{label}</div>
      <div className={cx('mt-1 text-[22px] font-semibold tracking-[-0.01em] tabular-nums', tone === 'bad' && 'text-bad', tone === 'good' && 'text-good')}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-muted">{sub}</div>}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <div className="anim-rise rounded-2xl bg-card p-4">
      <div className="mb-3 text-[13px] font-semibold text-muted">{title}</div>
      {children}
    </div>
  );
}

function DashboardSkeleton(): ReactElement {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-[78px] rounded-xl" />)}
      </div>
      <div className="skeleton h-[260px] rounded-xl" />
      <div className="rounded-2xl bg-card p-4"><SkeletonRows rows={6} /></div>
    </div>
  );
}

const MUTED = '#9a9eab';
const GRID = 'rgba(138,143,156,0.12)';

function DaysChart({ entries, from, to, cfg }: {
  entries: TimeEntry[]; from: ISODate; to: ISODate; cfg: ReturnType<typeof statsConfig>;
}): ReactElement {
  // графік рендериться лише з записами, а записи є лише коли from <= to (див. load)
  const days = eachDay(from, to);
  const by = hoursByDay(entries);
  const data: ChartData<'bar' | 'line', number[], string> = {
    labels: days.map((d) => `${weekdayShort(d)} ${formatDM(d)}`),
    datasets: [
      {
        type: 'line', label: tr('Норма'), data: days.map((d) => normFor(d, cfg)),
        borderColor: '#f0b66e', borderDash: [5, 5], borderWidth: 1.5, pointRadius: 0, stepped: 'middle',
      },
      {
        type: 'bar', label: tr('Години'), data: days.map((d) => by.get(d) ?? 0), borderRadius: 8, borderSkipped: false, maxBarThickness: 28,
        backgroundColor: days.map((d) => (isActiveDay(d, cfg) ? '#7d93f2' : 'rgba(138,143,156,0.35)')),
      },
    ],
  };
  const options: ChartOptions<'bar' | 'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: { callbacks: { label: (c) => tr('{0}: {1} год', c.dataset.label ?? '', formatHours(Number(c.raw))) } },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: MUTED, maxRotation: 0, autoSkip: true } },
      y: { beginAtZero: true, grid: { color: GRID }, ticks: { color: MUTED } },
    },
  };
  return <div className="h-[260px]"><Chart type="bar" data={data} options={options} /></div>;
}

function Heatmap({ entries, from, to, today, cfg, ok }: {
  entries: TimeEntry[]; from: ISODate; to: ISODate; today: ISODate; cfg: ReturnType<typeof statsConfig>; ok: ReturnType<typeof useOkMarks>;
}): ReactElement {
  const by = hoursByDay(entries);
  const days = eachDay(from, to);
  const lead = weekdayIndex(days[0] as ISODate); // календар показується лише для непорожнього періоду з записами
  const cells: (ISODate | null)[] = [...Array.from({ length: lead }, () => null), ...days];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] text-muted">
        {weekdayLabels().map((l) => <span key={l}>{l}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />;
          const h = by.get(d) ?? 0;
          const notes = [ok[d]?.reason, ...absencesOn(d, cfg.absences as Absence[] /* statsConfig завжди їх передає */).map(absenceText)].filter(Boolean);
          const lvl = heatLevel(d, h, today, cfg, ok);
          return (
            <span key={d} title={tr('{0}: {1} год{2}', formatDMY(d), formatHours(h), notes.map((n) => ` · ${n}`).join(''))}
              className={cx('flex aspect-square items-center justify-center rounded-md text-[11px] font-semibold', lvl === 'future' && 'ring-1 ring-line', ['zero', 'low', 'full', 'ok', 'off'].includes(lvl) ? 'text-black/65' : 'text-muted')}
              style={{ background: HEAT[lvl] }}>
              {Number(d.slice(8, 10))}
            </span>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-3 text-[11px] text-muted">
        {([['zero', tr('0 год')], ['low', tr('менше норми')], ['full', tr('норма')], ['ok', tr('«Це норм»')], ['off', tr('відсутність')]] as const).map(([k, l]) => (
          <span key={k} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: HEAT[k] }} />{l}</span>
        ))}
      </div>
    </div>
  );
}

function Donut({ rows }: { rows: GroupRow[] }): ReactElement {
  const total = rows.reduce((a, r) => a + r.hours, 0);
  const data: ChartData<'doughnut', number[], string> = {
    labels: rows.map((r) => r.label),
    datasets: [{ data: rows.map((r) => r.hours), backgroundColor: rows.map((_, i) => PALETTE[i % PALETTE.length] as string), borderWidth: 0, spacing: 2, borderRadius: 6, hoverOffset: 6 }],
  };
  return (
    <div className="flex items-center gap-5">
      <div className="h-[170px] w-[170px] shrink-0">
        <Doughnut data={data} options={{ cutout: '72%', plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => tr('{0}: {1} год', c.label, formatHours(Number(c.raw))) } } } }} />
      </div>
      <div className="flex min-w-0 grow flex-col gap-1.5 text-[13px]">
        {rows.slice(0, 8).map((r, i) => (
          <div key={r.key} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: PALETTE[i % PALETTE.length] }} />
            <span className="min-w-0 grow truncate">{r.label}</span>
            <b className="tabular-nums">{formatHours(r.hours)}</b>
            <span className="w-10 text-right text-[12px] text-muted">{total ? Math.round((r.hours / total) * 100) : 0}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TopIssues({ rows, titles, baseUrl }: { rows: GroupRow[]; titles: Map<number, string>; baseUrl: string }): ReactElement {
  // rows не порожній (панель лише за наявності записів); 0 год — без ділення на нуль
  const max = (rows[0] as GroupRow).hours || 1;
  const issues = rows.filter((r) => r.key !== NO_ISSUE_KEY).slice(0, 10);
  const none = rows.find((r) => r.key === NO_ISSUE_KEY);
  return (
    <div className="flex flex-col gap-2">
      {issues.map((r) => (
        <div key={r.key} className="flex items-center gap-3 text-[13px]">
          <a href={`${baseUrl}/issues/${r.key}`} target="_blank" rel="noreferrer" className="flex min-w-0 grow items-center gap-1.5 hover:text-accent">
            <span className="shrink-0 text-muted">#{r.key}</span>
            <span className="truncate">{titles.get(Number(r.key)) ?? ''}</span>
            <External size={12} className="shrink-0 text-muted" />
          </a>
          <div className="h-1.5 w-24 shrink-0 rounded-full bg-track"><div className="h-full rounded-full bg-accent" style={{ width: `${(r.hours / max) * 100}%` }} /></div>
          <b className="w-12 shrink-0 text-right tabular-nums">{formatHours(r.hours)}</b>
        </div>
      ))}
      {none && (
        <div className="flex items-center gap-3 border-t border-line pt-2 text-[13px] text-muted">
          <span className="grow">{trx('Без задачі ({0} зап.)', none.count)}</span>
          <b className="w-12 text-right tabular-nums text-fg">{formatHours(none.hours)}</b>
        </div>
      )}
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
