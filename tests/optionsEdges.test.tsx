// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../entrypoints/options/App';
import { connectRedmine } from '../entrypoints/options/connect';
import type { Settings } from '../lib/settings';
import { loadSettings, saveSettings, setOkMark } from '../lib/storage';
import { fakeBrowser } from './fakeBrowser';
import { json, redmineServer, type Handler } from './fakeRedmine';
import { CONFIGURED, renderWithToast, withServer } from './dom';

beforeEach(() => {
  window.location.hash = '';
});

async function open(settings: Settings = CONFIGURED, extra: Record<string, Handler> = {}) {
  const f = await withServer(settings, { ...redmineServer().routes, ...extra });
  const user = userEvent.setup();
  renderWithToast(<App />);
  await screen.findByText('Налаштування');
  return { f, user };
}

async function setNumber(user: ReturnType<typeof userEvent.setup>, label: string, value: string): Promise<void> {
  const el = screen.getByLabelText(label);
  await user.clear(el);
  await user.type(el, value);
}

describe('connectRedmine', () => {
  it('не http(s) — невірна адреса', async () => {
    expect(await connectRedmine('ftp://r.test', 'K')).toEqual({ ok: false, error: 'Невірна адреса. Приклад: https://redmine.example.com' });
  });

  it('порожній ключ — «Вкажіть API-ключ», без запиту дозволу', async () => {
    expect(await connectRedmine('https://r.test', '  ')).toEqual({ ok: false, error: 'Вкажіть API-ключ' });
    expect(fakeBrowser.permissions.request).not.toHaveBeenCalled();
  });

  it('запит дозволу кинув помилку — текст помилки', async () => {
    fakeBrowser.permissions.request.mockRejectedValueOnce(new Error('Not allowed in this context'));
    const r = await connectRedmine('https://r.test', 'K');
    expect(r).toEqual({ ok: false, error: 'Не вдалося запитати дозвіл: Not allowed in this context' });
  });

  it('без імені й прізвища — логін', async () => {
    await withServer(null, { 'GET /users/current.json': () => json({ user: { id: 1, login: 'ivan', firstname: '', lastname: '' } }) });
    expect(await connectRedmine('https://r.test', 'K')).toEqual({ ok: true, url: 'https://r.test', name: 'ivan' });
  });
});

describe('сторінка налаштувань — усі поля зберігаються', () => {
  it('основні + правила + форма + алерти + вигляд + дані', async () => {
    const { user } = await open();
    fireEvent.change(screen.getAllByLabelText('Час')[0] as HTMLElement, { target: { value: '09:15' } });
    fireEvent.change(screen.getAllByLabelText('Час')[0] as HTMLElement, { target: { value: '' } }); // порожнє ігнорується

    await user.click(screen.getByText('Правила логування'));
    await setNumber(user, 'Днів назад', '3');
    await setNumber(user, 'Число', '5');
    fireEvent.change(screen.getByLabelText('Час закриття'), { target: { value: '18:00' } });

    await user.click(screen.getByText('Форма логування'));
    await setNumber(user, 'Крок', '0.5');
    await setNumber(user, 'Нещодавні за', '10');
    await setNumber(user, 'Час на скасування', '8');
    await user.click(screen.getByRole('switch', { name: "Пам'ятати активність" }));

    await user.click(screen.getByText('Алерти і сповіщення'));
    await user.click(screen.getByRole('switch', { name: 'Закриття місяця' }));
    await user.click(screen.getByRole('switch', { name: 'Останній день' }));
    await setNumber(user, 'Годин до закриття', '24');
    await user.click(screen.getByRole('switch', { name: 'Досягнення' }));

    await user.click(screen.getByText('Вигляд і бейдж'));
    await setNumber(user, 'Оновлення', '30');

    await user.click(screen.getByText('Дані'));
    await setNumber(user, 'Кеш', '0');

    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect((await loadSettings()).data.cacheMinutes).toBe(0));
    const s = await loadSettings();
    expect(s.reminders.morning.time).toBe('09:15');
    expect(s.rules).toMatchObject({ backDays: 3, closeDay: 5, closeTime: '18:00' });
    expect(s.form).toMatchObject({ step: 0.5, recentDays: 10, undoSeconds: 8, rememberActivity: !CONFIGURED.form.rememberActivity });
    expect(s.alerts).toMatchObject({
      monthClose: !CONFIGURED.alerts.monthClose, lastDay: !CONFIGURED.alerts.lastDay, monthCloseHours: 24, achievements: !CONFIGURED.alerts.achievements,
    });
    expect(s.view.refreshMinutes).toBe(30);
  });

  it('підсумок вигляду: системна / світла тема, бейдж «залишилось»', async () => {
    const { user } = await open();
    expect(screen.getByText('системна тема · бейдж: залоговано за сьогодні')).toBeTruthy();
    await user.click(screen.getByText('Вигляд і бейдж'));
    await user.selectOptions(screen.getByLabelText('Тема'), 'light');
    await user.selectOptions(screen.getByLabelText('Бейдж'), 'remaining');
    expect(screen.getByText('світла тема · бейдж: залишилось')).toBeTruthy();
  });

  it('повторний клік по відкритій секції її згортає', async () => {
    const { user } = await open();
    await user.click(screen.getByText('Дані'));
    expect(screen.getByLabelText('Кеш')).toBeTruthy();
    await user.click(screen.getByText('Дані'));
    expect(screen.queryByLabelText('Кеш')).toBeNull();
  });

  it('«Скасувати» повертає текст у полі причин', async () => {
    const { user } = await open();
    await user.click(screen.getByText('Алерти і сповіщення'));
    const field = screen.getByLabelText('Причини') as HTMLInputElement;
    const before = field.value;
    await user.type(field, ', Нова');
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(field.value).toBe(before);
  });

  it('зовнішня зміна налаштувань не перетирає незбережені правки', async () => {
    const { user } = await open();
    await setNumber(user, 'Норма на день', '6');
    await saveSettings({ ...CONFIGURED, view: { ...CONFIGURED.view, theme: 'dark' } });
    await new Promise((r) => setTimeout(r, 20));
    expect((screen.getByLabelText('Норма на день') as HTMLInputElement).value).toBe('6');
    expect(screen.getByText('Є незбережені зміни')).toBeTruthy();
  });

  it('позначки «Це норм» — новіші зверху', async () => {
    await setOkMark('2026-11-20', 'Відгул');
    await setOkMark('2026-11-27', 'Лікарняний');
    const { user } = await open();
    await user.click(screen.getByText('Позначки «Це норм»'));
    const labels = screen.getAllByText(/^\d{2}\.11\.2026 — /).map((e) => e.textContent);
    expect(labels).toEqual(['27.11.2026 — Лікарняний', '20.11.2026 — Відгул']);
  });
});

describe('підключення і дані', () => {
  it('не підключено: червона крапка, «адресу не вказано», плейсхолдер без «залиш порожнім»', async () => {
    const { user } = await open({ ...CONFIGURED, url: '', apiKey: '', userName: '' });
    expect(screen.getByText('Не підключено')).toBeTruthy();
    expect(screen.getByText('адресу не вказано')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Змінити' }));
    expect(screen.getByLabelText('API-ключ').getAttribute('placeholder')).toBe('API-ключ');
  });

  it('«Скасувати» редагування підключення ховає форму і помилку', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Змінити' }));
    await user.clear(screen.getByLabelText('Адреса Redmine'));
    await user.click(screen.getByRole('button', { name: /Перевірити і зберегти/ }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    await user.click(screen.getAllByRole('button', { name: 'Скасувати' }).at(-1) as HTMLElement);
    expect(screen.queryByLabelText('Адреса Redmine')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Змінити' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('збій запису під час підключення — помилка у формі, кнопка доступна', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Змінити' }));
    fakeBrowser.storage.local.set.mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
    await user.click(screen.getByRole('button', { name: /Перевірити і зберегти/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('QUOTA_BYTES');
    expect((screen.getByRole('button', { name: /Перевірити і зберегти/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('«Оновити» дані з Redmine з помилкою — текст помилки в підказці', async () => {
    const { user } = await open(CONFIGURED, { 'GET /trackers.json': () => new Response('', { status: 500 }) });
    await user.click(screen.getByText('Дані'));
    await user.click(screen.getByRole('button', { name: 'Оновити' }));
    expect(await screen.findByText('Помилка Redmine: HTTP 500')).toBeTruthy();
  });

  it('«Імпорт» відкриває вибір файлу; скасований вибір нічого не робить', async () => {
    const { user } = await open();
    await user.click(screen.getByText('Дані'));
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');
    await user.click(screen.getByRole('button', { name: 'Імпорт' }));
    expect(click).toHaveBeenCalled();
    fireEvent.change(input, { target: { files: [] } });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/імпорт/i, { selector: '[role=status] span' })).toBeNull();
  });
});

describe('навігація options і майстер', () => {
  it('спринти → «Назад» → головна; «Пройти ще раз» → майстер → «Скасувати»', async () => {
    const { user } = await open();
    await user.click(screen.getByText('Спринти і шаблони мітингів'));
    await user.click(await screen.findByRole('button', { name: 'Назад до налаштувань' }));
    expect(await screen.findByText('Налаштування')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Пройти початкове налаштування ще раз' }));
    expect(await screen.findByText('Крок 1 з 3')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(await screen.findByText('Налаштування')).toBeTruthy();
  });

  it('майстер: Enter у формі = «далі»; «Назад»; час нагадування', async () => {
    await withServer({ ...CONFIGURED, setupDone: false }, redmineServer().routes);
    const user = userEvent.setup();
    renderWithToast(<App />);
    const key = await screen.findByLabelText('API-ключ');
    await user.type(key, '{Enter}');
    expect(await screen.findByText('Крок 2 з 3')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(screen.getByText('Крок 1 з 3')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Перевірити і далі/ }));
    await user.click(await screen.findByRole('button', { name: 'Далі' }));
    fireEvent.change(screen.getAllByLabelText('Час')[1] as HTMLElement, { target: { value: '18:45' } });
    await user.click(screen.getByRole('button', { name: 'Готово' }));
    await waitFor(async () => expect((await loadSettings()).reminders.evening.time).toBe('18:45'));
  });
});
