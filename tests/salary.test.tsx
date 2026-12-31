// @vitest-environment jsdom
/** Приблизна зарплата. Усі суми, ставки й курси тут вигадані. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Overview from '../entrypoints/popup/Overview';
import SettingsPage from '../entrypoints/options/SettingsPage';
import type { Absence } from '../lib/absences';
import { getUsdRate } from '../lib/data';
import { setLang } from '../lib/i18n';
import { averageDaily, averageMonths, estimateSalary, formatMoney, salaryRateDate, vacationDays } from '../lib/salary';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { exportAll, importAll, loadSettings, saveSettings } from '../lib/storage';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';
import { json, redmineServer } from './fakeRedmine';
import { entry } from './helpers';
import { makeCtx } from './popupCtx';

const NBU = 'GET /NBUStatService/v1/statdirectory/exchange';
const PAY: Settings = { ...CONFIGURED, salary: { rate: 10, base: 22000, tax: 20 } };
const away = (over: Partial<Absence>): Absence => ({
  id: 'a', kind: 'vacation', part: 'day', from: '2026-12-10', to: '2026-12-11', start: '', end: '', note: '', ...over,
});
const cfg = (absences: Absence[] = []) => ({ ...PAY, absences });
const plain = (t: string): string => t.replace(/\s/g, ' ');

afterEach(() => setLang('uk'));

describe('розрахунок', () => {
  // Грудень 2026: 23 робочі дні, у першій половині — 11
  const logs = [entry('2026-12-01', 8), entry('2026-12-02', 6)];

  it('місяць триває: зароблене — із залогованого, прогноз — ще й норма днів, що лишились', () => {
    const e = estimateSalary(logs, '2026-12', '2026-12-03', cfg(), {}, PAY.salary, 50);
    expect(e).toMatchObject({ hours: 14, earned: 7000, forecastHours: 14 + 21 * 8, forecast: 91000, over: false });
    expect(e.advance).toBe(8417.39); // 22000 × 11/23 − 20%
    expect(e.rest).toBe(82582.61);
  });

  it('день «Це норм» прогноз не добирає, понаднормове не зрізає', () => {
    const today = [entry('2026-12-31', 6)];
    expect(estimateSalary(today, '2026-12', '2026-12-31', cfg(), { '2026-12-31': { date: '2026-12-31', reason: '' } }, PAY.salary, 50).forecastHours).toBe(6);
    expect(estimateSalary([entry('2026-12-31', 10)], '2026-12', '2026-12-31', cfg(), {}, PAY.salary, 50).forecastHours).toBe(10);
  });

  it('місяць минув: лише залоговане; друга виплата не буває від’ємною', () => {
    const e = estimateSalary(logs, '2026-12', '2027-01-05', cfg(), {}, PAY.salary, 50);
    expect(e).toMatchObject({ forecastHours: 14, forecast: 7000, rest: 0, over: true });
  });

  it('відпустка: календарні дні окремо; зменшує прогноз і аванс', () => {
    // чт–пн: 3 робочі, 5 календарних
    const e = estimateSalary([], '2026-12', '2026-12-01', cfg([away({ to: '2026-12-14' }), away({ id: 'b', kind: 'sick', from: '2026-12-21', to: '2026-12-21' })]), {}, PAY.salary, 50);
    expect(e).toMatchObject({ vacationDays: 5, forecastHours: 19 * 8 });
    expect(e.advance).toBe(6121.74); // 22000 × 8/23 − 20%
  });

  it('частина дня і лікарняний — не дні відпустки', () => {
    expect(vacationDays('2026-12', [away({ part: 'morning', to: '2026-12-10' }), away({ kind: 'sick' })])).toBe(0);
  });

  it('середньоденна: 12 завершених місяців перед відпусткою', () => {
    const months = averageMonths('2026-12', '2026-12-03');
    expect([months.length, months[0], months[11]]).toEqual([12, '2025-12', '2026-11']);
    expect(averageMonths('2026-07', '2026-12-03')[11]).toBe('2026-06');
    expect(averageMonths('2027-03', '2026-12-03')[11]).toBe('2026-11');
  });

  it('середньоденна: без місяців до першого запису і днів минулих відпусток', () => {
    const history = [
      { month: '2026-09', hours: 0, usd: 40 }, { month: '2026-10', hours: 100, usd: 50 }, { month: '2026-11', hours: 80, usd: 60 },
    ];
    const past = away({ from: '2026-11-02', to: '2026-11-12' }); // 11 днів
    expect(averageDaily(history, [past], 10)).toBe(1960); // 98 000 / (31 + 30 − 11)
    expect(averageDaily(history.slice(0, 1), [], 10)).toBeNull();
  });

  it('без робочих днів аванс нульовий', () => {
    const none = { ...PAY, workdays: Array<boolean>(7).fill(false) };
    expect(estimateSalary([], '2026-12', '2026-12-01', none, {}, PAY.salary, 50).advance).toBe(0);
  });

  it('курс — на останній день місяця, а поки місяць триває — на сьогодні', () => {
    expect(salaryRateDate('2026-11', '2026-12-03')).toBe('2026-11-30');
    expect(salaryRateDate('2026-12', '2026-12-03')).toBe('2026-12-03');
  });

  it('формат сум', () => {
    expect(plain(formatMoney(12345.6))).toBe('12 346 грн');
    expect(plain(formatMoney(12345.6, true))).toBe('12 345,60 грн');
    setLang('en');
    expect(formatMoney(12345.6, true)).toBe('12,345.60 UAH');
  });
});

describe('курс НБУ', () => {
  it('у запиті лише валюта й дата; вдруге — з кешу', async () => {
    const f = await withServer(PAY, { [NBU]: () => json([{ rate: 50 }]) });
    expect(await getUsdRate('2026-11-30')).toBe(50);
    expect(await getUsdRate('2026-11-30')).toBe(50);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]?.url.href).toBe('https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=USD&date=20261130&json');
  });

  it('курсу ще немає — помилка', async () => {
    await withServer(PAY, { [NBU]: () => json([]) });
    await expect(getUsdRate('2026-11-30')).rejects.toThrow('НБУ ще не має курсу');
  });
});

describe('картка в огляді', () => {
  const show = (over: Parameters<typeof makeCtx>[0]) => render(<Overview ctx={makeCtx({ settings: PAY, salaryShown: true, ...over })} />);

  it('ставки немає — картки немає', async () => {
    await withServer(CONFIGURED, {});
    render(<Overview ctx={makeCtx()} />);
    expect(screen.queryByText('Зарплата')).toBeNull();
  });

  it('суми сховані й курс не запитується, поки не натиснуто «око»', async () => {
    freezeNow(new Date(2026, 11, 3, 12));
    const f = await withServer(PAY, { [NBU]: () => json([{ rate: 50 }]) });
    const setSalaryShown = vi.fn();
    show({ salaryShown: false, setSalaryShown });
    expect(screen.queryByText(/грн/)).toBeNull();
    expect(f.calls.filter((c) => c.url.host === 'bank.gov.ua')).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Показати суми' }));
    expect(setSalaryShown).toHaveBeenCalledWith(true);
  });

  it('поточний місяць: зароблено, прогноз, аванс, друга виплата, відпускні окремо', async () => {
    freezeNow(new Date(2026, 11, 3, 12));
    await withServer(PAY, { ...redmineServer({ entries: [entry('2026-11-02', 60)] }).routes, [NBU]: () => json([{ rate: 50 }]) });
    show({ monthEntries: [entry('2026-12-01', 8)], absences: [away({})] });
    expect(screen.getByText('Завантажую курс НБУ…')).toBeTruthy();
    expect(await screen.findByText('Зароблено зараз · 8 год')).toBeTruthy();
    expect(screen.getByText('≈ 4 000 грн')).toBeTruthy();
    expect(screen.getByText('Прогноз на кінець місяця · 160 год')).toBeTruthy();
    expect(screen.getByText('Аванс')).toBeTruthy();
    expect(screen.getByText('Друга виплата')).toBeTruthy();
    expect(screen.getByText('Відпускні · 2 дн.')).toBeTruthy();
    // 60 год × 10 $ × 50 / 30 днів × 2 дні
    expect(await screen.findByText('≈ 2 000 грн')).toBeTruthy();
    expect(screen.getByText('Курс НБУ на 03.12: 50, до кінця місяця зміниться')).toBeTruthy();
  });

  it('минулий місяць без окладу: точна сума, без авансу', async () => {
    freezeNow(new Date(2026, 11, 3, 12));
    await withServer(PAY, { [NBU]: () => json([{ rate: 50 }]) });
    show({ settings: { ...PAY, salary: { ...PAY.salary, base: 0 } }, month: '2026-11', monthEntries: [entry('2026-11-02', 8)] });
    expect(await screen.findByText('На руки за місяць · 8 год')).toBeTruthy();
    expect(screen.getByText('4 000,00 грн')).toBeTruthy();
    expect(screen.queryByText('Аванс')).toBeNull();
    expect(screen.getByText('Курс НБУ на 30.11: 50')).toBeTruthy();
  });

  it('історії немає — прочерк; закрили раніше за відповідь — нічого не ламається', async () => {
    freezeNow(new Date(2026, 11, 3, 12));
    let answer = (): void => undefined;
    const gate = new Promise<void>((r) => { answer = r; });
    const empty = { time_entries: [], total_count: 0, offset: 0, limit: 100 };
    const f = await withServer(PAY, { [NBU]: () => json([{ rate: 50 }]), 'GET /time_entries.json': () => gate.then(() => json(empty)) });
    show({ absences: [away({})] });
    await waitFor(() => expect(f.calls.some((c) => c.url.pathname === '/time_entries.json')).toBe(true));
    cleanup();
    answer();
    show({ absences: [away({})] });
    expect(await screen.findByText('Не вдалося порахувати середньоденну за минулі місяці')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('історія не завантажилась — теж прочерк', async () => {
    freezeNow(new Date(2026, 11, 3, 12));
    await withServer(PAY, { [NBU]: () => json([{ rate: 50 }]), 'GET /time_entries.json': () => json({}, 500) });
    show({ absences: [away({})] });
    expect(await screen.findByText('Не вдалося порахувати середньоденну за минулі місяці')).toBeTruthy();
  });

  it('НБУ не відповів — пояснення замість сум; закрили раніше за відповідь — нічого не ламається', async () => {
    freezeNow(new Date(2026, 11, 3, 12));
    await withServer(PAY, { [NBU]: () => json([]) });
    show({});
    cleanup();
    show({});
    expect(await screen.findByText('Не вдалося отримати курс НБУ. Спробуй пізніше.')).toBeTruthy();
    expect(screen.queryByText(/грн/)).toBeNull();
  });
});

describe('налаштування', () => {
  it('ставка, оклад і податки зберігаються', async () => {
    await withServer(CONFIGURED, {});
    renderWithToast(<SettingsPage settings={CONFIGURED} openMeetings={vi.fn()} openTasks={vi.fn()} openWizard={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /^Зарплата/ }));
    for (const [label, value] of [['Ставка', '10'], ['Оклад', '22000'], ['Податки', '20']] as const) {
      await userEvent.clear(screen.getByLabelText(label));
      await userEvent.type(screen.getByLabelText(label), value);
    }
    expect(screen.getByText('картка в popup увімкнена')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect((await loadSettings()).salary).toEqual(PAY.salary));
  });

  it('в експорт не потрапляє навіть із ключами, імпорт свого не затирає', async () => {
    await saveSettings(PAY);
    expect((await exportAll(true)).settings.salary).toEqual(DEFAULT_SETTINGS.salary);
    await importAll(await exportAll(true));
    expect((await loadSettings()).salary).toEqual(PAY.salary);
  });
});
