// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SettingsPage from '../entrypoints/options/SettingsPage';
import App from '../entrypoints/popup/App';
import { WHEEL_PAUSE } from '../entrypoints/popup/CalendarScreen';
import type { Absence } from '../lib/absences';
import { loadAbsences, loadSettings, saveAbsence, setOkMark } from '../lib/storage';
import { CONFIGURED, freezeNow, posts, renderWithToast, withServer } from './dom';
import { fakeBrowser } from './fakeBrowser';
import { json, issue, redmineServer, type Handler } from './fakeRedmine';
import { entry } from './helpers';

const abs = (over: Partial<Absence> = {}): Absence => ({
  id: 'a', kind: 'vacation', part: 'day', from: '2026-12-09', to: '2026-12-09', start: '', end: '', note: '', ...over,
});

const WEDNESDAY = new Date(2026, 11, 9, 11, 0);

beforeEach(() => {
  // Як у нових Chrome: повертає Promise — ефект форми не має віддавати його React
  Element.prototype.scrollIntoView = vi.fn(() => Promise.resolve()) as unknown as Element['scrollIntoView'];
});

/** ср 09.12.2026: пн — норма, вт — нестача, чт минулого тижня — нуль. */
async function open(absences: Absence[] = [], extra: Record<string, Handler> = {}, now = WEDNESDAY) {
  freezeNow(now);
  for (const a of absences) await saveAbsence(a);
  const srv = redmineServer({ entries: [entry('2026-12-07', 8, { issue: 100 }), entry('2026-12-08', 6.5, { issue: 100 })], issues: [issue(100, 'Сторінка звітів')] });
  const f = await withServer(CONFIGURED, { ...srv.routes, ...extra });
  const view = renderWithToast(<App />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Календар' }));
  return { user, f, view };
}

const day = (name: string): HTMLElement => screen.getByRole('button', { name: new RegExp(`^${name}`) });

describe('Календар', () => {
  it('години по днях і колір: норма, нестача, нуль, «Це норм», вихідний', async () => {
    await setOkMark('2026-12-03', 'Відгул');
    const { user } = await open();
    await screen.findByText('Залоговано 14.5 год · норма місяця 184 год');
    expect(within(day('пн, 7 груд')).getByText('8', { selector: '.text-good' })).toBeTruthy();
    expect(within(day('вт, 8 груд')).getByText('6.5').className).toContain('text-warn');
    expect(within(day('пт, 4 груд')).getByText('0').className).toContain('text-bad');
    expect(within(day('чт, 3 груд')).getByText('0').className).toContain('text-good');
    expect(day('сб, 5 груд').textContent).toBe('5');
    expect(day('чт, 10 груд').textContent).toBe('10');
    // сьогодні вибрано одразу; закритий день — без логування
    expect(day('ср, 9 груд').getAttribute('aria-pressed')).toBe('true');
    await user.click(day('пт, 4 груд'));
    expect(screen.getByText('День закрито для логування')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Залогувати' })).toBeNull();
  });

  it('відпустка наперед: дні, норма місяця, видалення і «Скасувати»', async () => {
    const { user } = await open();
    await user.click(day('пн, 14 груд'));
    expect(screen.getByText('норма 8 год')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Мене не буде' }));
    fireEvent.change(screen.getByLabelText('Останній день'), { target: { value: '2026-12-18' } });
    expect(screen.getByText('Норма дня: 8 → 0 год')).toBeTruthy();
    await user.type(screen.getByLabelText('Коментар'), ' море ');
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await screen.findByText('Залоговано 14.5 год · норма місяця 144 год');
    expect(await loadAbsences()).toMatchObject([{ kind: 'vacation', part: 'day', from: '2026-12-14', to: '2026-12-18', note: 'море' }]);
    expect(day('ср, 16 груд').textContent).toBe('16відп.');
    expect(day('сб, 19 груд').textContent).toBe('19');
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'refreshBadge' });

    await user.click(screen.getByRole('button', { name: /^Видалити: Відпустка/ }));
    await waitFor(async () => expect(await loadAbsences()).toEqual([]));
    await user.click(await screen.findByRole('button', { name: 'Скасувати' }));
    await waitFor(async () => expect(await loadAbsences()).toHaveLength(1));
  });

  it('сьогодні до обіду — норма одразу 4 в календарі й на огляді; клік по напису веде назад у календар', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Мене не буде' }));
    await user.click(screen.getByRole('button', { name: 'Лікарняний' }));
    await user.click(screen.getByRole('button', { name: 'До обіду' }));
    expect(screen.queryByLabelText('Останній день')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(() => expect(day('ср, 9 груд').textContent).toBe('90/4'));
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('/ 4 год сьогодні')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Лікарняний · до обіду' }));
    expect(await screen.findByText('ср, 9 груд.')).toBeTruthy();
  });

  it('години: без обіду, неправильний час не зберігається, зміна наявної', async () => {
    const { user } = await open([abs({ kind: 'other', part: 'hours', start: '12:00', end: '15:00' })]);
    await waitFor(() => expect(day('ср, 9 груд').textContent).toBe('90/6'));
    await user.click(screen.getByRole('button', { name: 'Інше · 12:00–15:00' }));
    expect(screen.getByText('Норма дня: 8 → 6 год')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Немає до'), { target: { value: '11:00' } });
    expect(screen.getByText('Час «з» має бути раніше за «до»')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Зберегти' }).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Немає з'), { target: { value: '10:00' } });
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect(await loadAbsences()).toMatchObject([{ id: 'a', start: '10:00', end: '11:00' }]));
  });

  it('форма: дати тримаються по порядку, вихідні, «Назад» нічого не зберігає', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Мене не буде' }));
    const first = (): HTMLInputElement => screen.getByLabelText('Перший день');
    const last = (): HTMLInputElement => screen.getByLabelText('Останній день');
    fireEvent.change(first(), { target: { value: '2026-12-12' } });
    expect(last().value).toBe('2026-12-12');
    expect(screen.getByText('Це вихідні — норма й так 0')).toBeTruthy();
    fireEvent.change(first(), { target: { value: '2026-12-10' } });
    expect(last().value).toBe('2026-12-12');
    fireEvent.change(last(), { target: { value: '2026-12-01' } });
    expect(screen.getByText(/^Перевір дати/)).toBeTruthy();
    fireEvent.change(last(), { target: { value: '' } });
    expect(last().value).toBe('2026-12-01');
    fireEvent.change(first(), { target: { value: '' } });
    expect(first().value).toBe('2026-12-10');
    await user.click(screen.getByRole('button', { name: 'Години' }));
    fireEvent.change(first(), { target: { value: '2026-12-11' } });
    await user.click(screen.getByRole('button', { name: 'Цілий день' }));
    expect(last().value).toBe('2026-12-11');
    await user.click(within(screen.getByRole('form')).getByRole('button', { name: 'Назад' }));
    expect(screen.queryByRole('form')).toBeNull();
    expect(await loadAbsences()).toEqual([]);
  });

  it('місяці: майбутній — теж із записами, сусідні дні, повернення на сьогодні', async () => {
    const { user, f } = await open();
    await screen.findByText(/Залоговано 14.5/);
    await user.click(screen.getByRole('button', { name: 'Наступний місяць' }));
    expect(screen.getByText('Січень 2027')).toBeTruthy();
    expect(await screen.findByText(/^Залоговано 0 год/)).toBeTruthy();
    // вибраний день лишається вибраним — діапазон можна продовжити в іншому місяці
    expect(screen.getByText('ср, 9 груд.')).toBeTruthy();
    expect(f.calls.some((c) => c.url.searchParams.get('from') === '2027-01-01' && c.url.searchParams.get('to') === '2027-01-31')).toBe(true);
    await user.click(day('чт, 31 груд'));
    expect(screen.getByText('Грудень 2026')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Попередній місяць' }));
    expect(screen.getByText('Листопад 2026')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Сьогодні' }));
    expect(day('ср, 9 груд').getAttribute('aria-pressed')).toBe('true');
  });

  it('записи дня й логування з календаря; «Назад» повертає в календар', async () => {
    const { user } = await open();
    await screen.findByText(/Залоговано 14.5/);
    await user.click(day('вт, 8 груд'));
    await user.click(screen.getByRole('button', { name: 'Записи дня' }));
    expect(await screen.findByText('6.5 / 8 год · записів: 1')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(day('вт, 8 груд').getAttribute('aria-pressed')).toBe('true');
    await user.click(day('ср, 9 груд'));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Залогувати' }).disabled).toBe(false));
    await user.click(screen.getByRole('button', { name: 'Залогувати' }));
    expect(await screen.findByText('На що логуємо?')).toBeTruthy();
  });

  it('логування наперед: майбутній день іншого місяця → запис видно в календарі, його можна змінити; огляд — поточний місяць', async () => {
    const { user, f } = await open();
    await screen.findByText(/Залоговано 14.5/);
    await user.click(screen.getByRole('button', { name: 'Наступний місяць' }));
    await user.click(day('пн, 11 січ'));
    expect(screen.getByText('норма 8 год')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Залогувати' }).disabled).toBe(false));
    await user.click(screen.getByRole('button', { name: 'Залогувати' }));
    expect(await screen.findByText('на пн 11.01')).toBeTruthy();
    // «оновлені» шукаємо до сьогодні, а не від майбутньої дати
    expect(f.calls.some((c) => (c.url.searchParams.get('updated_on') ?? '').includes('2027'))).toBe(false);
    await user.click(await screen.findByRole('button', { name: /^На команду/ }));
    await user.click(await screen.findByText('Сторінка звітів'));
    expect((await screen.findByRole('radio', { name: 'пн 11.01' })).getAttribute('aria-checked')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));

    // екран дня: запис є, після «Змінити запис» — та сама дата
    expect(await screen.findByText('1 / 8 год · записів: 1')).toBeTruthy();
    expect(posts(f.calls)).toMatchObject([{ issue_id: 100, spent_on: '2027-01-11', hours: 1 }]);
    await user.click(screen.getByTitle('Змінити запис'));
    expect((await screen.findByRole('radio', { name: 'пн 11.01' })).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === 'пн 11.01 стане 1 / 8')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));

    await user.click(await screen.findByRole('button', { name: 'Назад' }));
    await waitFor(() => expect(day('пн, 11 січ').textContent).toBe('111'));
    expect(screen.getByText('/ 8 год')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('Грудень 2026')).toBeTruthy();
  });

  it('години у відпустці й дві відсутності — головна та, що на цілий день', async () => {
    await open([
      abs({ id: 'h', part: 'hours', start: '09:00', end: '10:00', from: '2026-12-08', to: '2026-12-08' }),
      abs({ from: '2026-12-07', to: '2026-12-08', kind: 'holiday' }),
    ]);
    await waitFor(() => expect(day('вт, 8 груд').textContent).toBe('86.5'));
    expect(day('вт, 8 груд').getAttribute('title')).toBe('Свято · 07.12 – 08.12, Відпустка · 09:00–10:00');
    expect(day('вт, 8 груд').className).toContain('bg-good-bg');
  });

  it('записи не завантажились — помилка, відсутності працюють', async () => {
    let fail = false;
    const { user } = await open([], { 'GET /time_entries.json': () => (fail ? json({}, 500) : json({ time_entries: [], total_count: 0, offset: 0, limit: 100 })) });
    await screen.findByText(/^Залоговано 0/);
    fail = true;
    await user.click(screen.getByRole('button', { name: 'Попередній місяць' }));
    await user.click(screen.getByRole('button', { name: 'Попередній місяць' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    await user.click(day('чт, 1 жовт'));
    expect(day('чт, 1 жовт').textContent).toBe('1');
    expect(screen.getByRole('button', { name: 'Мене не буде' })).toBeTruthy();
  });
});

describe('Календар — порядок завантаження', () => {
  it('відкрито з огляду іншого місяця — той самий місяць, день не вибрано', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    await user.click(await screen.findByRole('button', { name: 'Попередній місяць' }));
    await user.click(screen.getByRole('button', { name: 'Календар' }));
    expect(screen.getByText('Листопад 2026')).toBeTruthy();
    expect(screen.getByText(/^Обери день/)).toBeTruthy();
  });

  it('швидке гортання: запізнілі відповідь і помилка іншого місяця ігноруються', async () => {
    const late = new Map<string, (r: Response) => void>();
    const { user } = await open([], {
      'GET /time_entries.json': ({ url }) => {
        const from = url.searchParams.get('from') as string;
        if (from !== '2026-08-01' && from !== '2026-09-01') return json({ time_entries: [], total_count: 0, offset: 0, limit: 100 });
        return new Promise<Response>((res) => { late.set(from, res); });
      },
    });
    await screen.findByText(/^Залоговано 0/);
    for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: 'Попередній місяць' }));
    expect(screen.getByText('Липень 2026')).toBeTruthy();
    await waitFor(() => expect(late.size).toBe(2));
    late.get('2026-08-01')?.(json({}, 500));
    late.get('2026-09-01')?.(json({ time_entries: [entry('2026-09-01', 8)], total_count: 1, offset: 0, limit: 100 }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(/^Залоговано 0 год/)).toBeTruthy();
  });
});

describe('Календар — вибір кількох днів', () => {
  const pressed = (): string[] => within(screen.getByTestId('calendar')).getAllByRole('button', { pressed: true }).map((b) => b.getAttribute('aria-label')?.split(',')[1]?.trim().split(' ')[0] as string);

  it('Shift: підсвічує від клікнутого до курсора, клік вибирає; масова відпустка з вихідними — один період', async () => {
    const { user } = await open();
    await screen.findByText(/Залоговано 14.5/);
    await user.click(day('чт, 10 груд'));
    await user.keyboard('{Shift>}');
    await user.hover(day('вт, 15 груд'));
    const lit = (): number => screen.getByTestId('calendar').querySelectorAll('.ring-accent-2').length;
    expect(lit()).toBe(5);
    expect(pressed()).toEqual(['10']);
    await user.click(day('вт, 15 груд'));
    await user.keyboard('{/Shift}');
    expect(lit()).toBe(0);
    expect(pressed()).toEqual(['10', '11', '12', '13', '14', '15']);
    expect(screen.getByText('6 днів')).toBeTruthy();
    expect(screen.getByText('10.12 – 15.12')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Прибрати відсутності' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Мене не буде' }));
    expect(screen.queryByLabelText('Перший день')).toBeNull();
    expect(screen.getByText('Норма за ці дні: 32 → 0 год')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('Збережено: Відпустка · 10.12 – 15.12')).toBeTruthy();
    expect(await loadAbsences()).toMatchObject([{ from: '2026-12-10', to: '2026-12-15', part: 'day' }]);

    // знімаємо лише 11-те, «Скасувати» повертає як було
    await user.click(await waitFor(() => day('пт, 11 груд')));
    await user.keyboard('{Control>}');
    await user.click(day('чт, 17 груд'));
    await user.keyboard('{/Control}');
    await user.click(await screen.findByRole('button', { name: 'Прибрати відсутності' }));
    expect(await screen.findByText('Відсутності прибрано: 11.12, 17.12')).toBeTruthy();
    expect((await loadAbsences()).map((a) => [a.from, a.to])).toEqual([['2026-12-10', '2026-12-10'], ['2026-12-12', '2026-12-15']]);
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    await waitFor(async () => expect((await loadAbsences()).map((a) => [a.from, a.to])).toEqual([['2026-12-10', '2026-12-15']]));
  });

  it('Ctrl: по одному, повторний клік знімає; Ctrl+Shift додає діапазон; сума годин', async () => {
    const { user } = await open();
    await screen.findByText(/Залоговано 14.5/);
    await user.click(day('пн, 7 груд'));
    await user.keyboard('{Control>}');
    await user.click(day('вт, 8 груд'));
    expect(screen.getByText('14.5')).toBeTruthy();
    expect(screen.getByText('/ 16 год')).toBeTruthy();
    // сусідні місяці теж рахуються, хоч їх і не гортали
    for (const d of ['пн, 30 лист', 'пт, 1 січ']) await user.click(day(d));
    expect(await screen.findByText('/ 32 год')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('14.5')).toBeTruthy());
    for (const d of ['пн, 30 лист', 'пт, 1 січ']) await user.click(day(d));
    await user.click(day('пн, 14 груд'));
    await user.keyboard('{Shift>}');
    await user.click(day('ср, 16 груд'));
    await user.keyboard('{/Shift}');
    expect(pressed()).toEqual(['7', '8', '14', '15', '16']);
    for (const d of ['пн, 7', 'вт, 8', 'пн, 14', 'вт, 15', 'ср, 16']) await user.click(day(`${d} груд`));
    await user.keyboard('{/Control}');
    expect(screen.getByText(/^Обери день/)).toBeTruthy();
  });

  it('Shift назад і без попереднього кліку; діапазон через межу місяця не гортає', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    await user.click(await screen.findByRole('button', { name: 'Попередній місяць' }));
    await user.click(screen.getByRole('button', { name: 'Календар' }));
    await user.keyboard('{Shift>}');
    await user.click(day('пн, 30 лист')); // ще нічого не клікали — звичайний вибір
    await user.click(day('ср, 2 груд'));
    expect(screen.getByText('Листопад 2026')).toBeTruthy();
    expect(pressed()).toEqual(['30', '1', '2']);
    await user.click(day('чт, 26 лист'));
    await user.keyboard('{/Shift}');
    expect(pressed()).toEqual(['26', '27', '28', '29', '30']);
  });

  it('поки місяць вибраних днів не завантажився — «…» замість суми', async () => {
    const { user } = await open([], {
      'GET /time_entries.json': ({ url }) => (url.searchParams.get('from') === '2026-09-01'
        ? new Promise<Response>(() => undefined)
        : json({ time_entries: [], total_count: 0, offset: 0, limit: 100 })),
    });
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Попередній місяць' }));
    await user.click(day('вт, 1 вер'));
    await user.keyboard('{Shift>}');
    await user.click(day('ср, 2 вер'));
    await user.keyboard('{/Shift}');
    expect(screen.getByText('2 дні')).toBeTruthy();
    expect(screen.getByText('…')).toBeTruthy();
  });

  it('курсор пішов із календаря — підсвітки немає', async () => {
    const { user } = await open();
    await user.keyboard('{Shift>}');
    await user.hover(day('пт, 11 груд'));
    expect(screen.getByTestId('calendar').querySelectorAll('.ring-accent-2')).toHaveLength(2);
    await user.hover(day('пт, 1 січ'));
    expect(screen.getByTestId('calendar').querySelectorAll('.ring-accent-2')).toHaveLength(23);
    await user.unhover(day('пт, 1 січ'));
    await user.keyboard('{/Shift}');
    expect(screen.getByTestId('calendar').querySelectorAll('.ring-accent-2')).toHaveLength(0);
  });

  it('коліщатко: вниз — наступний, вгору — попередній, один рух — один місяць, сторінка не їде', async () => {
    await open();
    const card = screen.getByTestId('calendar');
    const wheel = (init: WheelEventInit): boolean => fireEvent.wheel(card, init);
    // jsdom бере timeStamp події із замороженого Date
    const pause = (): unknown => vi.setSystemTime(Date.now() + WHEEL_PAUSE);
    expect(wheel({ deltaY: 0 })).toBe(false);
    expect(wheel({ deltaY: 100 })).toBe(false); // false — стандартну прокрутку скасовано
    wheel({ deltaY: 100 });
    expect(screen.getByText('Січень 2027')).toBeTruthy();
    pause();
    wheel({ deltaY: -100 });
    expect(screen.getByText('Грудень 2026')).toBeTruthy();
    pause();
    wheel({ deltaX: 100, shiftKey: true });
    expect(screen.getByText('Січень 2027')).toBeTruthy();
  });
});

describe('інші екрани', () => {
  it('огляд: день відпустки в тижні підписаний', async () => {
    const { user } = await open([abs({ from: '2026-12-04', to: '2026-12-04' }), abs({ id: 'b', from: '2026-12-08', to: '2026-12-08', part: 'afternoon' })]);
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect((await screen.findByText('Відпустка')).closest('[title]')?.getAttribute('title')).toBe('Відпустка · цілий день');
  });

  it('налаштування обіду: зберігається, «з» пізніше за «до» — ні', async () => {
    freezeNow(WEDNESDAY);
    await withServer(CONFIGURED, redmineServer().routes);
    renderWithToast(<SettingsPage settings={await loadSettings()} openMeetings={vi.fn()} openTasks={vi.fn()} openWizard={vi.fn()} />);
    const user = userEvent.setup();
    fireEvent.change(screen.getByLabelText('Обід: з'), { target: { value: '15:00' } });
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('Обід: час «з» має бути раніше за «до»')).toBeTruthy();
    expect((await loadSettings()).lunch.from).toBe('13:00');
    fireEvent.change(screen.getByLabelText('Обід: з'), { target: { value: '12:00' } });
    fireEvent.change(screen.getByLabelText('Обід: до'), { target: { value: '12:45' } });
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect((await loadSettings()).lunch).toEqual({ from: '12:00', to: '12:45' }));
  });
});
