// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../entrypoints/popup/App';
import { loadOkMarks } from '../lib/storage';
import { fakeBrowser } from './fakeBrowser';
import { entry } from './helpers';
import { issue, redmineServer } from './fakeRedmine';
import { CONFIGURED, freezeNow, posts, renderWithToast, withServer } from './dom';

const ISSUES = [
  issue(100, 'Сторінка звітів', [1, 'Bug']), issue(101, 'Імпорт CSV', [1, 'Bug']),
  issue(58451, 'Internal Meetings S103'), issue(58447, 'Internal Planning S103'),
  issue(58460, 'Air raid alert S103', [7, 'Operational Activity']),
];

async function openPopup(entries = [entry('2026-12-02', 2, { issue: 100, comments: 'звіт' }), entry('2026-12-01', 6, { issue: 101 })]) {
  freezeNow(new Date(2026, 11, 2, 11, 0)); // ср 02.12.2026
  const srv = redmineServer({ entries, issues: ISSUES });
  const f = await withServer(CONFIGURED, srv.routes);
  const user = userEvent.setup();
  renderWithToast(<App />);
  await screen.findByText('Грудень 2026');
  // ручні версії відомі одразу — без «стрибка» чипа
  expect(screen.getByText(/^S103/).textContent).toBe('S103 · 3.9.96');
  await screen.findByText('01.12 – 06.12');
  return { srv, f, user };
}

describe('popup — стани', () => {
  it('не налаштовано → «Підключи Redmine» і кнопка в налаштування', async () => {
    await withServer(null, {});
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.click(await screen.findByRole('button', { name: 'Налаштувати' }));
    expect(screen.getByText('Підключи Redmine')).toBeTruthy();
    expect(fakeBrowser.runtime.openOptionsPage).toHaveBeenCalled();
  });

  it('401 → «Невірний API-ключ» і підказка, де взяти ключ', async () => {
    await withServer(CONFIGURED, { 'GET /time_entries.json': () => new Response('', { status: 401 }) });
    renderWithToast(<App />);
    expect(await screen.findByText('Невірний API-ключ')).toBeTruthy();
    expect(screen.getByText(/Ключ доступу до API/)).toBeTruthy();
  });

  it('403 → підказка про REST API для адміністратора', async () => {
    await withServer(CONFIGURED, { 'GET /time_entries.json': () => new Response('', { status: 403 }) });
    renderWithToast(<App />);
    expect(await screen.findByText(/REST API вимкнено/)).toBeTruthy();
    expect(screen.getByText(/Адміністрування → Налаштування → API/)).toBeTruthy();
  });
});

describe('popup — огляд (головне)', () => {
  it('сьогодні великим, спринт і версія в шапці, тижні місяця', async () => {
    await openPopup();
    expect(screen.getByText('/ 8 год сьогодні')).toBeTruthy();
    expect(screen.getByText('Ще 6 год до норми')).toBeTruthy();
    expect(screen.getByText('S103 · 3.9.96')).toBeTruthy();
    expect(screen.getByText('01.12 – 06.12')).toBeTruthy();
    // місяць і перший тиждень: 8 з 16 год норми (вт + ср)
    expect(screen.getAllByText((_, el) => el?.textContent === '8 / 16 год' && el.tagName === 'SPAN')).toHaveLength(2);
  });

  it('алерт у дзвіночку: «Вчора: 6 з 8 год · можна до чт, 3 груд.»', async () => {
    const { user } = await openPopup();
    expect(screen.queryByText('Вчора: 6 з 8 год')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Сповіщення' }));
    expect(screen.getByText('Вчора: 6 з 8 год')).toBeTruthy();
    expect(screen.getByText(/можна до чт, 3 груд\./)).toBeTruthy();
  });

  it('«Це норм» → причина → день позначено; «Скасувати» знімає позначку', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Сповіщення' }));
    await user.click(screen.getByRole('button', { name: /Вчора: 6 з 8 год/ }));
    await user.click(screen.getByRole('button', { name: 'Відгул' }));
    await waitFor(async () => expect(await loadOkMarks()).toHaveProperty('2026-12-01'));
    await waitFor(() => expect(screen.queryByText('Вчора: 6 з 8 год')).toBeNull());
    expect(screen.getByText('Усе залоговано')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    await waitFor(async () => expect(await loadOkMarks()).toEqual({}));
  });

  it('«Дозалогувати» з алерту відкриває логування на той день', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Сповіщення' }));
    await user.click(screen.getByRole('button', { name: /Вчора: 6 з 8 год/ }));
    await user.click(screen.getByRole('button', { name: 'Дозалогувати' }));
    expect(await screen.findByText('На що логуємо?')).toBeTruthy();
    expect(screen.getByText('на вт 01.12')).toBeTruthy();
  });

  it('місяці: наступний недоступний, попередній — Листопад з новим запитом', async () => {
    const { user, f } = await openPopup();
    expect((screen.getByRole('button', { name: 'Наступний місяць' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Попередній місяць' }));
    expect(await screen.findByText('Листопад 2026')).toBeTruthy();
    expect(f.calls.some((c) => c.url.searchParams.get('from') === '2026-11-01' && c.url.searchParams.get('to') === '2026-11-30')).toBe(true);
  });

  it('меню ⋯: «Оновити дані» — повз кеш; «Налаштування»', async () => {
    const { user, f } = await openPopup();
    const before = f.calls.length;
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    await user.click(screen.getByRole('menuitem', { name: /Оновити дані/ }));
    await waitFor(() => expect(f.calls.length).toBeGreaterThan(before));
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    await user.click(screen.getByRole('menuitem', { name: /Налаштування/ }));
    expect(fakeBrowser.runtime.openOptionsPage).toHaveBeenCalled();
  });

  it('іконка дашборду відкриває вкладку дашборду', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Дашборд' }));
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://test/dashboard.html' });
  });
});

describe('popup — логування (2 кроки)', () => {
  it('крок 1: «Вже логував сьогодні» з годинами', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Залогувати' }));
    const group = (await screen.findByText('Вже логував сьогодні')).parentElement as HTMLElement;
    expect(within(group).getByText('Сторінка звітів')).toBeTruthy();
    expect(within(group).getByText('2 год')).toBeTruthy();
  });

  it('пошук за номером', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Залогувати' }));
    await user.type(await screen.findByLabelText('Пошук задачі'), '#58451');
    // саме в групі «Знайдено» (задача є і в «Оновлені сьогодні» — інакше тест хибно-позитивний)
    const found = (await screen.findByText('Знайдено', {}, { timeout: 2000 })).parentElement as HTMLElement;
    expect(within(found).getByText('Internal Meetings S103')).toBeTruthy();
    expect(within(found).getAllByRole('button')).toHaveLength(1);
  });

  it('6 год → «збережу як 4 + 2», два записи, тост з «Скасувати», яке видаляє обидва', async () => {
    const { user, f, srv } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Залогувати' }));
    await user.click(await screen.findByText('Сторінка звітів'));
    const hours = await screen.findByLabelText('Години');
    await user.clear(hours);
    await user.type(hours, '6');
    expect(screen.getByText(/збережу як 4 \+ 2/)).toBeTruthy();
    await user.type(screen.getByPlaceholderText('Коротко про роботу'), 'Верстка');
    expect(screen.getByText('8')).toBeTruthy(); // «Сьогодні стане 8 / 8»
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await screen.findByText('Залоговано 6 год на #100');
    expect(posts(f.calls)).toEqual([
      expect.objectContaining({ issue_id: 100, spent_on: '2026-12-02', hours: 4, comments: 'Верстка', activity_id: 9 }),
      expect.objectContaining({ issue_id: 100, spent_on: '2026-12-02', hours: 2, comments: 'Верстка' }),
    ]);
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'entriesChanged' });
    const count = srv.entries.length;
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    await waitFor(() => expect(srv.entries.length).toBe(count - 2));
  });

  it('дати лише відкриті (сьогодні і вчора), «−/+» з кроком 0.25', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Залогувати' }));
    await user.click(await screen.findByText('Сторінка звітів'));
    const dates = within(await screen.findByRole('radiogroup', { name: 'Дата' })).getAllByRole('radio').map((b) => b.textContent);
    expect(dates).toEqual(['Сьогодні', 'Вчора']);
    const hours = screen.getByLabelText('Години') as HTMLInputElement;
    await user.click(screen.getByRole('button', { name: 'Більше' }));
    expect(hours.value).toBe('1.25');
    await user.click(screen.getByRole('button', { name: 'Менше' }));
    await user.click(screen.getByRole('button', { name: 'Менше' }));
    expect(hours.value).toBe('0.75');
  });

  it('0 год — зберегти не можна; години не стають від’ємними', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Залогувати' }));
    await user.click(await screen.findByText('Сторінка звітів'));
    for (let i = 0; i < 6; i++) await user.click(screen.getByRole('button', { name: 'Менше' }));
    expect((screen.getByLabelText('Години') as HTMLInputElement).value).toBe('0');
    expect((screen.getByRole('button', { name: 'Зберегти' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('422 від Redmine — показується текст помилки, екран не закривається', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    const srv = redmineServer({ entries: [entry('2026-12-02', 2, { issue: 100 })], issues: ISSUES });
    await withServer(CONFIGURED, { ...srv.routes, 'POST /time_entries.json': () => new Response(JSON.stringify({ errors: ['Дата закрита'] }), { status: 422 }) });
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.click(await screen.findByRole('button', { name: 'Залогувати' }));
    await user.click(await screen.findByText('Сторінка звітів'));
    await user.click(await screen.findByRole('button', { name: 'Зберегти' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Дата закрита');
    expect(screen.getByText('Скільки і що робив?')).toBeTruthy();
  });
});

describe('popup — мітинги', () => {
  it('шаблон з годинами і коментарем — 1 клік, тост «Скасувати»', async () => {
    const { user, f } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Мітинги' }));
    expect(await screen.findByText(/Спринт 103 · день 7 з 10/)).toBeTruthy();
    const row = (await screen.findByText('Дейлі')).closest('div.border-t') as HTMLElement;
    const btn = within(row).getByRole('button', { name: 'Залогувати' });
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    await user.click(btn);
    await screen.findByText('Дейлі: 0.5 год залоговано');
    expect(posts(f.calls)).toEqual([expect.objectContaining({ issue_id: 58451, hours: 0.5, comments: 'Daily', spent_on: '2026-12-02' })]);
  });

  it('без годин — питає лише години', async () => {
    const { user, f } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Мітинги' }));
    const row = (await screen.findByText('Планування')).closest('div.border-t') as HTMLElement;
    const btn = within(row).getByRole('button', { name: 'Залогувати…' });
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    await user.click(btn);
    expect(within(row).queryByPlaceholderText('Коментар')).toBeNull();
    await user.click(within(row).getByRole('button', { name: '1.5' }));
    await user.click(within(row).getByRole('button', { name: 'Залогувати 1.5 год' }));
    await waitFor(() => expect(posts(f.calls)).toEqual([expect.objectContaining({ issue_id: 58447, hours: 1.5, comments: 'Sprint planning' })]));
  });

  it('повітряна тривога — питає «з–до» і рахує години', async () => {
    const { user, f } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Мітинги' }));
    const row = (await screen.findByText('Повітряна тривога')).closest('div.border-t') as HTMLElement;
    const btn = within(row).getByRole('button', { name: 'Залогувати…' });
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    await user.click(btn);
    await user.type(within(row).getByLabelText('З'), '10:15');
    await user.type(within(row).getByLabelText('До'), '11:00');
    expect(within(row).getByText('= 0.75 год')).toBeTruthy();
    await user.click(within(row).getByRole('button', { name: 'Залогувати 0.75 год' }));
    await waitFor(() => expect(posts(f.calls)).toEqual([expect.objectContaining({ issue_id: 58460, hours: 0.75, comments: 'Повітряна тривога' })]));
  });

  it('задач, яких ще немає в Redmine, — тихий рядок унизу', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Мітинги' }));
    expect(await screen.findByText(/Ще немає задач:.*Демо \(Internal Demo S103\)/)).toBeTruthy();
    expect(screen.getByText(/Інтро до наступного спринту \(Introduction to Sprint 104\)/)).toBeTruthy();
  });

  it('якщо вже логував — «✓ 0.5»', async () => {
    const { user } = await openPopup([entry('2026-12-02', 0.5, { issue: 58451 })]);
    await user.click(screen.getByRole('button', { name: 'Мітинги' }));
    const row = (await screen.findByText('Дейлі')).closest('div.border-t') as HTMLElement;
    await waitFor(() => expect(within(row).getByText('0.5')).toBeTruthy());
  });
});

describe('popup — копіювати день', () => {
  it('копіює вибрані записи вчорашнього дня на сьогодні', async () => {
    const { user, f } = await openPopup([
      entry('2026-12-01', 4, { issue: 100, comments: 'a', activity: [10, 'Testing'] }),
      entry('2026-12-01', 2, { issue: 101, comments: 'b' }),
    ]);
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    await user.click(screen.getByRole('menuitem', { name: /Скопіювати вчорашній день/ }));
    expect(await screen.findByText('з вт 01.12')).toBeTruthy();
    const boxes = screen.getAllByRole('checkbox');
    await user.click(boxes[1] as HTMLElement);
    await user.click(screen.getByRole('button', { name: /Скопіювати 1/ }));
    await waitFor(() => expect(posts(f.calls)).toEqual([
      expect.objectContaining({ issue_id: 100, hours: 4, comments: 'a', activity_id: 10, spent_on: '2026-12-02' }),
    ]));
  });

  it('попередження, якщо буде більше норми', async () => {
    const { user } = await openPopup([entry('2026-12-02', 5, { issue: 100 }), entry('2026-12-01', 6, { issue: 101 })]);
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    await user.click(screen.getByRole('menuitem', { name: /Скопіювати вчорашній день/ }));
    expect(await screen.findByText('Буде 11 год — більше норми 8')).toBeTruthy();
  });
});
