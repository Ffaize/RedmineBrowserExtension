// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../entrypoints/popup/App';
import CopyDay from '../entrypoints/popup/CopyDay';
import Meetings from '../entrypoints/popup/Meetings';
import Overview from '../entrypoints/popup/Overview';
import type { MonthKey } from '../lib/dates';
import { DEFAULT_QUICK_TASKS, type QuickTask } from '../lib/quickTasks';
import type { Settings } from '../lib/settings';
import { DEFAULT_SCHEDULE, DEFAULT_VERSION_RULE, ruleVersions, sprintContext } from '../lib/sprints';
import { loadMeta, loadOkMarks } from '../lib/storage';
import { fakeBrowser } from './fakeBrowser';
import { entry, WORKDAYS } from './helpers';
import { issue, json, redmineServer, type Handler } from './fakeRedmine';
import { CONFIGURED, freezeNow, posts, renderWithToast, withServer } from './dom';
import { makeCtx } from './popupCtx';

const DEFAULT_VERSIONS = ruleVersions(DEFAULT_VERSION_RULE);

async function server(now: Date, extra: Record<string, Handler> = {}, settings: Settings = CONFIGURED, issues = [issue(100, 'Сторінка звітів')]) {
  freezeNow(now);
  const srv = redmineServer({ issues });
  const f = await withServer(settings, { ...srv.routes, ...extra });
  return { srv, f, user: userEvent.setup() };
}

const WED = new Date(2026, 11, 2, 11, 0);
const sprintNow = (versions = DEFAULT_VERSIONS) => sprintContext('2026-12-02', DEFAULT_SCHEDULE, versions, WORKDAYS);

describe('Overview', () => {
  it('спринт без версії — чип «S103» без релізу в підказці', async () => {
    await server(WED);
    renderWithToast(<Overview ctx={makeCtx({ sprint: sprintNow([]) })} />);
    const chip = screen.getByText('S103');
    expect(chip.getAttribute('title')).not.toContain('реліз');
    expect(chip.getAttribute('title')).toBe('Спринт 103 · день 7 з 10');
  });

  it('вихідний — норма сьогодні 0 і без смужки прогресу', async () => {
    await server(new Date(2026, 11, 5, 11, 0));
    const { container } = renderWithToast(<Overview ctx={makeCtx()} />);
    expect(screen.getByText('/ 0 год сьогодні')).toBeTruthy();
    expect(container.querySelector('.bg-track[aria-hidden]')).toBeNull();
  });

  it('норма 0 — смужка без ділення на нуль', async () => {
    const s = { ...CONFIGURED, normHours: 0 };
    await server(WED, {}, s);
    const { container } = renderWithToast(<Overview ctx={makeCtx({ settings: s })} />);
    const bar = container.querySelector('.bg-track[aria-hidden] > div') as HTMLElement;
    expect(bar.style.width).toBe('0%');
    expect(screen.getByText('Норму на сьогодні виконано ✓')).toBeTruthy();
  });

  it('алерти — у дзвіночку: значок з кількістю, на екрані огляду їх немає', async () => {
    const { user } = await server(new Date(2026, 11, 3, 10, 0)); // чт: 01.12 — останній день, 02.12 — вчора
    renderWithToast(<Overview ctx={makeCtx({ recent: [entry('2026-12-01', 2), entry('2026-12-02', 3)] })} />);
    expect(screen.getByTestId('bell-badge').textContent).toBe('2');
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Сповіщення' }));
    const panel = screen.getByRole('dialog', { name: 'Сповіщення' });
    // у списку — лише текст алертів, без кнопок дій
    expect(within(panel).getAllByRole('button', { expanded: false })).toHaveLength(2);
    expect(within(panel).queryByRole('button', { name: /Дозалогувати/ })).toBeNull();
    // клік поза панеллю закриває її
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('без алертів — дзвіночок без значка і «Усе залоговано»', async () => {
    const { user } = await server(WED);
    renderWithToast(<Overview ctx={makeCtx({ recent: [entry('2026-12-01', 8)] })} />);
    expect(screen.queryByTestId('bell-badge')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Сповіщення' }));
    expect(screen.getByText('Усе залоговано')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Сповіщення' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('критичний алерт — червоний значок і дзвіночок «дзвенить»', async () => {
    await server(new Date(2026, 11, 1, 9, 0)); // листопад закривається сьогодні
    const { container } = renderWithToast(<Overview ctx={makeCtx({ recent: [entry('2026-11-27', 8), entry('2026-11-30', 2)] })} />);
    expect(screen.getByTestId('bell-badge').className).toContain('bg-bad');
    expect(container.querySelector('.anim-ring')).not.toBeNull();
  });

  it('клік по алерту розгортає дії, повторний — згортає; позначки не ставляться', async () => {
    const { user } = await server(WED);
    renderWithToast(<Overview ctx={makeCtx({ recent: [entry('2026-12-01', 6)] })} />);
    expect(screen.getByTestId('bell-badge').className).toContain('bg-warn');
    await user.click(screen.getByRole('button', { name: 'Сповіщення' }));
    const row = screen.getByRole('button', { name: /Вчора: 6 з 8 год/ });
    await user.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Це норм:')).toBeTruthy();
    await user.click(row);
    expect(screen.queryByText('Це норм:')).toBeNull();
    expect(await loadOkMarks()).toEqual({});
  });

  it('«Дозалогувати» відкриває логування на день алерту і закриває панель', async () => {
    const { user } = await server(WED);
    const ctx = makeCtx({ recent: [entry('2026-12-01', 6)] });
    renderWithToast(<Overview ctx={ctx} />);
    await user.click(screen.getByRole('button', { name: 'Сповіщення' }));
    await user.click(screen.getByRole('button', { name: /Вчора: 6 з 8 год/ }));
    await user.click(screen.getByRole('button', { name: 'Дозалогувати' }));
    expect(ctx.go.pick).toHaveBeenCalledWith('2026-12-01');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('минулий місяць: «Наступний» активний; порожній місяць — підпис', async () => {
    const { user } = await server(WED);
    const ctx = makeCtx({ month: '2026-11' as MonthKey, monthEntries: [] });
    renderWithToast(<Overview ctx={ctx} />);
    expect(screen.getByText('За цей місяць записів немає')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Наступний місяць' }));
    expect(ctx.setMonth).toHaveBeenCalledWith('2026-12');
  });

  it('субота 1-го — «Цей місяць ще не почався»', async () => {
    await server(new Date(2026, 7, 1, 11, 0));
    renderWithToast(<Overview ctx={makeCtx({ month: '2026-08' as MonthKey, monthEntries: [] })} />);
    expect(screen.getByText('Цей місяць ще не почався')).toBeTruthy();
  });

  it('клік по дню з записами — екран дня; підказка рядка про це', async () => {
    const { user } = await server(WED);
    const ctx = makeCtx({ monthEntries: [entry('2026-12-01', 2, { issue: 100 })] });
    renderWithToast(<Overview ctx={ctx} />);
    const row = screen.getByTitle('Переглянути й змінити записи дня');
    await user.click(row);
    expect(ctx.go.day).toHaveBeenCalledWith('2026-12-01');
    expect(ctx.go.pick).not.toHaveBeenCalled();
  });

  it('клік по порожньому дню — логування на цей день; записи без задачі не ламають підписи', async () => {
    const { user } = await server(WED, { 'GET /issues.json': () => new Response('', { status: 500 }) });
    const ctx = makeCtx({ monthEntries: [entry('2026-12-01', 2, { project: [3, 'Internal'] }), entry('2026-12-01', 1, { issue: 100 })] });
    renderWithToast(<Overview ctx={ctx} />);
    await new Promise((r) => setTimeout(r, 30)); // запит назв падає — без наслідків
    await user.click(screen.getByText('сьогодні'));
    expect(ctx.go.pick).toHaveBeenCalledWith('2026-12-02');
  });

  it('меню ⋯ закривається кліком поза ним, але не всередині', async () => {
    const { user } = await server(WED);
    renderWithToast(<Overview ctx={makeCtx()} />);
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    fireEvent.mouseDown(screen.getByRole('menu'));
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('меню: «Скопіювати вчорашній день»', async () => {
    const { user } = await server(WED);
    const ctx = makeCtx();
    renderWithToast(<Overview ctx={ctx} />);
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    await user.click(screen.getByRole('menuitem', { name: /Скопіювати/ }));
    expect(ctx.go.copy).toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('CopyDay', () => {
  const SRC = [
    entry('2026-12-01', 2, { issue: 100, comments: 'звіт' }),
    entry('2026-12-01', 1, { issue: 999 }),
    entry('2026-12-01', 0.5, { project: [3, 'Internal'] }),
  ];

  it('немає записів (recent = null) — порожній стан без кнопки', async () => {
    await server(WED);
    renderWithToast(<CopyDay ctx={makeCtx({ recent: null })} />);
    expect(screen.getByText('Немає записів за останні дні')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Скопіювати/ })).toBeNull();
    expect(screen.queryByText(/^з /)).toBeNull();
  });

  it('рядки: назва задачі / #id, якщо назви немає / проєкт для запису без задачі', async () => {
    await server(WED);
    renderWithToast(<CopyDay ctx={makeCtx({ recent: SRC })} />);
    expect(await screen.findByText('Сторінка звітів')).toBeTruthy();
    expect(screen.getByText('#100 · Development · звіт')).toBeTruthy();
    expect(screen.getByText('#999')).toBeTruthy();
    expect(screen.getByText('Internal')).toBeTruthy();
    expect(screen.getByText('Development', { selector: 'div' })).toBeTruthy();
  });

  it('назви задач не завантажились — показуються #id', async () => {
    await server(WED, { 'GET /issues.json': () => new Response('', { status: 500 }) });
    renderWithToast(<CopyDay ctx={makeCtx({ recent: SRC })} />);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByText('#100')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Скопіювати 3' })).toBeTruthy();
  });

  it('невалідні години виключають рядок; зняття галочки теж', async () => {
    const { user } = await server(WED);
    renderWithToast(<CopyDay ctx={makeCtx({ recent: SRC })} />);
    const hours = screen.getAllByLabelText('Години') as HTMLInputElement[];
    await user.clear(hours[0] as HTMLInputElement);
    await user.type(hours[0] as HTMLInputElement, 'abc');
    expect(screen.getByRole('button', { name: 'Скопіювати 2' })).toBeTruthy();
    await user.click(screen.getAllByRole('checkbox')[1] as HTMLElement);
    expect(screen.getByRole('button', { name: 'Скопіювати 1' })).toBeTruthy();
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === 'Сьогодні стане 0.5 / 8')).toBeTruthy();
  });

  it('копіювання: запис без задачі — з project_id; «Скасувати» видаляє створені', async () => {
    const { user, f, srv } = await server(WED);
    const ctx = makeCtx({ recent: SRC });
    renderWithToast(<CopyDay ctx={ctx} />);
    await user.click(screen.getByRole('button', { name: 'Скопіювати 3' }));
    expect(await screen.findByText('Скопійовано 3 зап. · 3.5 год')).toBeTruthy();
    expect(posts(f.calls).map((p) => [p.issue_id, p.project_id, p.spent_on])).toEqual([
      [100, undefined, '2026-12-02'], [999, undefined, '2026-12-02'], [undefined, 3, '2026-12-02'],
    ]);
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    await waitFor(() => expect(srv.entries).toHaveLength(0));
    expect(ctx.reload).toHaveBeenCalledTimes(2);
  });

  it('помилка на другому записі — «(створено 1)» і перезавантаження', async () => {
    let n = 0;
    const base = redmineServer().routes['POST /time_entries.json'] as Handler;
    const { user } = await server(WED, { 'POST /time_entries.json': (c) => (++n === 2 ? json({ errors: ['Задача закрита'] }, 422) : base(c)) });
    const ctx = makeCtx({ recent: SRC });
    renderWithToast(<CopyDay ctx={ctx} />);
    await user.click(screen.getByRole('button', { name: 'Скопіювати 3' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Задача закрита.*\(створено 1\)$/);
    expect(ctx.reload).toHaveBeenCalledWith(false);
    expect(ctx.go.overview).not.toHaveBeenCalled();
  });

  it('помилка на першому записі — без «створено» і без перезавантаження', async () => {
    const { user } = await server(WED, { 'POST /time_entries.json': () => json({ errors: ['Задача закрита'] }, 422) });
    const ctx = makeCtx({ recent: SRC });
    renderWithToast(<CopyDay ctx={ctx} />);
    await user.click(screen.getByRole('button', { name: 'Скопіювати 3' }));
    expect((await screen.findByRole('alert')).textContent).not.toContain('створено');
    expect(ctx.reload).not.toHaveBeenCalled();
  });

  it('вибір старішого дня (backDays 5): підпис датою і підсумок для нього', async () => {
    const s = { ...CONFIGURED, rules: { ...CONFIGURED.rules, backDays: 5 } };
    const { user } = await server(new Date(2026, 11, 10, 11, 0), {}, s);
    renderWithToast(<CopyDay ctx={makeCtx({ settings: s, recent: [entry('2026-12-08', 2, { issue: 100 })] })} />);
    const older = screen.getByRole('button', { name: /07\.12/ });
    await user.click(older);
    expect(older.className).toContain('bg-accent-bg');
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && /07\.12 стане 2 \/ 8$/.test(el.textContent ?? ''))).toBeTruthy();
    expect(screen.queryByRole('button', { name: /08\.12/ })).toBeNull(); // джерело — не ціль
  });
});

describe('Meetings', () => {
  const daily = DEFAULT_QUICK_TASKS[0] as QuickTask;
  const planning = DEFAULT_QUICK_TASKS[2] as QuickTask;
  const intro = DEFAULT_QUICK_TASKS[3] as QuickTask;
  const issues = [issue(58451, 'Daily Meetings S103'), issue(58447, 'Internal Planning S103'), issue(58470, 'Introduction to Sprint 104')];
  const withTasks = (tasks: QuickTask[]): Settings => ({ ...CONFIGURED, quickTasks: tasks });

  it('без спринту — «Немає шаблонів», «Налаштувати» відкриває шаблони', async () => {
    const { user } = await server(WED);
    renderWithToast(<Meetings ctx={makeCtx({ recent: null })} />);
    expect(screen.queryByText(/^Спринт/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Налаштувати' }));
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: expect.stringContaining('/options.html#meetings') });
  });

  it('помилка пошуку задачі — рядок з текстом помилки', async () => {
    await server(WED, { 'GET /issues.json': () => new Response('', { status: 500 }) }, withTasks([daily]));
    renderWithToast(<Meetings ctx={makeCtx({ settings: withTasks([daily]), sprint: sprintNow() })} />);
    expect(await screen.findByText('Дейлі: Помилка Redmine: HTTP 500')).toBeTruthy();
  });

  it('задачі немає — «Шаблони» відкриває налаштування шаблонів', async () => {
    const { user } = await server(WED, {}, withTasks([daily]), []);
    renderWithToast(<Meetings ctx={makeCtx({ settings: withTasks([daily]), sprint: sprintNow() })} />);
    await user.click(await screen.findByRole('button', { name: 'Шаблони' }));
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: expect.stringContaining('#meetings') });
  });

  it('розгорнути / «Сховати»; ручні години і коментар', async () => {
    const s = withTasks([planning, intro]);
    const { user, f } = await server(WED, {}, s, issues);
    renderWithToast(<Meetings ctx={makeCtx({ settings: s, sprint: sprintNow() })} />);
    const buttons = await screen.findAllByRole('button', { name: 'Залогувати…' });
    await waitFor(() => expect((buttons[0] as HTMLButtonElement).disabled).toBe(false));
    await user.click(buttons[0] as HTMLElement);
    await user.click(screen.getByRole('button', { name: 'Сховати' }));
    expect(screen.queryByLabelText('Години')).toBeNull();
    await user.click(screen.getAllByRole('button', { name: 'Залогувати…' })[0] as HTMLElement);
    await user.type(screen.getByLabelText('Години'), '1,25');
    await user.click(screen.getByRole('button', { name: 'Залогувати 1.25 год' }));
    await waitFor(() => expect(posts(f.calls)).toHaveLength(1));
    await user.click(screen.getAllByRole('button', { name: 'Залогувати…' })[1] as HTMLElement); // «Інтро»
    const comment = screen.getByLabelText('Коментар');
    await user.type(comment, 'Інтро');
    await user.click(screen.getByRole('button', { name: 'Залогувати 0.5 год' }));
    await waitFor(() => expect(posts(f.calls)).toHaveLength(2));
    expect(posts(f.calls)[1]?.comments).toBe('Інтро');
  });

  it('активність задана в шаблоні — meta не оновлюється; помилка логування — тост', async () => {
    const t = { ...daily, activityId: 10 };
    const s = withTasks([t]);
    const { user, f } = await server(WED, { 'GET /enumerations/time_entry_activities.json': () => new Response('', { status: 500 }) }, s, issues);
    renderWithToast(<Meetings ctx={makeCtx({ settings: s, sprint: sprintNow() })} />);
    const btn = await screen.findByRole('button', { name: 'Залогувати' });
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    await user.click(btn);
    await waitFor(() => expect(posts(f.calls)[0]?.activity_id).toBe(10));
    expect((await loadMeta()).lastActivityId).toBeNull();
  });

  it('без активностей і без шаблонної — запис без activity_id, meta не чіпаємо', async () => {
    const s = withTasks([daily]);
    const { user, f } = await server(WED, { 'GET /enumerations/time_entry_activities.json': () => json({ time_entry_activities: [] }) }, s, issues);
    renderWithToast(<Meetings ctx={makeCtx({ settings: s, sprint: sprintNow() })} />);
    const btn = await screen.findByRole('button', { name: 'Залогувати' });
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    await user.click(btn);
    await waitFor(() => expect(posts(f.calls)).toHaveLength(1));
    expect(posts(f.calls)[0]).not.toHaveProperty('activity_id');
    expect((await loadMeta()).lastActivityId).toBeNull();
  });

  it('помилка логування — тост з помилкою, кнопка знову доступна', async () => {
    const s = withTasks([daily]);
    const { user } = await server(WED, { 'POST /time_entries.json': () => json({ errors: ['Задача закрита'] }, 422) }, s, issues);
    renderWithToast(<Meetings ctx={makeCtx({ settings: s, sprint: sprintNow() })} />);
    const btn = await screen.findByRole('button', { name: 'Залогувати' });
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    await user.click(btn);
    expect(await screen.findByText(/Задача закрита/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Залогувати' }) as HTMLButtonElement).disabled).toBe(false));
  });

  it('після логування «Скасувати» видаляє запис і перезавантажує', async () => {
    const s = withTasks([daily]);
    const { user, srv } = await server(WED, {}, s, issues);
    const ctx = makeCtx({ settings: s, sprint: sprintNow() });
    renderWithToast(<Meetings ctx={ctx} />);
    const btn = await screen.findByRole('button', { name: 'Залогувати' });
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
    await user.click(btn);
    const toast = await screen.findByText('Дейлі: 0.5 год залоговано');
    await user.click(within(toast.parentElement as HTMLElement).getByRole('button', { name: 'Скасувати' }));
    await waitFor(() => expect(srv.entries).toHaveLength(0));
    expect(ctx.reload).toHaveBeenCalledTimes(2);
  });
});

describe('popup App', () => {
  it('помилка без даних → «Повторити» завантажує заново повз кеш', async () => {
    freezeNow(WED);
    const srv = redmineServer({ entries: [entry('2026-12-02', 3)] });
    let fail = true;
    await withServer(CONFIGURED, {
      ...srv.routes,
      'GET /time_entries.json': (c) => (fail ? new Response('', { status: 500 }) : (srv.routes['GET /time_entries.json'] as Handler)(c)),
    });
    const user = userEvent.setup();
    renderWithToast(<App />);
    const retry = await screen.findByRole('button', { name: 'Повторити' });
    fail = false;
    await user.click(retry);
    expect(await screen.findByText('Грудень 2026')).toBeTruthy();
  });
});
