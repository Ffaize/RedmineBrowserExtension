// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { readTime } from '../entrypoints/options/fields';
import { findSettings, searchIndex, type SectionId } from '../entrypoints/options/search';
import { cacheSet, loadSettings, saveSettings, setOkMark, loadOkMarks } from '../lib/storage';
import { fakeBrowser } from './fakeBrowser';
import { redmineServer } from './fakeRedmine';
import { CONFIGURED, freezeNow } from './dom';
import { expectSaved, fill, openSection, status } from './optionsDom';

const press = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });

describe('налаштування — автозбереження', () => {
  it('зміна зберігається сама й повідомляє background', async () => {
    const { user } = await openSection('');
    expect(status()).toBe('Збережено');
    expect(screen.queryByRole('button', { name: 'Скасувати зміну' })).toBeNull();
    await fill(user, 'Норма на день', '7,5');
    expect(status()).toBe('Зберігаю…');
    await expectSaved((s) => expect(s.normHours).toBe(7.5));
    await waitFor(() => expect(status()).toBe('Збережено'));
    // набране не перезаписується
    expect(screen.getByLabelText<HTMLInputElement>('Норма на день').value).toBe('7,5');
    await waitFor(() => expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'settingsSaved' }));
  });

  it('«Скасувати зміну» повертає крок за кроком, і в сховищі теж', async () => {
    const { user } = await openSection('');
    await user.click(press('Сб'));
    await expectSaved((s) => expect(s.workdays[5]).toBe(true));
    await user.click(press('Більше'));
    await expectSaved((s) => expect(s.normHours).toBe(9));
    await user.click(await screen.findByRole('button', { name: 'Скасувати зміну' }));
    await expectSaved((s) => expect([s.normHours, s.workdays[5]]).toEqual([8, true]));
    expect(screen.getByLabelText<HTMLInputElement>('Норма на день').value).toBe('8');
    await user.click(press('Скасувати зміну'));
    await expectSaved((s) => expect(s.workdays[5]).toBe(false));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Скасувати зміну' })).toBeNull());
  });

  it('скасувати можна й те, що ще не записалось', async () => {
    const { user } = await openSection('');
    await user.click(press('Менше'));
    await user.click(press('Скасувати зміну'));
    expect(status()).toBe('Збережено');
    await new Promise((r) => setTimeout(r, 650));
    expect((await loadSettings()).normHours).toBe(8);
  });

  it('без робочих днів і з обідом навпаки не зберігає і пояснює чому', async () => {
    const { user } = await openSection('');
    for (const d of ['Пн', 'Вт', 'Ср', 'Чт', 'Пт']) await user.click(press(d));
    expect(status()).toBe('Не збережено. Обери хоча б один робочий день');
    expect(screen.queryByRole('button', { name: 'Повторити' })).toBeNull();
    await user.click(press('Пн'));
    fireEvent.change(screen.getByLabelText('Обід: з'), { target: { value: '15:00' } });
    expect(status()).toBe('Не збережено. Обід: час «з» має бути раніше за «до»');
    await new Promise((r) => setTimeout(r, 650));
    expect((await loadSettings()).lunch.from).toBe('13:00');
    fireEvent.change(screen.getByLabelText('Обід: з'), { target: { value: '12:00' } });
    fireEvent.change(screen.getByLabelText('Обід: до'), { target: { value: '12:45' } });
    await expectSaved((s) => expect(s.lunch).toEqual({ from: '12:00', to: '12:45' }));
  });

  it('збій запису — видно помилку, «Повторити» записує', async () => {
    const { user } = await openSection('');
    fakeBrowser.storage.local.set.mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
    await user.click(press('Сб'));
    await waitFor(() => expect(status()).toContain('QUOTA_BYTES'), { timeout: 2000 });
    expect((await loadSettings()).workdays[5]).toBe(false);
    await user.click(press('Повторити'));
    await expectSaved((s) => expect(s.workdays[5]).toBe(true));
    await waitFor(() => expect(status()).toBe('Збережено'));
  });

  it('закрили вкладку раніше за паузу — зміна не губиться', async () => {
    const { user, ui } = await openSection('');
    await user.click(press('Сб'));
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    await waitFor(async () => expect((await loadSettings()).workdays[5]).toBe(true), { timeout: 400 });
    await user.click(press('Нд'));
    ui.unmount();
    await waitFor(async () => expect((await loadSettings()).workdays[6]).toBe(true), { timeout: 400 });
  });

  it('зміна з іншої вкладки підтягується, а набране тут лишається', async () => {
    const { user } = await openSection('');
    await user.click(press('Сб'));
    await act(() => saveSettings({ ...CONFIGURED, normHours: 6 }));
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Норма на день').value).toBe('6'));
    await expectSaved((s) => expect([s.normHours, s.workdays[5]]).toEqual([6, true]));
  });

  it('скидається лише кеш, якого стосується зміна', async () => {
    const { user } = await openSection('');
    const keys = async (): Promise<string[]> => Object.keys(await fakeBrowser.storage.local.get(null)).filter((k) => k.includes('probe')).sort();
    for (const k of ['entries:probe', 'quick:probe', 'tasks:probe']) await cacheSet(k, 1);
    await fill(user, 'Днів назад', '3');
    await waitFor(async () => expect((await keys()).join()).not.toContain('entries:'), { timeout: 3000 });
    expect(await keys()).toHaveLength(2);
  });
});

describe('налаштування — робочий день', () => {
  it('підсумки людською мовою: години на тиждень і відкриті дні', async () => {
    freezeNow(new Date(2026, 11, 31, 11, 0));
    const { user } = await openSection('');
    expect(screen.getByText('40 годин')).toBeTruthy();
    expect(screen.getByText('чт 31.12, ср 30.12, вт 29.12').parentElement?.textContent).toContain('Грудень 2026 закриється 01.01 о 12:00');
    await user.click(press('Сб'));
    expect(screen.getByText('48 годин')).toBeTruthy();
  });

  it('до закриття попереджає про минулий місяць', async () => {
    freezeNow(new Date(2027, 0, 1, 9, 0));
    await openSection('');
    expect(screen.getByText(/Грудень 2026 закриється 01.01 о 12:00/)).toBeTruthy();
  });

  it('правила, форма й нагадування зберігаються', async () => {
    const { user } = await openSection('');
    fireEvent.change(screen.getAllByLabelText('Час')[0] as HTMLElement, { target: { value: '915' } });
    await user.click(screen.getByRole('switch', { name: 'Увечері, якщо сьогодні менше норми' }));
    expect(screen.getAllByLabelText<HTMLInputElement>('Час')[1]?.disabled).toBe(true);
    await fill(user, 'Днів назад', '3');
    await user.selectOptions(screen.getByLabelText('Як рахувати'), 'workdays');
    await fill(user, 'Число', '5');
    await fill(user, 'Час закриття', '18:00');
    await fill(user, 'Максимум за запис', '3');
    await fill(user, 'Крок', '0.5');
    await fill(user, 'Нещодавні за', '10');
    await fill(user, 'Час на скасування', '8');
    await user.click(screen.getByRole('switch', { name: 'Пам\'ятати активність' }));
    await expectSaved((s) => {
      expect(s.reminders.morning.time).toBe('09:15');
      expect(s.reminders.evening.enabled).toBe(false);
      expect(s.rules).toEqual({ maxPerEntry: 3, backDays: 3, backMode: 'workdays', closeDay: 5, closeTime: '18:00' });
      expect(s.form).toMatchObject({ step: 0.5, recentDays: 10, undoSeconds: 8, rememberActivity: false });
    });
  }, 15_000);

  it('число поза межами не застосовується, на blur видно справжнє значення', async () => {
    const { user } = await openSection('');
    const norm = await fill(user, 'Норма на день', '30'); // «3» застосовується, «30» > 24 — ні
    await user.tab();
    expect(norm.value).toBe('3');
  });

  it('час: набір довільний, на blur — 24-годинний', async () => {
    const { user } = await openSection('');
    const el = await fill(user, 'Час закриття', '9');
    await user.tab();
    expect(el.value).toBe('09:00');
    await fill(user, 'Час закриття', '99:99');
    await user.tab();
    expect(el.value).toBe('09:00');
    expect(['9', '930', '9.05', '1015', '24:00', 'аб', '10:'].map(readTime)).toEqual(['09:00', '09:30', '09:05', '10:15', null, null, '10:00']);
  });

  it('«Скасувати зміну» повертає і час у полі', async () => {
    const { user } = await openSection('');
    const el = await fill(user, 'Час закриття', '18:00');
    await user.click(press('Скасувати зміну'));
    expect(el.value).toBe('12:00');
  });

  it('свої швидкі значення: «0,5, 1,5, 2, 3, 4» → не більше чотирьох', async () => {
    const { user } = await openSection('');
    await user.selectOptions(screen.getByLabelText('Швидкі значення'), 'custom');
    const field = await fill(user, 'Свої значення', '0,5, 1,5, 2, 3, 4');
    expect(field.value).toBe('0,5, 1,5, 2, 3, 4');
    await expectSaved((s) => expect(s.form.customValues).toEqual([0.5, 1.5, 2, 3]));
  });
});

describe('налаштування — сповіщення', () => {
  it('усе про таски ввімкнено з 9 до 18; перемикачі й години зберігаються', async () => {
    const { user } = await openSection('alerts');
    const names = ['Нова таска на мені', 'Статус моєї таски змінив хтось інший', 'Новий коментар у моїй тасці', 'Таску розблоковано'];
    expect(names.map((name) => screen.getByRole('switch', { name }).getAttribute('aria-checked'))).toEqual(['true', 'true', 'true', 'true']);
    for (const name of ['Новий коментар у моїй тасці', 'Закриття місяця', 'Останній день', 'Вчора менше норми', 'Досягнення']) await user.click(screen.getByRole('switch', { name }));
    fireEvent.change(screen.getByLabelText('Сповіщення про таски: з'), { target: { value: '10:00' } });
    fireEvent.change(screen.getByLabelText('Сповіщення про таски: до'), { target: { value: '19:30' } });
    await fill(user, 'Годин до закриття', '48');
    await fill(user, 'Причини', 'Відгул, Лікарняний');
    await expectSaved((s) => expect(s.alerts).toEqual({
      monthClose: false, lastDay: false, yesterday: false, achievements: false, monthCloseHours: 48, okReasons: ['Відгул', 'Лікарняний'],
      tasks: { assigned: true, status: true, comments: false, unblocked: true, from: '10:00', to: '19:30' },
    }));
  });

  it('«Скасувати зміну» повертає текст у полі причин', async () => {
    const { user } = await openSection('alerts');
    const field = screen.getByLabelText<HTMLInputElement>('Причини');
    const before = field.value;
    await user.type(field, ', Нова');
    await user.click(press('Скасувати зміну'));
    expect(field.value).toBe(before);
  });

  it('позначки «Це норм»: новіші зверху, «Зняти» прибирає', async () => {
    await setOkMark('2026-11-20', 'Відгул');
    await setOkMark('2026-11-27', 'Лікарняний');
    const { user } = await openSection('alerts');
    expect((await screen.findAllByText(/^\d{2}\.11\.2026 — /)).map((e) => e.textContent)).toEqual(['27.11.2026 — Лікарняний', '20.11.2026 — Відгул']);
    await user.click(screen.getAllByRole('button', { name: 'Зняти' })[0] as HTMLElement);
    await waitFor(async () => expect(Object.keys(await loadOkMarks())).toEqual(['2026-11-20']));
  });
});

describe('налаштування — вигляд і зарплата', () => {
  it('тема, мова, бейдж, оновлення; мова міняє сторінку одразу після збереження', async () => {
    const { user } = await openSection('view');
    await user.selectOptions(screen.getByLabelText('Тема'), 'dark');
    await user.selectOptions(screen.getByLabelText('Бейдж'), 'remaining');
    await fill(user, 'Оновлення', '30');
    await user.selectOptions(screen.getByLabelText('Мова'), 'en');
    await expectSaved((s) => expect(s.view).toEqual({ theme: 'dark', badge: 'remaining', refreshMinutes: 30, language: 'en' }));
    expect(await screen.findByRole('heading', { name: 'Look and language' })).toBeTruthy();
  });

  it('зарплата: ставка вмикає картку', async () => {
    const { user } = await openSection('salary');
    expect(screen.getByText(/Картки в popup немає/)).toBeTruthy();
    await fill(user, 'Ставка', '10');
    await fill(user, 'Оклад', '22000');
    await fill(user, 'Податки', '20');
    expect(screen.getByText(/Картка є в popup/)).toBeTruthy();
    await expectSaved((s) => expect(s.salary).toEqual({ rate: 10, base: 22000, tax: 20 }));
  });
});

describe('налаштування — дані', () => {
  const exported = async (withKey: boolean): Promise<string> => {
    const { user } = await openSection('data');
    let blob: Blob | null = null;
    URL.createObjectURL = (b: Blob) => { blob = b; return 'blob:x'; };
    if (withKey) await user.click(screen.getByLabelText('разом з API-ключем'));
    await user.click(press('Експорт'));
    await waitFor(() => expect(blob).not.toBeNull());
    return (JSON.parse(await (blob as unknown as Blob).text()) as { settings: { apiKey: string } }).settings.apiKey;
  };
  it('експорт без API-ключа за замовчуванням', async () => expect(await exported(false)).toBe(''));
  it('експорт з галочкою — з ключем', async () => expect(await exported(true)).toBe('KEY'));

  const importFile = (files: File[]): boolean => fireEvent.change(document.querySelector('input[type=file]') as HTMLInputElement, { target: { files } });

  it('імпорт оновлює сторінку; битий файл — помилка; без файлу — нічого', async () => {
    const { user } = await openSection('data');
    const click = vi.spyOn(document.querySelector('input[type=file]') as HTMLInputElement, 'click');
    await user.click(press('Імпорт'));
    expect(click).toHaveBeenCalled();
    importFile([]);
    importFile([new File(['{не json'], 'x.json')]);
    expect(await screen.findByText(/^Помилка імпорту:/)).toBeTruthy();
    expect((await loadSettings()).data.cacheMinutes).toBe(5);
    importFile([new File([JSON.stringify({ settings: { ...CONFIGURED, data: { cacheMinutes: 7 } } })], 's.json')]);
    expect(await screen.findByText('Налаштування імпортовано')).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Кеш').value).toBe('7'));
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'settingsSaved' });
  });

  it('кеш: тривалість, очищення, оновлення даних з Redmine', async () => {
    const { user } = await openSection('data');
    await user.click(press('Оновити'));
    expect(await screen.findByText(/^Активностей: \d+ · трекерів: 3 · версій: \d+$/)).toBeTruthy();
    await fill(user, 'Кеш', '0');
    await expectSaved((s) => expect(s.data.cacheMinutes).toBe(0));
    await user.click(press('Очистити'));
    expect(await screen.findByText('Кеш очищено')).toBeTruthy();
  });

  it('дані з Redmine не завантажились — текст помилки в рядку', async () => {
    const { user } = await openSection('data', CONFIGURED, { ...redmineServer().routes, 'GET /trackers.json': () => new Response('', { status: 500 }) });
    await user.click(press('Оновити'));
    expect(await screen.findByText('Помилка Redmine: HTTP 500')).toBeTruthy();
  });
});

describe('налаштування — навігація і пошук', () => {
  it('меню відкриває розділ, невідома адреса — перший', async () => {
    const { user } = await openSection('nope' as SectionId);
    const nav = within(screen.getByRole('navigation'));
    expect(nav.getByRole('link', { current: 'page' }).textContent).toBe('Робочий день');
    expect(nav.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#workday', '#alerts', '#meetings', '#tasks', '#connection', '#salary', '#view', '#data']);
    await user.click(nav.getByRole('link', { name: 'Сповіщення' }));
    expect(await screen.findByRole('heading', { name: 'Сповіщення', level: 1 })).toBeTruthy();
    expect(nav.getByText('r.test')).toBeTruthy();
  });

  it('пошук: веде в потрібний розділ, прокручує й підсвічує рядок', async () => {
    const { user } = await openSection('');
    const q = screen.getByLabelText<HTMLInputElement>('Знайти налаштування');
    await user.type(q, 'абракадабра');
    expect(screen.getByText('Нічого не знайдено')).toBeTruthy();
    await user.clear(q);
    await user.type(q, 'тЕМа');
    await user.click(screen.getByRole('button', { name: /Тема/ }));
    expect(await screen.findByRole('heading', { name: 'Вигляд і мова' })).toBeTruthy();
    await waitFor(() => expect(document.querySelector('[data-setting="Тема"]')?.className).toContain('anim-flash'));
    expect(q.value).toBe('');
  });

  it('кожен рядок з індексу пошуку справді є у своєму розділі', async () => {
    await openSection('');
    expect(findSettings('  ')).toEqual([]);
    const sections = [...new Set(searchIndex().map((f) => f.section))];
    for (const section of sections) {
      act(() => { window.location.hash = section; });
      await waitFor(() => expect(screen.getByRole('link', { current: 'page' }).getAttribute('href')).toBe(`#${section}`));
      const rows = [...document.querySelectorAll<HTMLElement>('[data-setting]')].map((e) => e.dataset.setting);
      expect(searchIndex().filter((f) => f.section === section && !rows.includes(f.label))).toEqual([]);
    }
  });
});
