// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../entrypoints/options/App';
import { loadSettings } from '../lib/storage';
import { fakeBrowser } from './fakeBrowser';
import { redmineServer } from './fakeRedmine';
import { CONFIGURED, renderWithToast, withServer } from './dom';

async function open(settings = CONFIGURED) {
  const f = await withServer(settings, redmineServer().routes);
  const user = userEvent.setup();
  renderWithToast(<App />);
  await screen.findByText('Підключено як Іван Петренко');
  return { f, user };
}

describe('сторінка налаштувань — сповіщення про таски', () => {
  it('усі увімкнені з 9 до 18; вимкнення й години зберігаються', async () => {
    const { user } = await open();
    await user.click(screen.getByText('Алерти і сповіщення'));
    const names = ['Нова таска на мені', 'Статус моєї таски змінив хтось інший', 'Новий коментар у моїй тасці', 'Таску розблоковано'];
    expect(names.map((name) => screen.getByRole('switch', { name }).getAttribute('aria-checked'))).toEqual(['true', 'true', 'true', 'true']);
    await user.click(screen.getByRole('switch', { name: 'Новий коментар у моїй тасці' }));
    fireEvent.change(screen.getByLabelText('Сповіщення про таски: з'), { target: { value: '10:00' } });
    fireEvent.change(screen.getByLabelText('Сповіщення про таски: до'), { target: { value: '19:30' } });
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect((await loadSettings()).alerts.tasks).toEqual({
      assigned: true, status: true, comments: false, unblocked: true, from: '10:00', to: '19:30',
    }));
  });
});

describe('сторінка налаштувань — поля і дані', () => {
  it('причини «Це норм»: можна набрати кому з пробілом', async () => {
    const { user } = await open();
    await user.click(screen.getByText('Алерти і сповіщення'));
    const field = screen.getByLabelText('Причини') as HTMLInputElement;
    await user.clear(field);
    await user.type(field, 'Відгул, Лікарняний');
    expect(field.value).toBe('Відгул, Лікарняний');
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect((await loadSettings()).alerts.okReasons).toEqual(['Відгул', 'Лікарняний']));
  });

  it('свої швидкі значення: «0,5, 1, 2» → [0.5, 1, 2], не більше 4', async () => {
    const { user } = await open();
    await user.click(screen.getByText('Форма логування'));
    await user.selectOptions(screen.getByLabelText('Швидкі значення'), 'custom');
    const field = screen.getByLabelText('Свої значення') as HTMLInputElement;
    await user.clear(field);
    // десяткова кома (як у всіх інших полях годин) + кома-розділювач
    await user.type(field, '0,5, 1,5, 2, 3, 4');
    expect(field.value).toBe('0,5, 1,5, 2, 3, 4');
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect((await loadSettings()).form.customValues).toEqual([0.5, 1.5, 2, 3]));
  });

  it('без робочих днів — помилка, нічого не зберігається', async () => {
    const { user } = await open();
    for (const d of ['Пн', 'Вт', 'Ср', 'Чт', 'Пт']) await user.click(screen.getByRole('button', { name: d }));
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('Обери хоча б один робочий день')).toBeTruthy();
    expect((await loadSettings()).workdays.some(Boolean)).toBe(true);
  });

  it('помилка запису в storage — тост з помилкою, кнопка знову активна', async () => {
    const { user } = await open();
    const norm = screen.getByLabelText('Норма на день');
    await user.clear(norm);
    await user.type(norm, '7');
    fakeBrowser.storage.local.set.mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText(/QUOTA_BYTES/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Зберегти' }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getByText('Є незбережені зміни')).toBeTruthy();
  });

  it('«Скасувати» повертає числове поле', async () => {
    const { user } = await open();
    const norm = screen.getByLabelText('Норма на день') as HTMLInputElement;
    await user.clear(norm);
    await user.type(norm, '6');
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(norm.value).toBe('8');
  });

  it('числове поле: «7,5» лишається як набрано і зберігається як 7.5', async () => {
    const { user } = await open();
    const norm = screen.getByLabelText('Норма на день') as HTMLInputElement;
    await user.clear(norm);
    await user.type(norm, '7,5');
    expect(norm.value).toBe('7,5');
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect((await loadSettings()).normHours).toBe(7.5));
  });

  it('числове поле: поза межами не застосовується, на blur повертає значення', async () => {
    const { user } = await open();
    const norm = screen.getByLabelText('Норма на день') as HTMLInputElement;
    await user.clear(norm);
    await user.type(norm, '30'); // «3» валідне і застосовується, «30» > 24 — ні
    await user.tab();
    expect(norm.value).toBe('3'); // на blur видно те, що реально в чернетці
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect((await loadSettings()).normHours).toBe(3));
  });

  it('нагадування: вимкнене → поле часу недоступне', async () => {
    const { user } = await open();
    const sw = screen.getByRole('switch', { name: 'Нагадати ввечері, якщо сьогодні менше норми' });
    const before = sw.getAttribute('aria-checked') === 'true';
    await user.click(sw);
    const times = screen.getAllByLabelText('Час') as HTMLInputElement[];
    expect(times[1]?.disabled).toBe(before);
  });

  it('підсумки розширених секцій оновлюються від змін', async () => {
    const { user } = await open();
    await user.click(screen.getByText('Вигляд і бейдж'));
    await user.selectOptions(screen.getByLabelText('Тема'), 'dark');
    await user.selectOptions(screen.getByLabelText('Бейдж'), 'off');
    expect(screen.getByText('темна тема · бейдж: вимкнено')).toBeTruthy();
    await user.click(screen.getByText('Алерти і сповіщення'));
    await user.click(screen.getByRole('switch', { name: 'Вчора менше норми' }));
    expect(screen.getByText(/^частину вимкнено/)).toBeTruthy();
  });

  it('акордеон: відкривається лише одна секція', async () => {
    const { user } = await open();
    await user.click(screen.getByText('Правила логування'));
    expect(screen.getByLabelText('Максимум за запис')).toBeTruthy();
    await user.click(screen.getByText('Форма логування'));
    expect(screen.queryByLabelText('Максимум за запис')).toBeNull();
    expect(screen.getByLabelText('Крок')).toBeTruthy();
  });

  it('експорт з галочкою — з API-ключем', async () => {
    const { user } = await open();
    let blob: Blob | null = null;
    URL.createObjectURL = (b: Blob) => { blob = b; return 'blob:x'; };
    await user.click(screen.getByText('Дані'));
    await user.click(screen.getByLabelText('разом з API-ключем'));
    await user.click(screen.getByRole('button', { name: 'Експорт' }));
    const text = await (blob as unknown as Blob).text();
    expect(JSON.parse(text).settings.apiKey).toBe('KEY');
  });

  it('імпорт валідного JSON оновлює налаштування і сторінку', async () => {
    await open();
    fireEvent.click(screen.getByText('Дані'));
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    const data = { settings: { ...CONFIGURED, normHours: 7.5 } };
    const file = new File([JSON.stringify(data)], 's.json', { type: 'application/json' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText('Налаштування імпортовано')).toBeTruthy();
    expect((await loadSettings()).normHours).toBe(7.5);
    await waitFor(() => expect((screen.getByLabelText('Норма на день') as HTMLInputElement).value).toBe('7.5'));
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'settingsSaved' });
  });

  it('імпорт битого файлу — «Помилка імпорту», налаштування без змін', async () => {
    await open();
    fireEvent.click(screen.getByText('Дані'));
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['{не json'], 'x.json')] } });
    expect(await screen.findByText(/^Помилка імпорту:/)).toBeTruthy();
    expect((await loadSettings()).normHours).toBe(8);
  });

  it('«Оновити» дані з Redmine показує кількість', async () => {
    const { user } = await open();
    await user.click(screen.getByText('Дані'));
    await user.click(screen.getByRole('button', { name: 'Оновити' }));
    expect(await screen.findByText(/^Активностей: \d+ · трекерів: 3 · версій: \d+$/)).toBeTruthy();
  });

  it('«Очистити кеш» — тост', async () => {
    const { user } = await open();
    await user.click(screen.getByText('Дані'));
    await user.click(screen.getByRole('button', { name: 'Очистити' }));
    expect(await screen.findByText('Кеш очищено')).toBeTruthy();
  });

  it('зміна підключення з новим ключем — успіх, ключ збережено, форма закрита', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Змінити' }));
    await user.type(screen.getByLabelText('API-ключ'), 'NEWKEY');
    await user.click(screen.getByRole('button', { name: /Перевірити і зберегти/ }));
    await waitFor(async () => expect((await loadSettings()).apiKey).toBe('NEWKEY'));
    expect(screen.queryByLabelText('API-ключ')).toBeNull();
  });

  it('незбережена норма не губиться після зміни підключення', async () => {
    const { user } = await open();
    const norm = screen.getByLabelText('Норма на день') as HTMLInputElement;
    await user.clear(norm);
    await user.type(norm, '6');
    await user.click(screen.getByRole('button', { name: 'Змінити' }));
    await user.click(screen.getByRole('button', { name: /Перевірити і зберегти/ }));
    await screen.findByText('Підключено як Іван Петренко', { selector: 'div:not(.font-semibold)' }).catch(() => undefined);
    await waitFor(() => expect(screen.queryByLabelText('API-ключ')).toBeNull());
    expect((screen.getByLabelText('Норма на день') as HTMLInputElement).value).toBe('6');
  });

  it('підсумок «Спринти і шаблони» і перехід', async () => {
    const { user } = await open();
    expect(screen.getByText('S102 від 10.11.2026 · 6 шаблонів')).toBeTruthy();
    await user.click(screen.getByText('Спринти і шаблони мітингів'));
    expect(await screen.findByRole('button', { name: 'Назад до налаштувань' })).toBeTruthy();
  });
});
