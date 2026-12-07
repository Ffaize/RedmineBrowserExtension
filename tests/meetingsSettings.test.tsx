// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MeetingsSettings from '../entrypoints/options/MeetingsSettings';
import { loadSettings } from '../lib/storage';
import { fakeBrowser } from './fakeBrowser';
import { issue, json, redmineServer, type Handler } from './fakeRedmine';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';

async function open(settings = CONFIGURED, extra: Record<string, Handler> = {}) {
  freezeNow(new Date(2026, 11, 2, 11, 0));
  const f = await withServer(settings, { ...redmineServer({ issues: [issue(500, 'Internal Meetings S103')] }).routes, ...extra });
  const user = userEvent.setup();
  const onBack = vi.fn();
  renderWithToast(<MeetingsSettings settings={settings} onBack={onBack} />);
  await screen.findByText('Спринти і шаблони мітингів');
  return { f, user, onBack };
}

const now = (): string => (screen.getByText(/^Зараз:/).textContent ?? '').replace(/\s+/g, ' ');
const rowOf = (name: string): HTMLElement => screen.getByText(name, { selector: 'div.font-semibold' }).closest('button') as HTMLElement;
const listNames = (): string[] => Array.from(document.querySelectorAll('button div.font-semibold')).map((el) => el.textContent ?? '');

describe('спринти', () => {
  it('«Зараз»: S103 · 24.11 – 07.12 · версія 3.9.96, реліз 22.12', async () => {
    await open();
    expect(now()).toBe('Зараз: Спринт 103 · 24.11 – 07.12 · версія 3.9.96');
    expect(screen.getByText('реліз 22.12')).toBeTruthy();
  });

  it('зміна дати початку перераховує поточний спринт', async () => {
    const { user } = await open();
    const input = screen.getByLabelText('Дата початку') as HTMLInputElement;
    expect(input.value).toBe('10.11.2026');
    await user.clear(input);
    await user.type(input, '17.11.2026');
    // S102 з 17.11 → сьогодні (02.12) — S103 з 01.12
    expect(now()).toContain('Спринт 103 · 01.12 – 14.12');
    expect(screen.getByText('Є незбережені зміни')).toBeTruthy();
  });

  it('невалідна дата підсвічується і не ламає розклад', async () => {
    const { user } = await open();
    const input = screen.getByLabelText('Дата початку');
    await user.clear(input);
    await user.type(input, '31.02.2026');
    expect(input.className).toContain('ring-bad');
    expect(now()).toContain('Спринт 103 · 24.11 – 07.12');
  });

  it('«Скасувати» повертає і значення в полях (дата початку)', async () => {
    const { user } = await open();
    const input = screen.getByLabelText('Дата початку') as HTMLInputElement;
    await user.clear(input);
    await user.type(input, '17.11.2026');
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(screen.getByText('Усі зміни збережено')).toBeTruthy();
    expect(now()).toContain('24.11 – 07.12');
    expect(input.value).toBe('10.11.2026');
  });

  it('версії: додавання продовжує нумерацію спринтів', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Версії \(3\)/ }));
    await user.click(screen.getByRole('button', { name: /Версія$/ }));
    const firsts = screen.getAllByLabelText('Перший спринт') as HTMLInputElement[];
    const lasts = screen.getAllByLabelText('Останній спринт') as HTMLInputElement[];
    const names = screen.getAllByLabelText('Назва версії') as HTMLInputElement[];
    expect(names.at(-1)?.value).toBe('3.9.98');
    expect(firsts.at(-1)?.value).toBe('108');
    expect(lasts.at(-1)?.value).toBe('110');
    expect(screen.getByRole('button', { name: /Версії \(4\)/ })).toBeTruthy();
  });

  it('версії: видалення поточної версії прибирає її із «Зараз»', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Версії \(3\)/ }));
    await user.click(screen.getAllByRole('button', { name: 'Видалити версію' })[1]!);
    expect(now()).toBe('Зараз: Спринт 103 · 24.11 – 07.12');
  });
});

describe('шаблони мітингів', () => {
  it('мітки: 1 клік / спитає години / спитає коментар / спитає час', async () => {
    await open();
    expect(within(rowOf('Дейлі')).getByText('1 клік')).toBeTruthy();
    expect(within(rowOf('Планування')).getByText('спитає години')).toBeTruthy();
    expect(within(rowOf('Інтро до наступного спринту')).getByText('спитає коментар')).toBeTruthy();
    expect(within(rowOf('Повітряна тривога')).getByText('спитає час')).toBeTruthy();
  });

  it('редактор: підстановка {sprint} і пошук задачі в Redmine', async () => {
    await open();
    expect(screen.getByText('Internal Meetings S103')).toBeTruthy();
    expect(await screen.findByText('#500 ✓', {}, { timeout: 3000 })).toBeTruthy();
  });

  it('задачу не знайдено — «не знайдено»', async () => {
    const { user } = await open();
    await user.click(rowOf('Демо'));
    expect(await screen.findByText('не знайдено', {}, { timeout: 3000 })).toBeTruthy();
  });

  it('години: порожньо → «спитає години»; «0,75» → 1 клік', async () => {
    const { user } = await open();
    const hours = screen.getAllByPlaceholderText('порожньо — спитаю')[0] as HTMLInputElement;
    expect(hours.value).toBe('0.5');
    await user.clear(hours);
    expect(within(rowOf('Дейлі')).getByText('спитає години')).toBeTruthy();
    await user.type(hours, '0,75');
    expect(within(rowOf('Дейлі')).getByText('1 клік')).toBeTruthy();
    expect(rowOf('Дейлі').textContent).toContain('0.75 год');
  });

  it('«Скасувати» повертає і години в редакторі', async () => {
    const { user } = await open();
    const hours = screen.getAllByPlaceholderText('порожньо — спитаю')[0] as HTMLInputElement;
    await user.clear(hours);
    await user.type(hours, '3');
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(rowOf('Дейлі').textContent).toContain('0.5 год');
    expect((screen.getAllByPlaceholderText('порожньо — спитаю')[0] as HTMLInputElement).value).toBe('0.5');
  });

  it('режим «інтервал» вимикає години і дає «спитає час»', async () => {
    const { user } = await open();
    await user.selectOptions(screen.getByLabelText('Режим'), 'range');
    expect(within(rowOf('Дейлі')).getByText('спитає час')).toBeTruthy();
    expect((screen.getByPlaceholderText('спитаю з–до') as HTMLInputElement).disabled).toBe(true);
  });

  it('вимкнення → «вимкнено»', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('switch', { name: 'Увімкнено' }));
    expect(within(rowOf('Дейлі')).getByText('вимкнено')).toBeTruthy();
  });

  it('порядок: «Нижче» / «Вище», крайні — без змін', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Вище' }));
    expect(listNames()[0]).toBe('Дейлі');
    await user.click(screen.getByRole('button', { name: 'Нижче' }));
    expect(listNames().slice(0, 2)).toEqual(['Демо', 'Дейлі']);
  });

  it('додати новий → він вибраний; видалити → зник', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Шаблон$/ }));
    expect(listNames().at(-1)).toBe('Новий шаблон');
    expect(within(rowOf('Новий шаблон')).getByText('спитає години')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Видалити' }));
    expect(listNames()).not.toContain('Новий шаблон');
    expect(listNames()).toHaveLength(6);
  });

  it('видалити всі → «Шаблонів немає»; «Стандартні» повертає 6', async () => {
    const { user } = await open();
    for (let i = 0; i < 6; i++) {
      await user.click(screen.getAllByRole('button', { name: /^(Дейлі|Демо|Планування|Інтро|Ретро|Повітряна)/ })[0]!);
      await user.click(screen.getByRole('button', { name: 'Видалити' }));
    }
    expect(screen.getByText('Шаблонів немає')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Стандартні' }));
    expect(listNames()).toHaveLength(6);
  });

  it('видимість «у дні тижня»: перемикання днів', async () => {
    const { user } = await open();
    await user.selectOptions(screen.getByLabelText('Коли показувати'), 'weekdays');
    const pn = screen.getByRole('button', { name: 'Пн' });
    expect(pn.getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Ср' }));
    expect(screen.getByRole('button', { name: 'Ср' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(pn);
    expect(screen.getByRole('button', { name: 'Пн' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('видимість «перші N днів» показує поле кількості', async () => {
    const { user } = await open();
    await user.selectOptions(screen.getByLabelText('Коли показувати'), 'firstDays');
    expect((screen.getByLabelText('Днів') as HTMLInputElement).value).toBe('1');
  });

  it('збереження: storage, повідомлення фону, тост', async () => {
    const { user } = await open();
    const save = screen.getByRole('button', { name: 'Зберегти' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await user.click(screen.getByRole('switch', { name: 'Увімкнено' }));
    await user.click(save);
    expect(await screen.findByText('Збережено')).toBeTruthy();
    const s = await loadSettings();
    expect(s.quickTasks[0]?.enabled).toBe(false);
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'settingsSaved' });
  });

  it('«Назад» викликає onBack', async () => {
    const { user, onBack } = await open();
    await user.click(screen.getByRole('button', { name: 'Назад до налаштувань' }));
    expect(onBack).toHaveBeenCalled();
  });

  it('джерело «з Redmine» показує поле проєкту', async () => {
    const { user } = await open();
    expect(screen.queryByText('Проєкт у Redmine (id або identifier)')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Джерело версій'), 'redmine');
    await waitFor(() => expect(screen.getByText('Проєкт у Redmine (id або identifier)')).toBeTruthy());
  });
});

describe('спринти — решта полів', () => {
  it('довжина спринту 7 днів перераховує поточний', async () => {
    const { user } = await open();
    const len = screen.getByLabelText('Днів у спринті');
    await user.clear(len);
    await user.type(len, '7');
    // S102 з 10.11, по 7 днів → 01.12 починається S105
    expect(now()).toBe('Зараз: Спринт 105 · 01.12 – 07.12 · версія 3.9.97');
  });

  it('останній спринт версії — «стабілізація»', async () => {
    const { user } = await open();
    const input = screen.getByLabelText('Дата початку');
    await user.clear(input);
    await user.type(input, '04.11.2026'); // S102 з 04.11 → сьогодні S104 (02.12–15.12)
    expect(now()).toBe('Зараз: Спринт 104 · 02.12 – 15.12 · версія 3.9.96 · стабілізація');
  });

  it('джерело «з Redmine»: проєкт без пробілів; без версій у Redmine — ручні', async () => {
    const { user } = await open(CONFIGURED, { 'GET /projects/*': () => json({ versions: [] }) });
    await user.selectOptions(screen.getByLabelText('Джерело версій'), 'redmine');
    const project = screen.getAllByLabelText('Проєкт')[0] as HTMLInputElement;
    await user.type(project, ' dispatch ');
    expect(project.value).toBe('dispatch');
    await waitFor(() => expect(now()).toContain('версія 3.9.96'));
  });

  it('версії: перейменування поточної видно в «Зараз»', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Версії \(3\)/ }));
    const name = screen.getAllByLabelText('Назва версії')[1] as HTMLInputElement;
    await user.clear(name);
    await user.type(name, '4.0');
    expect(now()).toContain('версія 4.0');
  });

  it('версії: видалити всі → нова починається зі спринту 1', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Версії \(3\)/ }));
    for (let i = 0; i < 3; i++) await user.click(screen.getAllByRole('button', { name: 'Видалити версію' })[0]!);
    await user.click(screen.getByRole('button', { name: /Версія$/ }));
    expect((screen.getByLabelText('Перший спринт') as HTMLInputElement).value).toBe('1');
    expect((screen.getByLabelText('Останній спринт') as HTMLInputElement).value).toBe('3');
  });

  it('версії: зміна номерів спринтів версії', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Версії \(3\)/ }));
    const last = screen.getAllByLabelText('Останній спринт')[1] as HTMLInputElement;
    await user.clear(last);
    await user.type(last, '103');
    expect(now()).toContain('стабілізація');
    const first = screen.getAllByLabelText('Перший спринт')[2] as HTMLInputElement;
    await user.clear(first);
    await user.type(first, '104');
    expect(screen.getByText('Є незбережені зміни')).toBeTruthy();
  });

  it('дата релізу: валідна застосовується, неповна ігнорується, порожня — розрахункова', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Версії \(3\)/ }));
    const rel = screen.getAllByLabelText('Дата релізу')[1] as HTMLInputElement;
    expect(rel.value).toBe('22.12.2026');
    await user.clear(rel);
    expect(screen.getByText('реліз 22.12')).toBeTruthy(); // без дати — наступний день після S104
    await user.type(rel, '05.01');
    expect(screen.getByText('реліз 22.12')).toBeTruthy();
    await user.type(rel, '.2027');
    expect(screen.getByText('реліз 05.01')).toBeTruthy();
  });

  it('«Версії — сховати» згортає редактор', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /змінити/ }));
    expect(screen.getAllByLabelText('Назва версії')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: /сховати/ }));
    expect(screen.queryByLabelText('Назва версії')).toBeNull();
  });
});

describe('шаблони — решта полів', () => {
  it('без шаблонів на старті — «Шаблонів немає», без редактора', async () => {
    await open({ ...CONFIGURED, quickTasks: [] });
    expect(screen.getByText('Шаблонів немає')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Видалити' })).toBeNull();
  });

  it('назва, тема, коментар, трекер, проєкт редагуються', async () => {
    const { user } = await open();
    const editor = screen.getByRole('button', { name: 'Видалити' }).closest('div.flex-col') as HTMLElement;
    const name = within(editor).getByDisplayValue('Дейлі');
    await user.clear(name);
    expect(within(editor).getByText('Без назви')).toBeTruthy();
    await user.type(name, 'Стендап');
    expect(listNames()[0]).toBe('Стендап');
    const subject = within(editor).getByDisplayValue('Internal Meetings S{sprint}');
    await user.clear(subject);
    await user.type(subject, 'Daily {{sprint+1}');
    expect(within(editor).getByText('Daily 104')).toBeTruthy();
    const comment = within(editor).getByDisplayValue('Daily');
    await user.clear(comment);
    expect(within(rowOf('Стендап')).getByText('спитає коментар')).toBeTruthy();
    await user.type(comment, 'Стендап');
    await user.type(within(editor).getByLabelText('Трекер'), 'Meeting');
    await user.type(within(editor).getByLabelText('Проєкт'), ' portx ');
    expect((within(editor).getByLabelText('Проєкт') as HTMLInputElement).value).toBe('portx');
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect((await loadSettings()).quickTasks[0]).toMatchObject({
      name: 'Стендап', subject: 'Daily {sprint+1}', comment: 'Стендап', trackerName: 'Meeting', projectId: 'portx',
    }));
  });

  it('порожня тема — без пошуку задачі', async () => {
    const { user, f } = await open();
    const subject = screen.getByDisplayValue('Internal Meetings S{sprint}');
    await user.clear(subject);
    await new Promise((r) => setTimeout(r, 700));
    expect(screen.queryByText(/зараз:/)).toBeNull();
    expect(f.calls.filter((c) => c.url.searchParams.get('subject') === '~')).toHaveLength(0);
  });

  it('активність: вибір і повернення до «остання використана»', async () => {
    const { user } = await open();
    const sel = screen.getByLabelText('Активність') as HTMLSelectElement;
    await screen.findByRole('option', { name: 'Testing' });
    await user.selectOptions(sel, '10');
    expect(sel.value).toBe('10');
    await user.selectOptions(sel, '');
    expect(sel.value).toBe('');
    expect(screen.getByText('Усі зміни збережено')).toBeTruthy();
  });

  it('помилка завантаження активностей — лише «остання використана»', async () => {
    await open(CONFIGURED, { 'GET /enumerations/time_entry_activities.json': () => new Response('', { status: 500 }) });
    await new Promise((r) => setTimeout(r, 50));
    expect(within(screen.getByLabelText('Активність')).getAllByRole('option')).toHaveLength(1);
  });

  it('помилка пошуку задачі показується біля теми', async () => {
    await open(CONFIGURED, { 'GET /issues.json': () => new Response('', { status: 500 }) });
    expect(await screen.findByText('Помилка Redmine: HTTP 500', {}, { timeout: 3000 })).toBeTruthy();
  });

  it('запізніла відповідь пошуку для старої теми ігнорується', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const base = redmineServer({ issues: [issue(500, 'Internal Meetings S103'), issue(501, 'Internal Demo S103')] }).routes['GET /issues.json'] as Handler;
    const { user, f } = await open(CONFIGURED, {
      'GET /issues.json': async (c) => {
        if (c.url.searchParams.get('subject') === '~Internal Meetings S103') await gate;
        return base(c);
      },
    });
    await waitFor(() => expect(f.calls.some((c) => c.url.searchParams.get('subject') === '~Internal Meetings S103')).toBe(true), { timeout: 2000 });
    await user.click(rowOf('Демо'));
    expect(await screen.findByText('#501 ✓', {}, { timeout: 3000 })).toBeTruthy();
    // повертаємось до «Дейлі» не можна — інший редактор; перевіряємо, що старий результат не «протік» у «Демо»
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByText('#501 ✓')).toBeTruthy();
    expect(screen.queryByText('#500 ✓')).toBeNull();
  });

  it('запізніла помилка пошуку для старого шаблону не показується в новому', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const base = redmineServer({ issues: [issue(501, 'Internal Demo S103')] }).routes['GET /issues.json'] as Handler;
    const { user, f } = await open(CONFIGURED, {
      'GET /issues.json': async (c) => {
        if (c.url.searchParams.get('subject') === '~Internal Meetings S103') {
          await gate;
          return new Response('', { status: 500 });
        }
        return base(c);
      },
    });
    await waitFor(() => expect(f.calls.some((c) => c.url.searchParams.get('subject') === '~Internal Meetings S103')).toBe(true), { timeout: 2000 });
    await user.click(rowOf('Демо'));
    expect(await screen.findByText('#501 ✓', {}, { timeout: 3000 })).toBeTruthy();
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Помилка Redmine: HTTP 500')).toBeNull();
    expect(screen.getByText('#501 ✓')).toBeTruthy();
  });

  it('видимість: «останні N днів» з полем днів, «завжди» прибирає поле', async () => {
    const { user } = await open();
    await user.selectOptions(screen.getByLabelText('Коли показувати'), 'lastDays');
    const days = screen.getByLabelText('Днів') as HTMLInputElement;
    await user.clear(days);
    await user.type(days, '3');
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(async () => expect((await loadSettings()).quickTasks[0]?.visibility).toEqual({ kind: 'lastDays', days: 3 }));
    await user.selectOptions(screen.getByLabelText('Коли показувати'), 'always');
    expect(screen.queryByLabelText('Днів')).toBeNull();
  });

  it('помилка збереження — тост з помилкою, зміни лишаються', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('switch', { name: 'Увімкнено' }));
    fakeBrowser.storage.local.set.mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText(/QUOTA_BYTES/)).toBeTruthy();
    expect(screen.getByText('Є незбережені зміни')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Зберегти' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
