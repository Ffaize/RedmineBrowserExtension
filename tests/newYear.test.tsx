// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import App from '../entrypoints/popup/App';
import { periodFor } from '../entrypoints/dashboard/period';
import { computeAlerts } from '../lib/alerts';
import { recentRange } from '../lib/data';
import { addDays, addMonths, atTime, eachDay, isWorkday, monthKey, monthStart, workdaysBetween } from '../lib/dates';
import { statsConfig } from '../lib/notifications';
import { openDates } from '../lib/rules';
import { DEFAULT_SETTINGS } from '../lib/settings';
import { releaseDate, ruleVersions, sprintByNumber, sprintContext } from '../lib/sprints';
import { hoursByDay, monthWeeks, streak } from '../lib/stats';
import { redmineServer } from './fakeRedmine';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';
import { entry } from './helpers';

const s = DEFAULT_SETTINGS;
const cfg = statsConfig(s, []);
const YEAR = eachDay('2027-01-01', '2027-12-31');
const logged = eachDay('2026-11-01', '2027-12-31').filter((d) => isWorkday(d, s.workdays)).map((d) => entry(d, 8));
const byDay = hoursByDay(logged);
const versions = ruleVersions(s.sprints.versionRule);

describe('перехід на 2027 рік', () => {
  it('кожен день 2027-го: сьогодні відкрите, спринт і версія є, нестач немає, стрік не рветься', () => {
    for (const d of YEAR) {
      const now = atTime(d, '15:00');
      expect(openDates(now, s.rules, s.workdays)[0], d).toBe(d);
      const sp = sprintContext(d, s.sprints.schedule, versions, s.workdays);
      expect(sp.sprint.start <= d && d <= sp.sprint.end, d).toBe(true);
      expect(sp.version, d).toBeDefined();
      expect(sp.workdayTotal, d).toBe(10);
      expect(computeAlerts(now, byDay, cfg, {}, s.alerts), d).toEqual([]);
      const range = recentRange(d);
      expect(range.from <= monthStart(addMonths(monthKey(d), -1)), d).toBe(true);
      const from = addDays(d, -30);
      expect(streak(byDay, d, cfg, {}, 30), d).toBe(workdaysBetween(from, d, s.workdays).length);
    }
  });

  it('кожен місяць 2027-го: максимуми тижнів складаються в норму місяця', () => {
    for (let m = '2027-01'; m <= '2027-12'; m = addMonths(m, 1)) {
      const end = addDays(monthStart(addMonths(m, 1)), -1);
      const weeks = monthWeeks(logged, m, end, cfg, {}, atTime(end, '15:00'));
      const max = workdaysBetween(monthStart(m), end, s.workdays).length * s.normHours;
      expect(weeks.reduce((n, w) => n + w.max, 0), m).toBe(max);
    }
  });

  it('1 січня: 30 і 31 грудня відкриті до 12:00, далі грудень закрито', () => {
    expect(openDates(atTime('2027-01-01', '11:59'), s.rules, s.workdays)).toEqual(['2027-01-01', '2026-12-31', '2026-12-30']);
    expect(openDates(atTime('2027-01-01', '12:00'), s.rules, s.workdays)).toEqual(['2027-01-01']);
  });

  it('спринт і версія через межу року — за розкладом команди', () => {
    expect(sprintByNumber(105, s.sprints.schedule)).toMatchObject({ start: '2026-12-22', end: '2027-01-04' });
    expect(sprintByNumber(106, s.sprints.schedule)).toMatchObject({ start: '2027-01-05', end: '2027-01-18' });
    expect(releaseDate(versions.find((v) => v.name === '3.9.97')!, s.sprints.schedule)).toBe('2027-02-02');
  });

  it('дашборд: тиждень 1 січня починається у 2026-му', () => {
    expect(periodFor('week', '2027-01-01', s.sprints.schedule, versions, { from: '', to: '' })).toMatchObject({ from: '2026-12-28', to: '2027-01-03' });
  });

  it('popup 1 січня: січень 2027, тиждень на 8 год, незакритий грудень — в алерті', async () => {
    freezeNow(new Date(2027, 0, 1, 10, 0));
    const full = eachDay('2026-11-01', '2026-12-30').filter((d) => isWorkday(d, s.workdays)).map((d) => entry(d, 8));
    await withServer(CONFIGURED, redmineServer({ entries: [...full, entry('2026-12-31', 5)], issues: [] }).routes);
    renderWithToast(<App />);
    expect((await screen.findByText('Цей тиждень')).getAttribute('title')).toBe('01.01 – 03.01');
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '0 / 8 год')).toBeTruthy();
    expect(screen.getByText('S105 · 3.9.97')).toBeTruthy();
    expect(screen.getByTestId('bell-badge').textContent).toBe('1');
  });
});
