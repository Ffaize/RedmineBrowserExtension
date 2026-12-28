// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SettingsPage from '../entrypoints/options/SettingsPage';
import App from '../entrypoints/popup/App';
import type { Absence } from '../lib/absences';
import { loadAbsences, loadSettings, saveAbsence, setOkMark } from '../lib/storage';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';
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

  it('місяці: майбутній без запиту, сусідні дні, повернення на сьогодні', async () => {
    const { user, f } = await open();
    await screen.findByText(/Залоговано 14.5/);
    const before = f.calls.length;
    await user.click(screen.getByRole('button', { name: 'Наступний місяць' }));
    expect(screen.getByText('Січень 2027')).toBeTruthy();
    expect(await screen.findByText(/^Залоговано 0 год/)).toBeTruthy();
    expect(screen.getByText(/^Обери день/)).toBeTruthy();
    expect(f.calls.length).toBe(before);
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
