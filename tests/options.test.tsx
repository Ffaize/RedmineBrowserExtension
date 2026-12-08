// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../entrypoints/options/App';
import { DEFAULT_SETTINGS } from '../lib/settings';
import { loadSettings, setOkMark, loadOkMarks } from '../lib/storage';
import { fakeBrowser } from './fakeBrowser';
import { issue, redmineServer } from './fakeRedmine';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';

describe('майстер першого запуску', () => {
  it('відмова в дозволі на сайт → помилка, налаштування НЕ зберігаються (SPEC §3)', async () => {
    await withServer(null, redmineServer().routes);
    fakeBrowser.permissions.request.mockResolvedValue(false);
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.type(await screen.findByPlaceholderText('https://redmine.example.com'), 'https://r.test/');
    await user.type(screen.getByLabelText('API-ключ'), 'KEY');
    await user.click(screen.getByRole('button', { name: /Перевірити і далі/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Без дозволу');
    expect(fakeBrowser.permissions.request).toHaveBeenCalledWith({ origins: ['https://r.test/*'] });
    expect((await loadSettings()).url).toBe('');
  });

  it('невірний ключ → «Невірний API-ключ», далі не пускає', async () => {
    await withServer(null, { 'GET /users/current.json': () => new Response('', { status: 401 }) });
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.type(await screen.findByPlaceholderText('https://redmine.example.com'), 'https://r.test');
    await user.type(screen.getByLabelText('API-ключ'), 'BAD');
    await user.click(screen.getByRole('button', { name: /Перевірити і далі/ }));
    expect((await screen.findByRole('alert')).textContent).toBe('Невірний API-ключ');
    expect(screen.getByText('Крок 1 з 3')).toBeTruthy();
  });

  it('невалідна адреса — підказка з прикладом, без запиту дозволу', async () => {
    await withServer(null, {});
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.type(await screen.findByPlaceholderText('https://redmine.example.com'), 'redmine');
    await user.type(screen.getByLabelText('API-ключ'), 'K');
    await user.click(screen.getByRole('button', { name: /Перевірити і далі/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Невірна адреса');
    expect(fakeBrowser.permissions.request).not.toHaveBeenCalled();
  });

  it('повний шлях: підключення → графік → нагадування → «Готово»', async () => {
    await withServer(null, redmineServer().routes);
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.type(await screen.findByPlaceholderText('https://redmine.example.com'), 'https://r.test/');
    await user.type(screen.getByLabelText('API-ключ'), ' KEY ');
    await user.click(screen.getByRole('button', { name: /Перевірити і далі/ }));
    expect(await screen.findByText('Твій робочий графік')).toBeTruthy();
    expect(await loadSettings()).toMatchObject({ url: 'https://r.test', apiKey: 'KEY', userName: 'Іван Петренко', setupDone: false });

    const norm = screen.getByLabelText('Норма на день');
    await user.clear(norm);
    await user.type(norm, '7.5');
    await user.click(screen.getByRole('button', { name: 'Сб' }));
    await user.click(screen.getByRole('button', { name: 'Далі' }));
    expect(await screen.findByText('Нагадування')).toBeTruthy();
    await user.click(screen.getByRole('switch', { name: 'Ввечері, якщо сьогодні менше норми' }));
    await user.click(screen.getByRole('button', { name: 'Готово' }));

    await waitFor(async () => expect((await loadSettings()).setupDone).toBe(true));
    const s = await loadSettings();
    expect(s.normHours).toBe(7.5);
    expect(s.workdays).toEqual([true, true, true, true, true, true, false]);
    expect(s.reminders.evening.enabled).toBe(false);
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'settingsSaved' });
  });

  it('без робочих днів далі не пускає', async () => {
    await withServer({ ...CONFIGURED, setupDone: false }, redmineServer().routes);
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.click(await screen.findByRole('button', { name: /Перевірити і далі/ }));
    await screen.findByText('Твій робочий графік');
    for (const d of ['Пн', 'Вт', 'Ср', 'Чт', 'Пт']) await user.click(screen.getByRole('button', { name: d }));
    await user.click(screen.getByRole('button', { name: 'Далі' }));
    expect((await screen.findByRole('alert')).textContent).toContain('хоча б один робочий день');
  });
});

describe('сторінка налаштувань', () => {
  it('основні відкриті, розширені згорнуті з підсумком', async () => {
    await withServer(CONFIGURED, redmineServer().routes);
    renderWithToast(<App />);
    expect(await screen.findByText('Підключено як Іван Петренко')).toBeTruthy();
    expect(screen.getByText('r.test')).toBeTruthy();
    expect(screen.getByText('макс. 4 год за запис · 2 дні назад · місяць закривається 1-го о 12:00')).toBeTruthy();
    expect(screen.queryByLabelText('Максимум за запис')).toBeNull();
  });

  it('зміна норми → «Є незбережені зміни» → Зберегти → збережено і повідомлено background', async () => {
    await withServer(CONFIGURED, redmineServer().routes);
    const user = userEvent.setup();
    renderWithToast(<App />);
    const norm = await screen.findByLabelText('Норма на день');
    await user.clear(norm);
    await user.type(norm, '6');
    expect(screen.getByText('Є незбережені зміни')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect((await loadSettings()).normHours).toBe(6));
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'settingsSaved' });
    expect(await screen.findByText('Усі зміни збережено')).toBeTruthy();
  });

  it('правила логування редагуються і зберігаються', async () => {
    await withServer(CONFIGURED, redmineServer().routes);
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.click(await screen.findByText('Правила логування'));
    const max = screen.getByLabelText('Максимум за запис');
    await user.clear(max);
    await user.type(max, '3');
    await user.selectOptions(screen.getByLabelText('Як рахувати'), 'workdays');
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect((await loadSettings()).rules).toMatchObject({ maxPerEntry: 3, backMode: 'workdays' }));
  });

  it('«Скасувати» повертає збережені значення', async () => {
    await withServer(CONFIGURED, redmineServer().routes);
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.click(await screen.findByRole('button', { name: 'Сб' }));
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(screen.getByRole('button', { name: 'Сб' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('Усі зміни збережено')).toBeTruthy();
  });

  it('позначки «Це норм» — список і «Зняти»', async () => {
    await withServer(CONFIGURED, redmineServer().routes);
    await setOkMark('2026-11-20', 'Неповний день');
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.click(await screen.findByText('Позначки «Це норм»'));
    expect(screen.getByText('20.11.2026 — Неповний день')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Зняти/ }));
    await waitFor(async () => expect(await loadOkMarks()).toEqual({}));
  });

  it('зміна підключення з відмовою в дозволі — старі дані лишаються', async () => {
    await withServer(CONFIGURED, redmineServer().routes);
    fakeBrowser.permissions.request.mockResolvedValue(false);
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.click(await screen.findByRole('button', { name: 'Змінити' }));
    const url = screen.getByLabelText('Адреса Redmine');
    await user.clear(url);
    await user.type(url, 'https://other.test');
    await user.click(screen.getByRole('button', { name: /Перевірити і зберегти/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Без дозволу');
    expect((await loadSettings()).url).toBe('https://r.test');
  });

  it('експорт JSON — без API-ключа за замовчуванням', async () => {
    await withServer(CONFIGURED, redmineServer().routes);
    const user = userEvent.setup();
    let blob: Blob | null = null;
    URL.createObjectURL = (b: Blob) => { blob = b; return 'blob:x'; };
    renderWithToast(<App />);
    await user.click(await screen.findByText('Дані'));
    await user.click(screen.getByRole('button', { name: 'Експорт' }));
    const text = await (blob as unknown as Blob).text();
    expect(JSON.parse(text).settings.apiKey).toBe('');
  });
});

describe('спринти і шаблони мітингів', () => {
  it('поточний спринт, версія, реліз і теги шаблонів', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    await withServer(CONFIGURED, redmineServer({ issues: [issue(58451, 'Internal Meetings S103')] }).routes);
    window.location.hash = 'meetings';
    renderWithToast(<App />);
    expect(await screen.findByText('Спринти і шаблони мітингів')).toBeTruthy();
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === 'Зараз: Спринт 103 · 24.11 – 07.12 · версія 3.9.96')).toBeTruthy();
    expect(screen.getAllByText('реліз 22.12').length).toBeGreaterThan(0);
    const row = (name: string): HTMLElement => screen.getAllByText(name).map((e) => e.closest('button')).find(Boolean) as HTMLElement;
    expect(within(row('Дейлі')).getByText('1 клік')).toBeTruthy();
    expect(within(row('Планування')).getByText('спитає години')).toBeTruthy();
    expect(within(row('Інтро до наступного спринту')).getByText('спитає коментар')).toBeTruthy();
    expect(within(row('Повітряна тривога')).getByText('спитає час')).toBeTruthy();
    window.location.hash = '';
  });

  it('редагування шаблону: години для «Планування» → «1 клік» і збереження', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    await withServer(CONFIGURED, redmineServer({ issues: [issue(58447, 'Internal Planning S103')] }).routes);
    window.location.hash = 'meetings';
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.click(await screen.findByText('Планування'));
    expect(await screen.findByText('#58447 ✓', {}, { timeout: 2000 })).toBeTruthy();
    await user.type(screen.getByLabelText('Години'), '1');
    expect(within(screen.getByText('Планування', { selector: 'div.font-semibold' }).closest('button') as HTMLElement).getByText('1 клік')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect((await loadSettings()).quickTasks.find((t) => t.id === 'planning')?.hours).toBe(1));
    window.location.hash = '';
  });

  it('зміна опорного спринту змінює поточний', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    await withServer(CONFIGURED, redmineServer().routes);
    window.location.hash = 'meetings';
    const user = userEvent.setup();
    renderWithToast(<App />);
    const n = await screen.findByLabelText('Номер опорного спринту');
    await user.clear(n);
    await user.type(n, '200');
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && (el.textContent ?? '').startsWith('Зараз: Спринт 201'))).toBeTruthy();
    window.location.hash = '';
  });

  it('видалення шаблону і «Стандартні»', async () => {
    await withServer(CONFIGURED, redmineServer().routes);
    window.location.hash = 'meetings';
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.click(await screen.findByText('Демо'));
    await user.click(screen.getByRole('button', { name: /Видалити/ }));
    expect(screen.queryByText('Демо')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Стандартні' }));
    expect(screen.getByText('Демо')).toBeTruthy();
    expect(DEFAULT_SETTINGS.quickTasks).toHaveLength(6);
    window.location.hash = '';
  });
});
