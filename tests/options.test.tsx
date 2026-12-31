// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../entrypoints/options/App';
import { connectRedmine } from '../entrypoints/options/connect';
import { cacheGet, cacheSet, loadSettings } from '../lib/storage';
import { fakeBrowser } from './fakeBrowser';
import { json, redmineServer } from './fakeRedmine';
import { CONFIGURED, renderWithToast, withServer } from './dom';
import { fill, openSection } from './optionsDom';

beforeEach(() => { window.location.hash = ''; });

const NEXT = { name: /Перевірити і далі/ };
const SAVE = { name: /Перевірити і зберегти/ };

async function wizard(url: string, key: string) {
  const user = userEvent.setup();
  renderWithToast(<App />);
  await user.type(await screen.findByPlaceholderText('https://redmine.example.com'), url);
  await user.type(screen.getByLabelText('API-ключ'), key);
  await user.click(screen.getByRole('button', NEXT));
  return user;
}

describe('майстер першого запуску', () => {
  it('відмова в дозволі на сайт → помилка, налаштування НЕ зберігаються (SPEC §3)', async () => {
    await withServer(null, redmineServer().routes);
    fakeBrowser.permissions.request.mockResolvedValue(false);
    await wizard('https://r.test/', 'KEY');
    expect((await screen.findByRole('alert')).textContent).toContain('Без дозволу');
    expect(fakeBrowser.permissions.request).toHaveBeenCalledWith({ origins: ['https://r.test/*'] });
    expect((await loadSettings()).url).toBe('');
  });

  it('невірний ключ → «Невірний API-ключ», далі не пускає', async () => {
    await withServer(null, { 'GET /users/current.json': () => new Response('', { status: 401 }) });
    await wizard('https://r.test', 'BAD');
    expect((await screen.findByRole('alert')).textContent).toBe('Невірний API-ключ');
    expect(screen.getByText('Крок 1 з 3')).toBeTruthy();
  });

  it('невалідна адреса — підказка з прикладом, без запиту дозволу', async () => {
    await withServer(null, {});
    await wizard('redmine', 'K');
    expect((await screen.findByRole('alert')).textContent).toContain('Невірна адреса');
    expect(fakeBrowser.permissions.request).not.toHaveBeenCalled();
  });

  it('повний шлях: підключення → графік → нагадування → «Готово»', async () => {
    await withServer(null, redmineServer().routes);
    const user = await wizard('https://r.test/', ' KEY ');
    expect(await screen.findByText('Твій робочий графік')).toBeTruthy();
    expect(await loadSettings()).toMatchObject({ url: 'https://r.test', apiKey: 'KEY', userName: 'Іван Петренко', setupDone: false });
    await fill(user, 'Норма на день', '7.5');
    await user.click(screen.getByRole('button', { name: 'Сб' }));
    await user.click(screen.getByRole('button', { name: 'Далі' }));
    expect(await screen.findByText('Нагадування')).toBeTruthy();
    await user.click(screen.getByRole('switch', { name: 'Увечері, якщо сьогодні менше норми' }));
    await user.click(screen.getByRole('button', { name: 'Готово' }));
    await waitFor(async () => expect((await loadSettings()).setupDone).toBe(true));
    const s = await loadSettings();
    expect(s.normHours).toBe(7.5);
    expect(s.workdays).toEqual([true, true, true, true, true, true, false]);
    expect(s.reminders.evening.enabled).toBe(false);
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'settingsSaved' });
    expect(await screen.findByRole('heading', { name: 'Робочий день' })).toBeTruthy();
  });

  it('без робочих днів далі не пускає', async () => {
    await withServer({ ...CONFIGURED, setupDone: false }, redmineServer().routes);
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.click(await screen.findByRole('button', NEXT));
    await screen.findByText('Твій робочий графік');
    for (const d of ['Пн', 'Вт', 'Ср', 'Чт', 'Пт']) await user.click(screen.getByRole('button', { name: d }));
    await user.click(screen.getByRole('button', { name: 'Далі' }));
    expect((await screen.findByRole('alert')).textContent).toContain('хоча б один робочий день');
  });

  it('Enter у формі = «далі»; «Назад»; час нагадування', async () => {
    await withServer({ ...CONFIGURED, setupDone: false }, redmineServer().routes);
    const user = userEvent.setup();
    renderWithToast(<App />);
    await user.type(await screen.findByLabelText('API-ключ'), '{Enter}');
    expect(await screen.findByText('Крок 2 з 3')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    await user.click(screen.getByRole('button', NEXT));
    await user.click(await screen.findByRole('button', { name: 'Далі' }));
    fireEvent.change(screen.getAllByLabelText('Час')[1] as HTMLElement, { target: { value: '18:45' } });
    await user.click(screen.getByRole('button', { name: 'Готово' }));
    await waitFor(async () => expect((await loadSettings()).reminders.evening.time).toBe('18:45'));
  });

  it('«Пройти ще раз» з налаштувань → «Скасувати» повертає', async () => {
    const { user } = await openSection('connection');
    await user.click(screen.getByRole('button', { name: 'Пройти ще раз' }));
    expect(await screen.findByText('Крок 1 з 3')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(await screen.findByRole('navigation', { name: 'Розділи налаштувань' })).toBeTruthy();
  });
});

describe('connectRedmine', () => {
  it('не http(s) — невірна адреса; порожній ключ — без запиту дозволу', async () => {
    expect(await connectRedmine('ftp://r.test', 'K')).toEqual({ ok: false, error: 'Невірна адреса. Приклад: https://redmine.example.com' });
    expect(await connectRedmine('https://r.test', '  ')).toEqual({ ok: false, error: 'Вкажіть API-ключ' });
    expect(fakeBrowser.permissions.request).not.toHaveBeenCalled();
  });

  it('запит дозволу кинув помилку — текст помилки', async () => {
    fakeBrowser.permissions.request.mockRejectedValueOnce(new Error('Not allowed in this context'));
    expect(await connectRedmine('https://r.test', 'K')).toEqual({ ok: false, error: 'Не вдалося запитати дозвіл: Not allowed in this context' });
  });

  it('без імені й прізвища — логін', async () => {
    await withServer(null, { 'GET /users/current.json': () => json({ user: { id: 1, login: 'ivan', firstname: '', lastname: '' } }) });
    expect(await connectRedmine('https://r.test', 'K')).toEqual({ ok: true, url: 'https://r.test', name: 'ivan' });
  });
});

describe('налаштування — підключення Redmine', () => {
  it('новий ключ: збережено одразу, форма закрита, старий кеш скинуто', async () => {
    const { user } = await openSection('connection');
    expect(screen.getByText('Підключено як Іван Петренко · r.test')).toBeTruthy();
    await cacheSet('entries:probe', 1);
    await user.click(screen.getByRole('button', { name: 'Змінити' }));
    await user.type(screen.getByLabelText('API-ключ'), 'NEWKEY');
    await user.click(screen.getByRole('button', SAVE));
    await waitFor(async () => expect((await loadSettings()).apiKey).toBe('NEWKEY'));
    await waitFor(() => expect(screen.queryByLabelText('API-ключ')).toBeNull());
    expect(await cacheGet('entries:probe', 60_000)).toBeUndefined();
  });

  it('відмова в дозволі — старі дані лишаються; «Скасувати» ховає форму й помилку', async () => {
    fakeBrowser.permissions.request.mockResolvedValue(false);
    const { user } = await openSection('connection');
    await user.click(screen.getByRole('button', { name: 'Змінити' }));
    await fill(user, 'Адреса Redmine', 'https://other.test');
    await user.click(screen.getByRole('button', SAVE));
    expect((await screen.findByRole('alert')).textContent).toContain('Без дозволу');
    expect((await loadSettings()).url).toBe('https://r.test');
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    await user.click(screen.getByRole('button', { name: 'Змінити' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('збій запису — помилка у формі, кнопка доступна', async () => {
    const { user } = await openSection('connection');
    await user.click(screen.getByRole('button', { name: 'Змінити' }));
    await user.type(screen.getByLabelText('API-ключ'), 'NEW');
    fakeBrowser.storage.local.set.mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
    await user.click(screen.getByRole('button', SAVE));
    expect((await screen.findByRole('alert')).textContent).toContain('QUOTA_BYTES');
    expect((screen.getByRole('button', SAVE) as HTMLButtonElement).disabled).toBe(false);
  });

  it('не підключено: форма відкрита одразу, крива адреса показується як є', async () => {
    await openSection('connection', { ...CONFIGURED, url: 'крива', apiKey: '', userName: '' });
    expect(screen.getAllByText('Не підключено')).toHaveLength(2);
    expect(screen.getByText('крива')).toBeTruthy();
    expect(screen.getByLabelText('API-ключ').getAttribute('placeholder')).toBe('API-ключ');
    expect(screen.queryByRole('button', { name: 'Змінити' })).toBeNull();
  });

  it('без адреси — «адресу не вказано»', async () => {
    await openSection('connection', { ...CONFIGURED, url: '', apiKey: '', userName: '' });
    expect(screen.getByText('адресу не вказано')).toBeTruthy();
  });
});
