// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { issue, json, redmineServer, type Handler } from './fakeRedmine';
import { CONFIGURED, freezeNow } from './dom';
import { expand, expectSaved, grip, item as rowOf, itemNames, openSection } from './optionsDom';

/** Розділ «Мітинги і спринти»; edit — одразу відкрити редактор шаблону. */
async function open(settings = CONFIGURED, extra: Record<string, Handler> = {}, edit?: string) {
  freezeNow(new Date(2026, 11, 2, 11, 0));
  const r = await openSection('meetings', settings, { ...redmineServer({ issues: [issue(500, 'Daily Meetings S103')] }).routes, ...extra });
  if (edit) await expand(r.user, edit);
  return r;
}
const editDaily = (extra: Record<string, Handler> = {}) => open(CONFIGURED, extra, 'Дейлі');

const now = (): string => (screen.getByText(/^Зараз/).textContent ?? '').replace(/\s+/g, ' ');

describe('спринти', () => {
  it('«Зараз»: S103 · 24.11 – 07.12 · версія 3.9.96, реліз 22.12', async () => {
    await open();
    expect(now()).toBe('Зараз S103 · 3.9.96, 24.11 – 07.12, день 7 з 10. Реліз 22.12');
  });

  it('зміна дати початку перераховує поточний спринт', async () => {
    const { user } = await open();
    const input = screen.getByLabelText('Дата початку') as HTMLInputElement;
    expect(input.value).toBe('10.11.2026');
    await user.clear(input);
    await user.type(input, '17.11.2026');
    // S102 з 17.11 → сьогодні (02.12) — S103 з 01.12
    expect(now()).toContain('S103 · 3.9.96, 01.12 – 14.12');
  });

  it('невалідна дата підсвічується і не ламає розклад', async () => {
    const { user } = await open();
    const input = screen.getByLabelText('Дата початку');
    await user.clear(input);
    await user.type(input, '31.02.2026');
    expect(input.className).toContain('ring-bad');
    expect(now()).toContain('S103 · 3.9.96, 24.11 – 07.12');
  });

  it('«Скасувати» повертає і значення в полях (дата початку)', async () => {
    const { user } = await open();
    const input = screen.getByLabelText('Дата початку') as HTMLInputElement;
    await user.clear(input);
    await user.type(input, '17.11.2026');
    await user.click(screen.getByRole('button', { name: 'Скасувати зміну' }));
    expect(now()).toContain('24.11 – 07.12');
    expect(screen.getByLabelText<HTMLInputElement>('Дата початку').value).toBe('10.11.2026');
  });

  it('правило версій: превʼю поточної і двох наступних', async () => {
    await open();
    const list = within(screen.getByLabelText('Наступні версії'));
    expect(list.getByText('3.9.96')).toBeTruthy();
    expect(list.getByText('S102–S104')).toBeTruthy();
    expect(list.getByText('3.9.97')).toBeTruthy();
    expect(list.getByText('S105–S107')).toBeTruthy();
    expect(list.getByText('реліз 02.02')).toBeTruthy();
    expect(list.getByText('3.9.98')).toBeTruthy();
  });

  it('правило версій: назва, перший спринт і кількість спринтів перераховують «Зараз»', async () => {
    const { user } = await open();
    const name = screen.getByLabelText('Назва версії');
    await user.clear(name);
    await user.type(name, '4.0.1');
    expect(now()).toContain('· 4.0.1,');
    const per = screen.getByLabelText('Спринтів у версії');
    await user.clear(per);
    await user.type(per, '1');
    // по 1 спринту: S102 — 4.0.1, сьогодні S103 — 4.0.2
    expect(now()).toContain('S103 · 4.0.2, 24.11 – 07.12');
    const first = screen.getByLabelText('Перший спринт версії');
    await user.clear(first);
    await user.type(first, '103');
    expect(now()).toContain('· 4.0.1,');
  });

  it('правило версій: назва без числа — лише одна версія', async () => {
    const { user } = await open();
    const name = screen.getByLabelText('Назва версії');
    await user.clear(name);
    await user.type(name, 'Next');
    expect(now()).toContain('· Next,');
    expect(within(screen.getByLabelText('Наступні версії')).getAllByText(/^S\d/)).toHaveLength(1);
  });
});

describe('шаблони мітингів', () => {
  it('мітки: 1 клік / спитає години / спитає коментар / спитає час', async () => {
    await open();
    expect(within(rowOf('Дейлі')).getByText('1 клік')).toBeTruthy();
    expect(within(rowOf('Планування')).getByText('спитає години')).toBeTruthy();
    expect(within(rowOf('Інтро до наступного спринту')).getByText('спитає коментар')).toBeTruthy();
    expect(within(rowOf('Повітряна тривога')).getByText('спитає з–до')).toBeTruthy();
  });

  it('години: порожньо → «спитає години»; «0,75» → 1 клік', async () => {
    const { user } = await editDaily();
    const hours = screen.getAllByPlaceholderText('порожньо — спитаю')[0] as HTMLInputElement;
    expect(hours.value).toBe('0.5');
    await user.clear(hours);
    expect(within(rowOf('Дейлі')).getByText('спитає години')).toBeTruthy();
    await user.type(hours, '0,75');
    expect(within(rowOf('Дейлі')).getByText('1 клік')).toBeTruthy();
    expect(rowOf('Дейлі').textContent).toContain('0.75 год');
    await user.click(screen.getByRole('button', { name: 'Скасувати зміну' }));
    expect(screen.getByLabelText<HTMLInputElement>('Години').value).toBe('0.5');
  });

  it('режим «інтервал» вимикає години і дає «спитає час»', async () => {
    const { user } = await editDaily();
    await user.click(screen.getByRole('button', { name: /^Ще: трекер/ }));
    await user.selectOptions(screen.getByLabelText('Як питати час'), 'range');
    expect(within(rowOf('Дейлі')).getByText('спитає з–до')).toBeTruthy();
    expect((screen.getByPlaceholderText('спитаю з–до') as HTMLInputElement).disabled).toBe(true);
  });

  it('видимість «у дні тижня»: перемикання днів', async () => {
    const { user } = await editDaily();
    await user.selectOptions(screen.getByLabelText('Коли показувати'), 'weekdays');
    const pn = screen.getByRole('button', { name: 'Пн' });
    expect(pn.getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Ср' }));
    expect(screen.getByRole('button', { name: 'Ср' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(pn);
    expect(screen.getByRole('button', { name: 'Пн' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('видимість «перші N днів» показує поле кількості', async () => {
    const { user } = await editDaily();
    await user.selectOptions(screen.getByLabelText('Коли показувати'), 'firstDays');
    expect((screen.getByLabelText('Днів') as HTMLInputElement).value).toBe('1');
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
    expect(now()).toContain('S105 · 3.9.97, 01.12 – 07.12');
  });

  it('останній спринт версії — «стабілізація»', async () => {
    const { user } = await open();
    const input = screen.getByLabelText('Дата початку');
    await user.clear(input);
    await user.type(input, '04.11.2026'); // S102 з 04.11 → сьогодні S104 (02.12–15.12)
    expect(now()).toMatch(/S104 · 3\.9\.96, 02\.12 – 15\.12.* · стабілізація\. Реліз/);
  });

  it('джерело «з Redmine»: проєкт без пробілів; без версій у Redmine — за правилом', async () => {
    const { user } = await open(CONFIGURED, { 'GET /projects/*': () => json({ versions: [] }) });
    await user.selectOptions(screen.getByLabelText('Джерело версій'), 'redmine');
    const project = screen.getByLabelText('Проєкт версій') as HTMLInputElement;
    await user.type(project, ' dispatch ');
    expect(project.value).toBe('dispatch');
    await waitFor(() => expect(now()).toContain('· 3.9.96,'));
  });

});

describe('шаблони — решта полів', () => {
  it('порожня тема — без пошуку задачі', async () => {
    const { user, f } = await editDaily();
    const subject = screen.getByDisplayValue('Daily Meetings S{sprint}');
    await user.clear(subject);
    await new Promise((r) => setTimeout(r, 700));
    expect(screen.queryByText(/Знайшов|шукаю/)).toBeNull();
    expect(f.calls.filter((c) => c.url.searchParams.get('subject') === '~')).toHaveLength(0);
  });

  it('помилка завантаження активностей — лише «остання використана»', async () => {
    const { user } = await editDaily({ 'GET /enumerations/time_entry_activities.json': () => new Response('', { status: 500 }) });
    await user.click(screen.getByRole('button', { name: /^Ще: трекер/ }));
    await new Promise((r) => setTimeout(r, 50));
    expect(within(screen.getByLabelText('Активність')).getAllByRole('option')).toHaveLength(1);
  });

  it('помилка пошуку задачі показується біля теми', async () => {
    await editDaily({ 'GET /issues.json': () => new Response('', { status: 500 }) });
    expect(await screen.findByText('Помилка Redmine: HTTP 500', {}, { timeout: 3000 })).toBeTruthy();
  });

  it('запізніла відповідь пошуку для старої теми ігнорується', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const base = redmineServer({ issues: [issue(500, 'Daily Meetings S103'), issue(501, 'Internal Demo S103')] }).routes['GET /issues.json'] as Handler;
    const { user, f } = await editDaily({
      'GET /issues.json': async (c) => {
        if (c.url.searchParams.get('subject') === '~Daily Meetings S103') await gate;
        return base(c);
      },
    });
    await waitFor(() => expect(f.calls.some((c) => c.url.searchParams.get('subject') === '~Daily Meetings S103')).toBe(true), { timeout: 2000 });
    await expand(user, 'Демо');
    expect(await screen.findByText('Знайшов #501 «Internal Demo S103»', {}, { timeout: 3000 })).toBeTruthy();
    // повертаємось до «Дейлі» не можна — інший редактор; перевіряємо, що старий результат не «протік» у «Демо»
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByText('Знайшов #501 «Internal Demo S103»')).toBeTruthy();
    expect(screen.queryByText(/Знайшов #500/)).toBeNull();
  });

  it('запізніла помилка пошуку для старого шаблону не показується в новому', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const base = redmineServer({ issues: [issue(501, 'Internal Demo S103')] }).routes['GET /issues.json'] as Handler;
    const { user, f } = await editDaily({
      'GET /issues.json': async (c) => {
        if (c.url.searchParams.get('subject') === '~Daily Meetings S103') {
          await gate;
          return new Response('', { status: 500 });
        }
        return base(c);
      },
    });
    await waitFor(() => expect(f.calls.some((c) => c.url.searchParams.get('subject') === '~Daily Meetings S103')).toBe(true), { timeout: 2000 });
    await expand(user, 'Демо');
    expect(await screen.findByText('Знайшов #501 «Internal Demo S103»', {}, { timeout: 3000 })).toBeTruthy();
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Помилка Redmine: HTTP 500')).toBeNull();
    expect(screen.getByText('Знайшов #501 «Internal Demo S103»')).toBeTruthy();
  });

  it('видимість: «останні N днів» з полем днів, «завжди» прибирає поле', async () => {
    const { user } = await editDaily();
    await user.selectOptions(screen.getByLabelText('Коли показувати'), 'lastDays');
    const days = screen.getByLabelText('Днів') as HTMLInputElement;
    await user.clear(days);
    await user.type(days, '3');
    await expectSaved((s) => expect(s.quickTasks[0]?.visibility).toEqual({ kind: 'lastDays', days: 3 }));
    await user.selectOptions(screen.getByLabelText('Коли показувати'), 'always');
    expect(screen.queryByLabelText('Днів')).toBeNull();
  });

});

describe('довжина й номер спринту', () => {
  it('номер опорного спринту зсуває поточний', async () => {
    const { user } = await open();
    const before = Number(/S(\d+)/.exec(now())?.[1]);
    const field = screen.getByLabelText<HTMLInputElement>('Номер опорного спринту');
    const anchor = Number(field.value);
    await user.clear(field);
    await user.type(field, String(anchor + 5));
    expect(now()).toContain(`S${before + 5} `);
    await expectSaved((x) => expect(x.sprints.schedule.anchorSprint).toBe(anchor + 5));
  });

  it('зміна днів одразу видно в підсумку й зберігається', async () => {
    const { user } = await open();
    const days = screen.getByLabelText('Днів у спринті');
    await user.clear(days);
    await user.type(days, '7');
    expect(now()).toContain('01.12 – 07.12');
    await expectSaved((s) => expect(s.sprints.schedule.lengthDays).toBe(7));
  });
});

describe('шаблони — список і редактор', () => {
  it('редактор розкривається під своїм рядком; підстановка й знайдена задача', async () => {
    const { user } = await open();
    expect(screen.queryByLabelText('Тема задачі')).toBeNull();
    await expand(user, 'Дейлі');
    expect(within(rowOf('Дейлі')).getByLabelText<HTMLInputElement>('Тема задачі').value).toBe('Daily Meetings S{sprint}');
    expect(await screen.findByText('Знайшов #500 «Daily Meetings S103»', {}, { timeout: 3000 })).toBeTruthy();
    await expand(user, 'Дейлі');
    expect(screen.queryByLabelText('Тема задачі')).toBeNull();
  });

  it('задачі немає — видно, яку тему шукав', async () => {
    await open(CONFIGURED, {}, 'Демо');
    expect(await screen.findByText('Не знайшов «Internal Demo S103» у Redmine', {}, { timeout: 3000 })).toBeTruthy();
  });

  it('усі поля редагуються й зберігаються; підстановка стає туди, де курсор', async () => {
    const { user } = await editDaily();
    const name = screen.getByLabelText('Назва');
    await user.clear(name);
    expect(itemNames()[0]).toBe('Без назви');
    await user.type(name, 'Стендап');
    const subject = screen.getByLabelText<HTMLInputElement>('Тема задачі');
    await user.clear(subject);
    await user.type(subject, 'Daily S!');
    subject.setSelectionRange(7, 7);
    await user.click(screen.getByRole('button', { name: '+ наступний спринт' }));
    expect(subject.value).toBe('Daily S{sprint+1}!');
    expect(document.activeElement).toBe(subject);
    const comment = screen.getByLabelText('Коментар');
    await user.clear(comment);
    expect(within(rowOf('Стендап')).getByText('спитає коментар')).toBeTruthy();
    await user.type(comment, 'Стендап');
    await user.click(screen.getByRole('button', { name: /^Ще: трекер/ }));
    await user.type(screen.getByLabelText('Трекер'), 'Meeting');
    await user.type(screen.getByLabelText('Проєкт'), ' portx ');
    await screen.findByRole('option', { name: 'Testing' });
    await user.selectOptions(screen.getByLabelText('Активність'), '10');
    await expectSaved((s) => expect(s.quickTasks[0]).toMatchObject({
      name: 'Стендап', subject: 'Daily S{sprint+1}!', comment: 'Стендап', trackerName: 'Meeting', projectId: 'portx', activityId: 10,
    }));
    await user.selectOptions(screen.getByLabelText('Активність'), '');
    await expectSaved((s) => expect(s.quickTasks[0]?.activityId).toBeNull());
  }, 15_000);

  it('вимикач у рядку працює без відкриття редактора', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('switch', { name: 'Показувати «Демо»' }));
    await expectSaved((s) => expect(s.quickTasks.map((t) => t.enabled)).toEqual([true, false, true, true, true, true]));
    expect(screen.queryByLabelText('Тема задачі')).toBeNull();
  });

  it('порядок стрілками на ручці; край і інші клавіші — без змін', async () => {
    await open();
    const [first, second] = itemNames();
    fireEvent.keyDown(grip('Дейлі'), { key: 'ArrowUp' });
    fireEvent.keyDown(grip('Дейлі'), { key: 'Enter' });
    expect(itemNames()[0]).toBe(first);
    fireEvent.keyDown(grip('Дейлі'), { key: 'ArrowDown' });
    expect(itemNames().slice(0, 2)).toEqual([second, first]);
    fireEvent.keyDown(grip('Дейлі'), { key: 'ArrowUp' });
    expect(itemNames()[0]).toBe(first);
  });

  it('порядок перетягуванням', async () => {
    await open();
    const dataTransfer = { setData: () => undefined, effectAllowed: '' };
    const over = createEvent.dragOver(rowOf('Планування'), { dataTransfer });
    fireEvent(rowOf('Планування'), over);
    expect(over.defaultPrevented).toBe(false); // чужий файл над списком не ловимо
    fireEvent.dragStart(grip('Дейлі'), { dataTransfer });
    fireEvent.dragOver(rowOf('Планування'), { dataTransfer });
    fireEvent.dragOver(rowOf('Дейлі'), { dataTransfer });
    fireEvent.drop(rowOf('Планування'), { dataTransfer });
    fireEvent.dragEnd(grip('Дейлі'), { dataTransfer });
    expect(itemNames().slice(0, 3)).toEqual(['Демо', 'Планування', 'Дейлі']);
    await expectSaved((s) => expect(s.quickTasks[2]?.name).toBe('Дейлі'));
  });

  it('новий відкривається одразу; видалення; порожній список; «Повернути стандартні»', async () => {
    const { user } = await open({ ...CONFIGURED, quickTasks: [] });
    expect(screen.getByText('Шаблонів немає')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Шаблон' }));
    expect(itemNames()).toEqual(['Новий шаблон']);
    expect(screen.getByLabelText<HTMLInputElement>('Назва').value).toBe('Новий шаблон');
    await user.click(screen.getByRole('button', { name: 'Видалити шаблон' }));
    expect(screen.getByText('Шаблонів немає')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Повернути стандартні' }));
    expect(itemNames()).toHaveLength(6);
  });
});
