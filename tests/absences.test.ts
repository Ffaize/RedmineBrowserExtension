import { describe, expect, it } from 'vitest';
import {
  MAX_ABSENCE_DAYS, absenceText, absencesFor, absentHours, cutAbsences, dateRuns, datesText, isActiveDay, isDayOff, isValidAbsence, normAfterAbsences, normFor, normalizeAbsences,
  previousActiveDay, type Absence, type NormConfig,
} from '../lib/absences';
import { computeAlerts } from '../lib/alerts';
import { dueNotifications } from '../lib/notifications';
import { eachDay } from '../lib/dates';
import { DEFAULT_RULES } from '../lib/rules';
import { DEFAULT_SETTINGS, migrateSettings } from '../lib/settings';
import { bestStreak, heatLevel, monthWeeks, periodKpis, streak, type StatsConfig } from '../lib/stats';
import { exportAll, importAll, loadAbsences, removeAbsence, saveAbsence } from '../lib/storage';
import { inWatchHours } from '../lib/taskWatch';
import { fakeBrowser } from './fakeBrowser';
import { WORKDAYS, entry } from './helpers';

const WED = '2026-12-02';
const abs = (over: Partial<Absence> = {}): Absence => ({
  id: 'a', kind: 'vacation', part: 'day', from: WED, to: WED, start: '', end: '', note: '', ...over,
});
const hours = (start: string, end: string, id = `${start}-${end}`): Absence => abs({ id, part: 'hours', start, end });
const cfg = (...absences: Absence[]): StatsConfig => ({ normHours: 8, workdays: WORKDAYS, rules: DEFAULT_RULES, absences });

describe('норма дня з відсутностями', () => {
  it.each<[string, Absence[], number]>([
    ['без відсутностей', [], 8],
    ['цілий день', [abs()], 0],
    ['до обіду — половина', [abs({ part: 'morning' })], 4],
    ['після обіду — половина', [abs({ part: 'afternoon' })], 4],
    ['обидві половини', [abs({ part: 'morning' }), abs({ id: 'b', part: 'afternoon' })], 0],
    ['двічі «до обіду» — один раз', [abs({ part: 'morning' }), abs({ id: 'b', part: 'morning' })], 4],
    ['години поза обідом', [hours('14:00', '16:30')], 5.5],
    ['12:00–15:00 — обід не віднімається', [hours('12:00', '15:00')], 6],
    ['лише обід — норма повна', [hours('13:00', '14:00')], 8],
    ['кілька проміжків — сума', [hours('15:00', '16:00'), hours('10:00', '11:00')], 6],
    ['перетин рахується один раз', [hours('09:00', '11:00'), hours('10:00', '12:00')], 5],
    ['вкладений проміжок нічого не додає', [hours('09:00', '12:00'), hours('10:00', '11:00')], 5],
    ['години всередині «до обіду» вдруге не віднімаються', [abs({ part: 'morning' }), hours('10:00', '11:00')], 4],
    ['«до обіду» + година після', [abs({ part: 'morning' }), hours('12:00', '15:00')], 3],
    ['«після обіду» + година до', [abs({ part: 'afternoon' }), hours('11:00', '16:00')], 2],
    ['більше за норму — не менше нуля', [hours('00:00', '23:00')], 0],
    ['інший день', [abs({ from: '2026-12-03', to: '2026-12-04' })], 8],
  ])('%s', (_, list, norm) => expect(normFor(WED, cfg(...list))).toBe(norm));

  it('свій час обіду; однаковий час — обіду немає', () => {
    const c = cfg(hours('12:00', '15:00'));
    expect(absentHours(WED, { ...c, lunch: { from: '12:00', to: '12:30' } })).toBe(2.5);
    expect(absentHours(WED, { ...c, lunch: { from: '13:00', to: '13:00' } })).toBe(3);
  });

  it('вихідний: норма 0, але на дату все одно видно повну', () => {
    expect(normFor('2026-12-05', cfg())).toBe(0);
    expect(normAfterAbsences('2026-12-05', cfg())).toBe(8);
    expect(isDayOff('2026-12-05', cfg(abs({ from: '2026-12-01', to: '2026-12-31' })))).toBe(false);
  });

  it('цілий день відсутній — не активний; частково — активний', () => {
    expect([isDayOff(WED, cfg(abs())), isActiveDay(WED, cfg(abs()))]).toEqual([true, false]);
    expect([isDayOff(WED, cfg(hours('10:00', '11:00'))), isActiveDay(WED, cfg(hours('10:00', '11:00')))]).toEqual([false, true]);
  });

  it('попередній робочий день — повз відпустку; без робочих днів — null', () => {
    const c: NormConfig = cfg(abs({ from: '2026-11-30', to: '2026-12-01' }));
    expect(previousActiveDay(WED, c)).toBe('2026-11-27');
    expect(previousActiveDay(WED, { ...c, workdays: WORKDAYS.map(() => false) })).toBeNull();
  });
});

describe('перевірка й текст', () => {
  it.each<[string, Partial<Absence>, boolean]>([
    ['один день', {}, true],
    ['останній день раніше за перший', { to: '2026-12-01' }, false],
    ['недописаний рік', { from: '0002-12-02' }, false],
    ['не дата', { from: 'x' }, false],
    ['не дата в кінці', { to: 'x' }, false],
    ['години навпаки', { part: 'hours', start: '12:00', end: '10:00' }, false],
    ['порожній час', { part: 'hours', start: '', end: '10:00' }, false],
    ['години', { part: 'hours', start: '10:00', end: '12:00' }, true],
  ])('%s', (_, over, ok) => expect(isValidAbsence(abs(over))).toBe(ok));

  it('зіпсоване в сховищі відкидається', () => {
    const good = abs();
    expect(normalizeAbsences('x')).toEqual([]);
    expect(normalizeAbsences([null, 5, { ...good, kind: 'x' }, { ...good, part: 'x' }, { ...good, id: 1 }, { ...good, to: '2026-01-01' }, good])).toEqual([good]);
  });

  it('текст', () => {
    expect(absenceText(abs({ to: '2026-12-10' }))).toBe('Відпустка · 02.12 – 10.12');
    expect(absenceText(abs({ kind: 'sick', part: 'morning' }))).toBe('Лікарняний · до обіду');
    expect(absenceText(abs({ kind: 'other', part: 'hours', start: '10:00', end: '11:00', note: 'банк' }))).toBe('Інше · 10:00–11:00 · банк');
  });
});

describe('кілька днів', () => {
  const span = (list: Absence[]): string[] => list.map((a) => `${a.from}/${a.to}`);

  it('дні поспіль — один період, через межу місяця теж; порядок і повтори не важать', () => {
    expect(dateRuns(['2027-01-01', '2026-12-31', '2026-12-05', '2026-12-31'])).toEqual([
      { from: '2026-12-05', to: '2026-12-05' }, { from: '2026-12-31', to: '2027-01-01' },
    ]);
    expect(datesText(['2026-12-05', '2026-12-31', '2027-01-01'])).toBe('05.12, 31.12 – 01.01');
  });

  it('період довший за дозволений ділиться на правильні', () => {
    const runs = dateRuns(eachDay('2026-01-01', '2027-06-01'));
    expect(runs).toHaveLength(2);
    expect(eachDay(runs[0]?.from as string, runs[0]?.to as string)).toHaveLength(MAX_ABSENCE_DAYS);
    expect(runs.every((r) => isValidAbsence(abs(r)))).toBe(true);
  });

  it('цілі дні — періодами разом з вихідними; частина дня — окремо на робочі', () => {
    const dates = eachDay('2026-12-04', '2026-12-07'); // пт–пн
    const whole = absencesFor(abs(), [...dates, '2026-12-10'], WORKDAYS);
    expect(span(whole)).toEqual(['2026-12-04/2026-12-07', '2026-12-10/2026-12-10']);
    expect(new Set(whole.map((a) => a.id)).size).toBe(2);
    expect(span(absencesFor(abs({ part: 'morning' }), dates, WORKDAYS))).toEqual(['2026-12-04/2026-12-04', '2026-12-07/2026-12-07']);
    expect(span(absencesFor(abs({ part: 'morning' }), ['2026-12-05'], WORKDAYS))).toEqual(['2026-12-05/2026-12-05']);
  });

  it('зняти дні: відпустка ділиться, шматок лише з вихідних зникає, інші не чіпаємо', () => {
    const long = abs({ from: '2026-12-07', to: '2026-12-20' });
    const other = abs({ id: 'z', from: '2026-12-22', to: '2026-12-22' });
    const mid = cutAbsences([long, other], ['2026-12-09'], WORKDAYS);
    expect(span(mid)).toEqual(['2026-12-07/2026-12-08', '2026-12-10/2026-12-20', '2026-12-22/2026-12-22']);
    expect(mid[0]?.id).toBe('a');
    expect(mid[1]?.id).not.toBe('a');
    expect(mid[2]).toBe(other);
    expect(span(cutAbsences([long], eachDay('2026-12-14', '2026-12-18'), WORKDAYS))).toEqual(['2026-12-07/2026-12-13']);
    expect(cutAbsences([long], eachDay('2026-12-07', '2026-12-18'), WORKDAYS)).toEqual([]);
  });
});

describe('статистика', () => {
  const week = [entry('2026-11-30', 8), entry('2026-12-01', 8), entry('2026-12-03', 4)];
  const map = new Map(week.map((e) => [e.spent_on, e.hours]));
  const c = cfg(abs(), abs({ id: 'b', part: 'afternoon', from: '2026-12-03', to: '2026-12-03' }));

  it('стрік пропускає відпустку, пів дня — за зменшеною нормою', () => {
    expect(streak(map, '2026-12-03', c, {})).toBe(3);
    expect(bestStreak(map, '2026-11-30', '2026-12-03', c, {})).toBe(3);
    expect(streak(map, '2026-12-03', cfg(), {})).toBe(0);
  });

  it('KPI: норми менші, день відпустки — не «без логів»', () => {
    const k = periodKpis(week, '2026-11-30', '2026-12-04', '2026-12-03', c, {});
    expect(k).toMatchObject({ total: 20, norm: 20, fullNorm: 20, periodNorm: 28, workdays: 3, daysWithoutLogs: 0, diff: 0 });
  });

  it('тиждень: відпустка — без нестачі, з назвою; тиждень лише з відпустки показується', () => {
    const now = new Date(2026, 11, 31, 11);
    const full = cfg(abs({ from: '2026-12-07', to: '2026-12-13' }));
    const w = monthWeeks([], '2026-12', '2026-12-31', full, {}, now).find((x) => x.from === '2026-12-07');
    // максимум тижня відпустка не зменшує
    expect(w?.max).toBe(40);
    // у вихідний відпустка нічого не міняє
    expect(w?.days.map((d) => d.absences.length)).toEqual([0, 0, 1, 1, 1, 1, 1]);
    expect(w?.days.every((d) => d.missing === 0 && !d.workday)).toBe(true);
  });

  it('хітмап: відпустка видна й наперед; з годинами — як виконаний день', () => {
    expect(heatLevel(WED, 0, '2026-12-01', c, {})).toBe('off');
    expect(heatLevel(WED, 2, WED, c, {})).toBe('full');
    expect(heatLevel('2026-12-03', 4, '2026-12-03', c, {})).toBe('full');
  });
});

describe('алерти й сповіщення', () => {
  const s = DEFAULT_SETTINGS;
  const NOW = new Date(2026, 11, 3, 18, 0); // чт

  it('алерти рахують нестачу від зменшеної норми, відпустка — без алерту', () => {
    const toggles = { ...s.alerts, monthClose: false, lastDay: false };
    const [a] = computeAlerts(NOW, new Map([[WED, 3]]), cfg(abs({ part: 'morning' })), {}, toggles);
    expect(a).toMatchObject({ missing: 1, strong: 'Вчора: 3 з 4 год' });
    // вчора відпустка → перевіряється вівторок
    expect(computeAlerts(NOW, new Map(), cfg(abs()), {}, toggles)[0]?.days[0]?.date).toBe('2026-12-01');
  });

  it('цілий день відсутній — про години мовчимо; пів дня — менша норма', () => {
    const today = { from: '2026-12-03', to: '2026-12-03' };
    const keys = (list: Absence[], by = new Map<string, number>()): string[] => dueNotifications(NOW, by, s, {}, 0, list).map((n) => n.key.split(':')[0] as string);
    expect(keys([abs(today)])).toEqual([]);
    expect(keys([])).toEqual(['morning', 'evening']);
    expect(dueNotifications(NOW, new Map([['2026-12-03', 3]]), s, {}, 0, [abs({ ...today, part: 'morning' })]).pop()?.message).toBe('Залоговано 3 з 4 год');
    expect(keys([abs({ ...today, part: 'morning' })], new Map([['2026-12-03', 4], [WED, 8]]))).toEqual(['goal']);
  });

  it('закриття місяця нагадує й у відпустці', () => {
    const now = new Date(2026, 11, 1, 10, 0);
    const list = dueNotifications(now, new Map(), s, {}, 0, [abs({ from: '2026-12-01', to: '2026-12-01' })]);
    expect(list.map((n) => n.key)).toEqual(['close:2026-11:day']);
  });

  it('про таски мовчимо лише в день повної відсутності', () => {
    const now = new Date(2026, 11, 2, 12, 0);
    expect(inWatchHours(s, now, [abs()])).toBe(false);
    expect(inWatchHours(s, now, [abs({ part: 'morning' })])).toBe(true);
  });
});

describe('сховище й налаштування', () => {
  it('додати, замінити за id, видалити', async () => {
    await saveAbsence(abs({ id: 'b', from: '2026-12-10', to: '2026-12-11' }));
    await saveAbsence(abs());
    await saveAbsence(abs({ kind: 'sick' }));
    expect((await loadAbsences()).map((a) => [a.id, a.kind])).toEqual([['a', 'sick'], ['b', 'vacation']]);
    await removeAbsence('a');
    expect((await loadAbsences()).map((a) => a.id)).toEqual(['b']);
  });

  it('експорт та імпорт; старий файл без відсутностей свої не стирає', async () => {
    await saveAbsence(abs());
    const file = await exportAll(false);
    expect(file.absences).toEqual([abs()]);
    await importAll({ settings: file.settings });
    expect(await loadAbsences()).toEqual([abs()]);
    await fakeBrowser.storage.local.set({ absences: [] });
    await importAll(file);
    expect(await loadAbsences()).toEqual([abs()]);
  });

  it('обід: дефолт і заміна зіпсованого', () => {
    expect(migrateSettings({}).lunch).toEqual({ from: '13:00', to: '14:00' });
    expect(migrateSettings({ lunch: { from: '12:00', to: '12:30' } }).lunch).toEqual({ from: '12:00', to: '12:30' });
    for (const lunch of [{ from: '15:00', to: '14:00' }, { from: 'x', to: '14:00' }]) expect(migrateSettings({ lunch }).lunch).toEqual({ from: '13:00', to: '14:00' });
  });
});
