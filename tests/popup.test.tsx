// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../entrypoints/popup/App';
import { OPEN_FRESH_MS, recentRange } from '../lib/data';
import { cacheGet, cacheSet, loadOkMarks, savePopupTab } from '../lib/storage';
import { saveIntent } from '../lib/intent';
import { fakeBrowser } from './fakeBrowser';
import { entry } from './helpers';
import { issue, redmineServer, type Handler } from './fakeRedmine';
import { CONFIGURED, freezeNow, posts, renderWithToast, withServer } from './dom';

const ISSUES = [
  issue(100, 'Сторінка звітів', [1, 'Bug']), issue(101, 'Імпорт CSV', [1, 'Bug']),
  issue(58451, 'Daily Meetings S103'), issue(58447, 'Internal Planning S103'),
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

describe('popup — свіжі дані при відкритті', () => {
  async function openWithCache(ageMs: number) {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    const f = await withServer(CONFIGURED, redmineServer({ entries: [entry('2026-12-02', 2, { issue: 100 })], issues: ISSUES }).routes);
    // у кеші за сьогодні 0 годин, на сервері — 2
    const { from, to } = recentRange('2026-12-02');
    const at = Date.now() - ageMs;
    await fakeBrowser.storage.local.set({
      [`cache:entries:${from}:${to}`]: { at, data: [] },
      'cache:entries:2026-12-01:2026-12-31': { at, data: [] },
    });
    renderWithToast(<App />);
    await screen.findByText('Грудень 2026');
    return (): number => f.calls.filter((c) => c.url.pathname === '/time_entries.json').length;
  }

  it('кеш старший за хвилину — спершу кеш, потім свіже з Redmine', async () => {
    const calls = await openWithCache(OPEN_FRESH_MS + 1000);
    expect(await screen.findByText('Ще 6 год до норми')).toBeTruthy();
    expect(calls()).toBe(2);
  });

  it('кеш молодший за хвилину — без запитів, дані з кешу', async () => {
    const calls = await openWithCache(30_000);
    expect(await screen.findByText('Ще 8 год до норми')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(calls()).toBe(0);
  });
});

describe('popup — огляд (головне)', () => {
  it('сьогодні великим, спринт і версія в шапці, тижні місяця', async () => {
    await openPopup();
    expect(screen.getByText('/ 8 год сьогодні')).toBeTruthy();
    expect(screen.getByText('Ще 6 год до норми')).toBeTruthy();
    expect(screen.getByText('S103 · 3.9.96')).toBeTruthy();
    expect(screen.getByText('01.12 – 06.12')).toBeTruthy();
    // перший тиждень: 8 з 16 год норми (вт + ср)
    expect(screen.getAllByText((_, el) => el?.textContent === '8 / 16 год' && el.tagName === 'SPAN')).toHaveLength(1);
    // місяць: залоговано / норма до сьогодні · норма за весь грудень (23 робочі дні × 8 = 184)
    const month = screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '8 / 16 · 184 год');
    expect(month.getAttribute('title')).toBe('Залоговано / норма до сьогодні й за дні, залоговані наперед · норма за весь місяць');
    // втрачено: 16 − 8
    expect(screen.getByTitle('Втрачено цього місяця: повна норма до сьогодні й за дні, залоговані наперед, мінус залоговане').textContent).toBe('−8');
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

  it('«Це норм» на сьогодні одним кліком: позначка, повторний клік знімає, «Скасувати» повертає', async () => {
    const { user } = await openPopup();
    const btn = (): HTMLElement => screen.getByRole('button', { name: 'Це норм' });
    expect(btn().getAttribute('aria-pressed')).toBe('false');
    await user.click(btn());
    expect(await screen.findByText('На сьогодні досить')).toBeTruthy();
    expect(await loadOkMarks()).toEqual({ '2026-12-02': { date: '2026-12-02', reason: 'Це норм' } });
    expect(await screen.findByText('Позначено «Це норм» · 02.12')).toBeTruthy();
    expect(btn().getAttribute('aria-pressed')).toBe('true');
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'refreshBadge' });

    await user.click(btn());
    expect(await screen.findByText('Ще 6 год до норми')).toBeTruthy();
    expect(await loadOkMarks()).toEqual({});
    await screen.findByText('Позначку знято · 02.12');
    await user.click(screen.getAllByRole('button', { name: 'Скасувати' }).at(-1) as HTMLElement);
    await waitFor(async () => expect(await loadOkMarks()).toHaveProperty('2026-12-02'));
  });

  it('норму на сьогодні виконано — «Це норм» не потрібне', async () => {
    await openPopup([entry('2026-12-02', 8, { issue: 100 })]);
    expect(screen.getByText('Норму на сьогодні виконано ✓')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Це норм' })).toBeNull();
  });

  it('галочка «Це норм» у рядку дня: лише де не вистачає, екран дня не відкривається', async () => {
    const { user } = await openPopup([entry('2026-12-02', 8, { issue: 100 }), entry('2026-12-01', 6, { issue: 101 })]);
    expect(screen.queryByRole('button', { name: '«Це норм» за ср 02.12' })).toBeNull();
    await user.click(screen.getByRole('button', { name: '«Це норм» за вт 01.12' }));
    await waitFor(async () => expect(await loadOkMarks()).toHaveProperty('2026-12-01'));
    expect(await screen.findByTitle('Зняти позначку «Це норм»')).toBeTruthy();
    expect(screen.getByText('01.12 – 06.12')).toBeTruthy();
  });

  it('залоговане наперед: день видно в тижнях, години й норма — в сумах; «Це норм» на майбутній день не пропонується', async () => {
    const { user } = await openPopup([entry('2026-12-02', 2, { issue: 100 }), entry('2026-12-10', 6, { issue: 100 })]);
    // місяць: 2 + 6 / (вт, ср + чт 10.12) × 8
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '8 / 24 · 184 год')).toBeTruthy();
    expect(screen.getByText('07.12 – 13.12')).toBeTruthy();
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '6 / 8 год')).toBeTruthy();
    // порожні майбутні дні не показуються
    expect(screen.queryByText('ср 09.12')).toBeNull();
    expect(screen.queryByRole('button', { name: '«Це норм» за чт 10.12' })).toBeNull();
    await user.click(screen.getByText('чт 10.12'));
    expect(await screen.findByText('6 / 8 год · записів: 1')).toBeTruthy();
  });

  it('наступний місяць: залоговане наперед видно, з екрана дня «Назад» лишає в тому ж місяці', async () => {
    const { user } = await openPopup([entry('2026-12-02', 2, { issue: 100 }), entry('2027-01-11', 8, { issue: 100 })]);
    await user.click(screen.getByRole('button', { name: 'Наступний місяць' }));
    expect(await screen.findByText('11.01 – 17.01')).toBeTruthy();
    await user.click(screen.getByText('пн 11.01'));
    expect(await screen.findByText('8 / 8 год · записів: 1')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('Січень 2027')).toBeTruthy();
    expect(screen.getByText('11.01 – 17.01')).toBeTruthy();
  });

  it('наступний місяць без записів — лише «Цей місяць ще не почався»', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Наступний місяць' }));
    expect(await screen.findByText('Цей місяць ще не почався')).toBeTruthy();
    expect(screen.queryByText('За цей місяць записів немає')).toBeNull();
  });

  it('«Дозалогувати» з алерту відкриває логування на той день', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Сповіщення' }));
    await user.click(screen.getByRole('button', { name: /Вчора: 6 з 8 год/ }));
    await user.click(screen.getByRole('button', { name: 'Дозалогувати' }));
    expect(await screen.findByText('На що логуємо?')).toBeTruthy();
    expect(screen.getByText('на вт 01.12')).toBeTruthy();
  });

  it('місяці: попередній — Листопад з новим запитом', async () => {
    const { user, f } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Попередній місяць' }));
    expect(await screen.findByText('Листопад 2026')).toBeTruthy();
    expect(f.calls.some((c) => c.url.searchParams.get('from') === '2026-11-01' && c.url.searchParams.get('to') === '2026-11-30')).toBe(true);
  });

  it('«Перезавантажити всі дані» — стирає весь кеш і тягне повз нього; меню «Налаштування»', async () => {
    const { user, f } = await openPopup();
    await cacheSet('activities', []);
    const before = f.calls.length;
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    await user.click(screen.getByRole('menuitem', { name: /Перезавантажити всі дані/ }));
    expect(await screen.findByText('Дані перезавантажено')).toBeTruthy();
    expect(f.calls.length).toBeGreaterThan(before);
    expect(await cacheGet('activities', 1e9)).toBeUndefined();
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    expect(screen.queryByRole('menuitem', { name: /Налаштувати екшени/ })).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: /Налаштування/ }));
    expect(fakeBrowser.runtime.openOptionsPage).toHaveBeenCalled();
  });

  it('шапка: праворуч лише дзвіночок і ⋯; «Загальна статистика» з меню відкриває дашборд', async () => {
    const { user } = await openPopup();
    expect(screen.queryByRole('button', { name: 'Дашборд' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Перезавантажити всі дані' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    await user.click(screen.getByRole('menuitem', { name: /Загальна статистика/ }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://test/dashboard.html' });
  });
});

describe('popup — екран дня', () => {
  it('день із записами → екран дня → запис → «Назад» знову на день → «Назад» на огляд; «Залогувати» з дня — назад на день', async () => {
    const { user } = await openPopup();
    await user.click(screen.getAllByTitle('Переглянути й змінити записи дня')[1] as HTMLElement); // вт 01.12 (нові дні зверху)
    expect(await screen.findByText('6 / 8 год · записів: 1')).toBeTruthy();
    await user.click(await screen.findByText('Імпорт CSV'));
    expect(await screen.findByText('Змінити запис')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('6 / 8 год · записів: 1')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Залогувати' }));
    expect(await screen.findByText('На що логуємо?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('6 / 8 год · записів: 1')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('01.12 – 06.12')).toBeTruthy();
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
    expect(within(found).getByText('Daily Meetings S103')).toBeTruthy();
    expect(within(found).getAllByRole('button', { name: /^(?!Закріпити)/ })).toHaveLength(1);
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

describe('popup — змінити запис', () => {
  it('клік по сегменту дня → «Змінити запис» → зберегти → огляд з новими годинами', async () => {
    const { user, srv } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Змінити запис: 2 год #100' }));
    expect(await screen.findByText('Змінити запис')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Більше' }));
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await screen.findByText('Запис змінено');
    await screen.findByRole('button', { name: 'Змінити запис: 2.25 год #100' });
    expect(srv.entries[0]?.hours).toBe(2.25);
  });
});

describe('popup — відкриття гарячою клавішею / зі сторінки задачі', () => {
  async function openWith(intent: Parameters<typeof saveIntent>[0], routes?: Record<string, Handler>) {
    freezeNow(new Date(2026, 11, 2, 11, 0)); // ср
    await saveIntent(intent);
    const srv = redmineServer({ entries: [entry('2026-12-01', 2, { issue: 100, comments: 'звіт' })], issues: ISSUES });
    const f = await withServer(CONFIGURED, { ...srv.routes, ...routes });
    await savePopupTab('tasks'); // намір важливіший за останню вкладку
    renderWithToast(<App />);
    return f;
  }

  it('«Залогувати» — крок 1', async () => {
    await openWith({ screen: 'pick' });
    expect(await screen.findByText('На що логуємо?')).toBeTruthy();
  });

  it('«Мітинги»', async () => {
    await openWith({ screen: 'meetings' });
    expect(await screen.findByText(/Спринт 103/)).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('AsyncDaily — за попередній робочий день', async () => {
    await openWith({ screen: 'daily' });
    expect(await screen.findByText('за вт 01.12')).toBeTruthy();
  });

  it('AsyncDaily без робочих днів у налаштуваннях — за вчора', async () => {
    freezeNow(new Date(2026, 11, 7, 11, 0)); // пн
    await saveIntent({ screen: 'daily' });
    await withServer({ ...CONFIGURED, workdays: [false, false, false, false, false, false, false] }, redmineServer({ issues: ISSUES }).routes);
    renderWithToast(<App />);
    expect(await screen.findByText('за нд 06.12')).toBeTruthy();
  });

  it('зі сторінки задачі — крок 2 з цією задачею; задачі немає — огляд', async () => {
    await openWith({ screen: 'details', issueId: 101 });
    expect(await screen.findByText('Скільки і що робив?')).toBeTruthy();
    expect(screen.getByText('Імпорт CSV')).toBeTruthy();
  });

  it.each([
    ['задача не знайдена', 999, undefined],
    ['збій Redmine', 100, { 'GET /issues.json': () => new Response('', { status: 500 }) }],
  ] as const)('%s — лишається звичайний екран', async (_name, issueId, routes) => {
    const f = await openWith({ screen: 'details', issueId }, routes);
    await screen.findByText('01.12 – 06.12');
    await waitFor(() => expect(f.calls.some((c) => c.url.searchParams.get('issue_id') === String(issueId))).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('Скільки і що робив?')).toBeNull();
  });

  it('не налаштовано — намір ігнорується', async () => {
    await saveIntent({ screen: 'pick' });
    await withServer(null, {});
    renderWithToast(<App />);
    expect(await screen.findByText('Підключи Redmine')).toBeTruthy();
  });
});

describe('popup — AsyncDaily', () => {
  it('кнопка на дні відкриває екран AsyncDaily за цей день', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'AsyncDaily за вт 01.12' }));
    expect(await screen.findByText('за вт 01.12')).toBeTruthy();
    expect(await screen.findByText('Bug #101: Імпорт CSV - PortX - Redmine')).toBeTruthy();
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
