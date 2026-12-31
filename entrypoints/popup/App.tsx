import { useCallback, useEffect, useMemo, useRef, useState,type ReactElement, type ReactNode } from 'react';
import type { Issue, TimeEntry } from '../../types/redmine';
import { useAbsences, useOkMarks, useSettings, useTheme } from '../../components/hooks';
import { ErrorState, NotConfigured } from '../../components/States';
import { Spinner } from '../../components/ui';
import { OPEN_FRESH_MS, getEntries, getIssuesByIds, getRecentEntries, getVersions, type Force } from '../../lib/data';
import { takeIntent, type PopupIntent } from '../../lib/intent';
import { addDays, monthEnd, monthKey, monthStart, previousWorkday, todayISO, type MonthKey } from '../../lib/dates';
import { isConfigured } from '../../lib/settings';
import { ruleVersions, sprintContext, type SprintContext, type VersionDef } from '../../lib/sprints';
import { loadMeta, loadPopupTab, savePopupTab, type Meta } from '../../lib/storage';
import Overview from './Overview';
import { LogDetails, LogPick } from './LogFlow';
import Meetings from './Meetings';
import EntryEdit from './EntryEdit';
import AsyncDaily from './AsyncDaily';
import CalendarScreen from './CalendarScreen';
import CopyDay from './CopyDay';
import DayEntries from './DayEntries';
import Tasks from './Tasks';
import type { PopupCtx } from './types';

type Screen =
  | { name: 'overview' }
  | { name: 'pick'; date?: string; fromDay?: boolean }
  | { name: 'details'; issue: Issue; date?: string; from?: 'tasks' | 'day' }
  | { name: 'edit'; entry: TimeEntry; fromDay?: boolean }
  | { name: 'day'; date: string }
  | { name: 'daily'; date: string; fromDay?: boolean }
  | { name: 'calendar'; date?: string }
  | { name: 'meetings'; date?: string }
  | { name: 'copy'; from?: string }
  | { name: 'tasks' };

export default function App(): ReactElement {
  const { settings } = useSettings();
  const okMarks = useOkMarks();
  const absences = useAbsences();
  useTheme(settings?.view.theme);

  const [screen, setScreen] = useState<Screen>({ name: 'overview' });
  // Екран дня відкрито з календаря — «Назад» (і після правок записів теж) веде в календар
  const [viaCalendar, setViaCalendar] = useState(false);
  const [month, setMonth] = useState<MonthKey>(monthKey(todayISO()));
  const [recent, setRecent] = useState<TimeEntry[] | null>(null);
  const [monthEntries, setMonthEntries] = useState<TimeEntry[] | null>(null);
  const [versions, setVersions] = useState<VersionDef[] | null>(null);
  const [meta, setMeta] = useState<Meta>({ lastActivityId: null, bestStreak: 0 });
  const [error, setError] = useState<unknown>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [salaryShown, setSalaryShown] = useState(false);

  const configured = settings ? isConfigured(settings) : false;

  // Відкрито гарячою клавішею / зі сторінки задачі — на потрібному екрані; інакше на останній вкладці (Сьогодні / Таски / Місяць)
  const [intent, setIntent] = useState<PopupIntent | null>(null);
  useEffect(() => {
    void takeIntent().then(async (i) => {
      if (i) setIntent(i);
      else {
        const tab = await loadPopupTab();
        if (tab === 'month') setViaCalendar(true);
        if (tab !== 'time') setScreen(tab === 'month' ? { name: 'calendar' } : { name: 'tasks' });
      }
    });
  }, []);
  useEffect(() => {
    if (!intent || !settings || !isConfigured(settings)) return;
    setIntent(null);
    const today = todayISO();
    if (intent.screen === 'pick') setScreen({ name: 'pick' });
    else if (intent.screen === 'meetings') setScreen({ name: 'meetings' });
    else if (intent.screen === 'daily') setScreen({ name: 'daily', date: previousWorkday(today, settings.workdays) ?? addDays(today, -1) });
    else {
      getIssuesByIds(settings, [intent.issueId])
        .then(([issue]) => { if (issue) setScreen({ name: 'details', issue }); })
        .catch(() => undefined);
    }
  }, [intent, settings]);

  const load = useCallback(async (force: Force) => {
    if (!settings || !isConfigured(settings)) return;
    setRefreshing(true);
    try {
      const [r, m, v, mt] = await Promise.all([
        getRecentEntries(settings, force),
        getEntries(settings, monthStart(month), monthEnd(month), force), // з майбутніми днями: їх логують наперед
        getVersions(settings, force === true), // версії — денний кеш, свіжість при відкритті не потрібна
        loadMeta(),
      ]);
      setRecent(r);
      setMonthEntries(m);
      setVersions(v);
      setMeta(mt);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setRefreshing(false);
    }
  }, [settings, month]);

  // Що вже оновили за це відкриття popup: перше відкриття екрана — свіже, повторні — з кешу
  const fresh = useRef(new Set<string>());
  const freshOnce = useCallback((key: string): boolean => {
    if (fresh.current.has(key)) return false;
    fresh.current.add(key);
    return true;
  }, []);

  // При відкритті: миттєво показуємо кеш, потім один раз оновлюємо, якщо він старший за хвилину
  useEffect(() => {
    void load(false).then(() => {
      if (!settings || !isConfigured(settings) || !freshOnce('time')) return;
      void load(OPEN_FRESH_MS);
    });
  }, [load, settings, freshOnce]);

  const allVersions = useMemo(() => versions ?? (settings ? ruleVersions(settings.sprints.versionRule) : []), [settings, versions]);
  const sprint: SprintContext | null = useMemo(
    () => (settings ? sprintContext(todayISO(), settings.sprints.schedule, allVersions, settings.workdays) : null),
    [settings, allVersions],
  );

  if (!settings) {
    return <Shell><div className="flex grow items-center justify-center"><Spinner size={22} /></div></Shell>;
  }
  if (!configured) return <Shell><NotConfigured /></Shell>;
  if (error && !recent) return <Shell><ErrorState error={error} onRetry={() => void load(true)} /></Shell>;

  const ctx: PopupCtx = {
    settings,
    okMarks,
    absences,
    recent,
    monthEntries,
    month,
    setMonth,
    salaryShown,
    setSalaryShown,
    sprint,
    versions: allVersions,
    meta,
    refreshing,
    error,
    reload: load,
    freshOnce,
    go: {
      overview: () => {
        setViaCalendar(false);
        setMonth(monthKey(todayISO())); // «Сьогодні» — завжди поточний місяць
        setScreen({ name: 'overview' });
        void savePopupTab('time');
      },
      pick: (date?: string, fromDay?: boolean) => setScreen({ name: 'pick', date, fromDay }),
      details: (issue: Issue, date?: string, from?: 'tasks' | 'day') => setScreen({ name: 'details', issue, date, from }),
      edit: (entry: TimeEntry, fromDay?: boolean) => setScreen({ name: 'edit', entry, fromDay }),
      // Записи дня беруться з його місяця
      day: (date: string) => { setMonth(monthKey(date)); setScreen({ name: 'day', date }); },
      daily: (date: string, fromDay?: boolean) => setScreen({ name: 'daily', date, fromDay }),
      calendar: (date?: string) => { setViaCalendar(true); setScreen({ name: 'calendar', date }); void savePopupTab('month'); },
      meetings: (date?: string) => setScreen({ name: 'meetings', date }),
      copy: (from?: string) => setScreen({ name: 'copy', from }),
      tasks: () => { setViaCalendar(false); setScreen({ name: 'tasks' }); void savePopupTab('tasks'); },
    },
  };

  return (
    <Shell>
      <div key={screen.name} className="anim-screen flex min-h-0 grow flex-col">
        {screen.name === 'overview' && <Overview ctx={ctx} />}
        {screen.name === 'pick' && <LogPick ctx={ctx} date={screen.date} fromDay={screen.fromDay} />}
        {screen.name === 'details' && <LogDetails ctx={ctx} issue={screen.issue} date={screen.date} from={screen.from} />}
        {screen.name === 'edit' && <EntryEdit ctx={ctx} entry={screen.entry} fromDay={screen.fromDay} />}
        {screen.name === 'day' && <DayEntries ctx={ctx} date={screen.date} onBack={viaCalendar ? () => ctx.go.calendar(screen.date) : ctx.go.overview} />}
        {screen.name === 'calendar' && <CalendarScreen ctx={ctx} date={screen.date} />}
        {screen.name === 'daily' && <AsyncDaily ctx={ctx} date={screen.date} onBack={screen.fromDay ? () => ctx.go.day(screen.date) : ctx.go.overview} />}
        {screen.name === 'meetings' && <Meetings ctx={ctx} date={screen.date} />}
        {screen.name === 'copy' && <CopyDay ctx={ctx} from={screen.from} />}
        {screen.name === 'tasks' && <Tasks ctx={ctx} />}
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }): ReactElement {
  return <div className="flex h-[600px] w-[420px] flex-col overflow-hidden bg-bg text-fg">{children}</div>;
}
