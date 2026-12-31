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
  await screen.findByText('Цей тиждень');
  // ручні версії відомі одразу — без «стрибка» чипа
  expect(screen.getByText(/^S103/).textContent).toBe('S103 · 3.9.96');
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
    await screen.findByText('Цей тиждень');
    return (): number => f.calls.filter((c) => c.url.pathname === '/time_entries.json').length;
  }

  it('кеш старший за хвилину — спершу кеш, потім свіже з Redmine', async () => {
    const calls = await openWithCache(OPEN_FRESH_MS + 1000);
    expect(await screen.findByText('Ще 6 год')).toBeTruthy();
    expect(calls()).toBe(2);
  });

  it('кеш молодший за хвилину — без запитів, дані з кешу', async () => {
    const calls = await openWithCache(30_000);
    expect(await screen.findByText('Ще 8 год')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(calls()).toBe(0);
  });
});

describe('popup — огляд (головне)', () => {
  it('сьогодні кільцем, спринт і версія, підсумки тижня й місяця', async () => {
    await openPopup();
    expect(screen.getByRole('img', { name: 'Сьогодні залоговано 2 з 8 год' })).toBeTruthy();
    expect(screen.getByText('Ще 6 год')).toBeTruthy();
    expect(screen.getByText('S103 · 3.9.96')).toBeTruthy();
    expect(screen.getByText('день 7 з 10')).toBeTruthy();
    const stat = (name: string): string | null | undefined => within(screen.getByRole('region', { name: 'Сьогодні' })).getByText(name).parentElement?.textContent;
    // тиждень: максимум за вт–пт; місяць — норма за весь грудень (23 робочі дні × 8 = 184)
    expect(stat('Тиждень')).toBe('Тиждень8 / 32');
    expect(stat('Місяць')).toBe('Місяць8 / 184');
    expect(screen.getAllByText((_, el) => el?.textContent === '8 / 32 год' && el.tagName === 'SPAN')).toHaveLength(1);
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

  it('«Це норм» на сьогодні: на «Сьогодні» — «На сьогодні досить», «Скасувати» повертає', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('tab', { name: 'Місяць' }));
    await user.click(await screen.findByRole('button', { name: 'Це норм' }));
    expect(await screen.findByText('Позначено «Це норм» · 02.12')).toBeTruthy();
    expect(await loadOkMarks()).toEqual({ '2026-12-02': { date: '2026-12-02', reason: 'Це норм' } });
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'refreshBadge' });
    await user.click(screen.getByRole('tab', { name: 'Сьогодні' }));
    expect(await screen.findByText('На сьогодні досить')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(await screen.findByText('Ще 6 год')).toBeTruthy();
    expect(await loadOkMarks()).toEqual({});
  });

  it('норму на сьогодні виконано', async () => {
    await openPopup([entry('2026-12-02', 8, { issue: 100 })]);
    expect(screen.getByText('Готово на сьогодні').className).toContain('text-good');
  });

  it('галочка «Це норм» у рядку дня: лише де не вистачає, екран дня не відкривається', async () => {
    const { user } = await openPopup([entry('2026-12-02', 8, { issue: 100 }), entry('2026-12-01', 6, { issue: 101 })]);
    expect(screen.queryByRole('button', { name: '«Це норм» за ср 02.12' })).toBeNull();
    await user.click(screen.getByRole('button', { name: '«Це норм» за вт 01.12' }));
    await waitFor(async () => expect(await loadOkMarks()).toHaveProperty('2026-12-01'));
    expect(await screen.findByTitle('Зняти позначку «Це норм»')).toBeTruthy();
    expect(screen.getByText('Цей тиждень')).toBeTruthy();
  });

  it('залоговане наперед: день видно в тижнях, години й норма — в сумах; «Це норм» на майбутній день не пропонується', async () => {
    const { user } = await openPopup([entry('2026-12-02', 2, { issue: 100 }), entry('2026-12-10', 6, { issue: 100 })]);
    expect(screen.getByText('Місяць', { selector: 'section span' }).parentElement?.textContent).toBe('Місяць8 / 184');
    await user.click(screen.getByRole('button', { name: /^07\.12 – 13\.12/ }));
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '6 / 40 год')).toBeTruthy();
    // порожні майбутні дні не показуються
    expect(screen.queryByText('ср 09.12')).toBeNull();
    expect(screen.queryByRole('button', { name: '«Це норм» за чт 10.12' })).toBeNull();
    await user.click(screen.getByText('чт 10.12'));
    expect(await screen.findByText('6 / 8 год · записів: 1')).toBeTruthy();
  });

  it('«Дозалогувати» з алерту відкриває логування на той день', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Сповіщення' }));
    await user.click(screen.getByRole('button', { name: /Вчора: 6 з 8 год/ }));
    await user.click(screen.getByRole('button', { name: 'Дозалогувати' }));
    expect(await screen.findByText('На що логуємо?')).toBeTruthy();
    expect(screen.getByText('на вт 01.12')).toBeTruthy();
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

  it('остання вкладка «Місяць» відкривається наступного разу; «Назад» з дня — в календар', async () => {
    await savePopupTab('month');
    freezeNow(new Date(2026, 11, 2, 11, 0));
    await withServer(CONFIGURED, redmineServer({ entries: [entry('2026-12-01', 6, { issue: 101 })], issues: ISSUES }).routes);
    const user = userEvent.setup();
    renderWithToast(<App />);
    expect((await screen.findByRole('tab', { name: 'Місяць' })).getAttribute('aria-selected')).toBe('true');
    await user.click(screen.getByRole('button', { name: /^вт, 1 груд/ }));
    await user.click(await screen.findByRole('button', { name: 'Записи · 1' }));
    await user.click(await screen.findByRole('button', { name: 'Назад' }));
    expect(screen.getByRole('tab', { name: 'Місяць' }).getAttribute('aria-selected')).toBe('true');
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
    await user.click(screen.getByRole('button', { name: 'Залогувати на цей день' }));
    expect(await screen.findByText('На що логуємо?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('6 / 8 год · записів: 1')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('Цей тиждень')).toBeTruthy();
  });
});

describe('popup — логування (2 кроки)', () => {
  it('крок 1: «Останні» — те, на що логував сьогодні, з годинами', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Залогувати' }));
    const group = await screen.findByRole('region', { name: 'Останні' });
    expect((await within(group).findByText('сьогодні 2 год')).closest('button')?.textContent).toContain('Сторінка звітів');
  });

  it('пошук за номером', async () => {
    const { user } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Залогувати' }));
    await user.type(await screen.findByLabelText('Пошук задачі'), '#58451');
    // саме в групі «Знайдено» (задача є і в «Останніх» — інакше тест хибно-позитивний)
    const found = await screen.findByRole('region', { name: 'Знайдено' }, { timeout: 2000 });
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
    expect(screen.getByText('8 з 8 год').className).toContain('text-good');
    await user.click(screen.getByRole('button', { name: 'Зберегти 6 год' }));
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
    expect((screen.getByRole('button', { name: 'Зберегти 0 год' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('422 від Redmine — показується текст помилки, екран не закривається', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    const srv = redmineServer({ entries: [entry('2026-12-02', 2, { issue: 100 })], issues: ISSUES });
    await withServer(CONFIGURED, { ...srv.routes, 'POST /time_entries.json': () => new Response(JSON.stringify({ errors: ['Дата закрита'] }), { status: 422 }) });
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.click(await screen.findByRole('button', { name: 'Залогувати' }));
    await user.click(await screen.findByText('Сторінка звітів'));
    await user.click(await screen.findByRole('button', { name: 'Зберегти 1 год' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Дата закрита');
    expect(screen.getByLabelText('Години')).toBeTruthy();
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
    expect(await screen.findByLabelText('Години')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Імпорт CSV' })).toBeTruthy();
  });

  it.each([
    ['задача не знайдена', 999, undefined],
    ['збій Redmine', 100, { 'GET /issues.json': () => new Response('', { status: 500 }) }],
  ] as const)('%s — лишається звичайний екран', async (_name, issueId, routes) => {
    const f = await openWith({ screen: 'details', issueId }, routes);
    await screen.findByText('Цей тиждень');
    await waitFor(() => expect(f.calls.some((c) => c.url.searchParams.get('issue_id') === String(issueId))).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByLabelText('Години')).toBeNull();
  });

  it('не налаштовано — намір ігнорується', async () => {
    await saveIntent({ screen: 'pick' });
    await withServer(null, {});
    renderWithToast(<App />);
    expect(await screen.findByText('Підключи Redmine')).toBeTruthy();
  });
});

describe('popup — AsyncDaily', () => {
  it('з екрана дня — за цей день, «Назад» повертає на день; з меню — за попередній робочий', async () => {
    const { user } = await openPopup();
    await user.click(screen.getAllByTitle('Переглянути й змінити записи дня')[1] as HTMLElement);
    await user.click(await screen.findByRole('button', { name: /^AsyncDaily/ }));
    expect(await screen.findByText('за вт 01.12')).toBeTruthy();
    expect(await screen.findByText('Bug #101: Імпорт CSV - PortX - Redmine')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('6 / 8 год · записів: 1')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    await user.click(screen.getByRole('menuitem', { name: 'AsyncDaily за вт 01.12' }));
    expect(await screen.findByText('за вт 01.12')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('Цей тиждень')).toBeTruthy();
  });
});

describe('popup — мітинги', () => {
  it('шаблон з годинами і коментарем — 1 клік, тост «Скасувати»', async () => {
    const { user, f } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Мітинги' }));
    expect(await screen.findByText(/Спринт 103 · день 7 з 10/)).toBeTruthy();
    const row = (await screen.findByText('Дейлі')).closest('[data-testid]') as HTMLElement;
    const btn = within(row).getByRole('button', { name: 'Дейлі: залогувати 0.5 год' });
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    await user.click(btn);
    await screen.findByText('Дейлі: 0.5 год залоговано');
    expect(posts(f.calls)).toEqual([expect.objectContaining({ issue_id: 58451, hours: 0.5, comments: 'Daily', spent_on: '2026-12-02' })]);
  });

  it('без годин — питає лише години', async () => {
    const { user, f } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Мітинги' }));
    const row = (await screen.findByText('Планування')).closest('[data-testid]') as HTMLElement;
    const btn = within(row).getByRole('button', { name: 'Скільки годин?' });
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
    const row = (await screen.findByText('Повітряна тривога')).closest('[data-testid]') as HTMLElement;
    const btn = within(row).getByRole('button', { name: 'З якої до якої?' });
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    await user.click(btn);
    await user.type(within(row).getByLabelText('З'), '10:15');
    await user.type(within(row).getByLabelText('До'), '11:00');
    await user.click(within(row).getByRole('button', { name: 'Залогувати 0.75 год' }));
    await waitFor(() => expect(posts(f.calls)).toEqual([expect.objectContaining({ issue_id: 58460, hours: 0.75, comments: 'Повітряна тривога' })]));
  });

  it('«Швидко залогувати»: мітинг одним кліком просто з «Сьогодні»; остання задача — крок 2', async () => {
    const { user, f } = await openPopup();
    const quick = await screen.findByRole('region', { name: 'Швидко залогувати' });
    await user.click(await within(quick).findByTitle('#100 Сторінка звітів'));
    expect(await screen.findByLabelText('Години')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    await user.click(await screen.findByRole('button', { name: 'Назад' }));
    await user.click(await screen.findByTitle('Залогувати 0.5 год на #58451 Daily Meetings S103'));
    await screen.findByText('Дейлі: 0.5 год залоговано');
    expect(posts(f.calls)).toEqual([expect.objectContaining({ issue_id: 58451, hours: 0.5, comments: 'Daily', spent_on: '2026-12-02' })]);
    // уже залоговане зі швидких зникає
    await waitFor(() => expect(screen.queryByTitle(/на #58451/)).toBeNull());
    expect(await screen.findByText('Ще 5.5 год')).toBeTruthy();
  });

  it('мітинг за вчора: перемикач дня в шапці, запис — на вчорашню дату', async () => {
    const { user, f } = await openPopup();
    await user.click(screen.getByRole('button', { name: 'Мітинги' }));
    await user.click(await screen.findByRole('radio', { name: 'Вчора' }));
    expect(await screen.findByText('Спринт 103 · день 6 з 10')).toBeTruthy();
    const btn = await screen.findByRole('button', { name: 'Дейлі: залогувати 0.5 год' });
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    await user.click(btn);
    await waitFor(() => expect(posts(f.calls)).toEqual([expect.objectContaining({ issue_id: 58451, spent_on: '2026-12-01' })]));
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
    const row = (await screen.findByText('Дейлі')).closest('[data-testid]') as HTMLElement;
    await waitFor(() => expect(within(row).getByTitle('Уже залоговано').textContent).toBe('0.5'));
    expect(screen.getByRole('region', { name: 'Уже залоговано' }).contains(row)).toBe(true);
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

  it('з екрана дня: копіює саме цей день, «Назад» і після копіювання — екран дня', async () => {
    const { user, f } = await openPopup();
    const open = async (): Promise<void> => user.click(await screen.findByRole('button', { name: /^Скопіювати в інший день/ }));
    await user.click(screen.getAllByTitle('Переглянути й змінити записи дня')[0] as HTMLElement);
    await open();
    expect(await screen.findByText('з ср 02.12')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('Сьогодні, ср 02.12')).toBeTruthy();
    await open();
    await user.click(await screen.findByRole('button', { name: 'Скопіювати 1' }));
    expect(await screen.findByText('Вчора, вт 01.12')).toBeTruthy();
    expect(posts(f.calls)).toEqual([expect.objectContaining({ issue_id: 100, hours: 2, spent_on: '2026-12-01' })]);
  });

  it('попередження, якщо буде більше норми', async () => {
    const { user } = await openPopup([entry('2026-12-02', 5, { issue: 100 }), entry('2026-12-01', 6, { issue: 101 })]);
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    await user.click(screen.getByRole('menuitem', { name: /Скопіювати вчорашній день/ }));
    expect(await screen.findByText('Буде 11 год — більше норми 8')).toBeTruthy();
  });
});
