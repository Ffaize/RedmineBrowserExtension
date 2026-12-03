// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../entrypoints/popup/App';
import Tasks from '../entrypoints/popup/Tasks';
import type { Settings } from '../lib/settings';
import { loadPopupTab, savePopupTab } from '../lib/storage';
import { DEFAULT_ACTIONS, type TaskAction } from '../lib/taskActions';
import { fakeBrowser } from './fakeBrowser';
import { redmineServer, type Handler } from './fakeRedmine';
import { myIssue, tasksServer, type MR } from './fakeTasks';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';
import { makeCtx } from './popupCtx';

const S: Settings = { ...CONFIGURED, gitlab: { url: 'https://gl.test', token: 'GLT', scope: 'created_by_me' } };

const ISSUES = [
  myIssue(58666, 'Transactions: usp_ParcelLockerOffGridDeviceUpdates_AddList', 2),
  myIssue(58700, 'Офлайн-режим', 3),
  myIssue(58701, 'Звіт по комірках', 4),
  myIssue(58702, 'Імпорт', 1, [2, 'Dispatch'], '2026-12-02T10:00:00Z'),
];

async function open(opts: { issues?: typeof ISSUES; mrs?: MR[]; settings?: Settings; extra?: Record<string, Handler> } = {}) {
  freezeNow(new Date(2026, 11, 2, 11, 0));
  const srv = tasksServer({ issues: opts.issues ?? ISSUES.map((i) => structuredClone(i)), mrs: opts.mrs });
  const f = await withServer(opts.settings ?? S, { ...srv.routes, ...opts.extra });
  const user = userEvent.setup();
  const ctx = makeCtx({
    settings: opts.settings ?? S,
    sprint: { sprint: { number: 103 }, version: { name: '3.9.96' } } as never,
  });
  renderWithToast(<Tasks ctx={ctx} />);
  return { srv, f, user, ctx };
}

const row = (id: number): HTMLElement => screen.getByText(`#${id}`).closest('.border-t') as HTMLElement;

describe('popup — таски', () => {
  it('групи за проєктами, всередині за порядком статусів; лічильник у вкладці', async () => {
    await open();
    await screen.findByText('#58666');
    const groups = Array.from(document.querySelectorAll('section')).map((s) => s.querySelector('div span')?.textContent);
    expect(groups).toEqual(['Dispatch', 'PortX']);
    const ids = Array.from(document.querySelectorAll('section')[1]!.querySelectorAll('.font-mono')).map((e) => e.textContent);
    expect(ids).toEqual(['#58666', '#58700', '#58701']);
    expect(screen.getByRole('tab', { name: /Таски/ }).textContent).toContain('4');
  });

  it('екшени лише для відповідних статусів, без підписів — іконки з підказкою', async () => {
    await open();
    await screen.findByText('#58666');
    expect(within(row(58666)).getByRole('button', { name: 'Взяти в роботу' }).textContent).toBe('');
    expect(within(row(58666)).queryByRole('button', { name: 'На код-рев’ю' })).toBeNull();
    expect(within(row(58700)).getByRole('button', { name: 'На код-рев’ю' })).toBeTruthy();
    expect(within(row(58701)).getByRole('button', { name: 'Ready for testing' })).toBeTruthy();
    expect(within(row(58702)).getByRole('button', { name: 'Взяти в роботу' })).toBeTruthy();
  });

  it('▶ «Взяти в роботу» — одразу оновлює задачу і список', async () => {
    const { user, srv } = await open();
    await screen.findByText('#58666');
    await user.click(within(row(58666)).getByRole('button', { name: 'Взяти в роботу' }));
    expect(await screen.findByText(/#58666 · Взяти в роботу: Призначено → Іван Петренко, Reviewer → Vlad Gorshkov/)).toBeTruthy();
    expect(srv.puts[0]?.body).toEqual({
      issue: { assigned_to_id: 5, status_id: 3, custom_fields: [{ id: 11, value: '7' }, { id: 12, value: '5' }] },
    });
    // статус оновився з Redmine — тепер доступне «На код-рев’ю»
    await waitFor(() => expect(within(row(58666)).getByRole('button', { name: 'На код-рев’ю' })).toBeTruthy());
  });

  it('«На код-рев’ю» підтягує MR; кілька — у тості кількість посилань', async () => {
    const { user, srv } = await open({ mrs: [
      { iid: 1, title: 'Feature #58700 - A', source_branch: 'a', web_url: 'https://gl.test/mr/1' },
      { iid: 2, title: 'B', source_branch: 'feature/58700-b', web_url: 'https://gl.test/mr/2' },
    ] });
    await screen.findByText('#58700');
    await user.click(within(row(58700)).getByRole('button', { name: 'На код-рев’ю' }));
    expect(await screen.findByText(/PR\|\|MR → 2 посилання/)).toBeTruthy();
    expect(srv.puts[0]?.body).toEqual({ issue: { status_id: 4, custom_fields: [{ id: 13, value: 'https://gl.test/mr/1\nhttps://gl.test/mr/2' }] } });
  });

  it('MR не знайдено — статус змінено, у тості попередження', async () => {
    const { user } = await open();
    await screen.findByText('#58700');
    await user.click(within(row(58700)).getByRole('button', { name: 'На код-рев’ю' }));
    expect(await screen.findByText(/Статус → Code Review · Відкритих MR не знайдено/)).toBeTruthy();
  });

  it('«Ready for testing» питає версії: підставлено поточну версію з крапкою, можна дописати білд', async () => {
    const { user, srv } = await open();
    await screen.findByText('#58701');
    await user.click(within(row(58701)).getByRole('button', { name: 'Ready for testing' }));
    const server = screen.getByLabelText('Server version') as HTMLInputElement;
    const locker = screen.getByLabelText('Parcel locker version') as HTMLInputElement;
    expect(server.value).toBe('3.9.96.');
    expect(document.activeElement).toBe(server);
    await user.type(server, '15');
    await user.clear(locker);
    await user.type(locker, '4.0.1.2');
    expect(screen.getByText('Статус')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Застосувати' }));
    await screen.findByText(/#58701 · Ready for testing/);
    expect(srv.puts[0]?.body).toEqual({
      issue: { status_id: 5, custom_fields: [{ id: 14, value: '3.9.96.15' }, { id: 15, value: '4.0.1.2' }] },
    });
    expect(screen.queryByRole('button', { name: 'Застосувати' })).toBeNull();
  });

  it('форму можна закрити «Скасувати» або повторним кліком по іконці', async () => {
    const { user, srv } = await open();
    await screen.findByText('#58701');
    const btn = within(row(58701)).getByRole('button', { name: 'Ready for testing' });
    await user.click(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(screen.queryByLabelText('Server version')).toBeNull();
    await user.click(btn);
    await user.click(btn);
    expect(screen.queryByLabelText('Server version')).toBeNull();
    expect(srv.puts).toEqual([]);
  });

  it('помилка Redmine — тост з текстом, форма лишається', async () => {
    const { user } = await open({ extra: { 'PUT /issues/*': () => new Response(JSON.stringify({ errors: ['Статус не дозволено'] }), { status: 422 }) } });
    await screen.findByText('#58701');
    await user.click(within(row(58701)).getByRole('button', { name: 'Ready for testing' }));
    await user.click(screen.getByRole('button', { name: 'Застосувати' }));
    expect(await screen.findByText('Статус не дозволено')).toBeTruthy();
    expect(screen.getByLabelText('Server version')).toBeTruthy();
  });

  it('екшен без змін — «змінювати нічого»', async () => {
    const noop: TaskAction = { ...(DEFAULT_ACTIONS[0] as TaskAction), id: 'n', name: 'Нічого', fromStatuses: [], changes: [] };
    const { user } = await open({ settings: { ...S, tasks: { actions: [noop] } } });
    await screen.findByText('#58666');
    await user.click(within(row(58666)).getByRole('button', { name: 'Нічого' }));
    expect(await screen.findByText('#58666 · Нічого: змінювати нічого')).toBeTruthy();
  });

  it('клік по задачі відкриває її в Redmine', async () => {
    const { user } = await open();
    await user.click(await screen.findByText(/^Transactions/));
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: 'https://r.test/issues/58666' });
  });

  it('пошук з’являється при >6 тасках; фільтр за номером/назвою; «нічого не знайдено»', async () => {
    const many = Array.from({ length: 8 }, (_, i) => myIssue(100 + i, `Задача ${i}`, 2));
    const { user } = await open({ issues: many });
    await screen.findByText('#100');
    const q = screen.getByLabelText('Пошук тасок');
    await user.type(q, '#103');
    expect(screen.queryByText('#100')).toBeNull();
    expect(screen.getByText('#103')).toBeTruthy();
    await user.clear(q);
    await user.type(q, 'portx');
    expect(screen.getByText('#100')).toBeTruthy();
    await user.clear(q);
    await user.type(q, 'zzz');
    expect(screen.getByText('Нічого не знайдено')).toBeTruthy();
  });

  it('порожньо — «Відкритих тасок немає»; кнопки оновлення і налаштувань', async () => {
    const { user, f } = await open({ issues: [] });
    expect(await screen.findByText('Відкритих тасок немає')).toBeTruthy();
    const before = f.calls.length;
    await user.click(screen.getByRole('button', { name: 'Оновити таски' }));
    await waitFor(() => expect(f.calls.length).toBeGreaterThan(before));
    await user.click(screen.getByRole('button', { name: 'Налаштувати екшени' }));
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://test/options.html#tasks' });
  });

  it('помилка завантаження — текст і «Повторити»', async () => {
    let fail = true;
    const { user } = await open({ extra: { 'GET /issue_statuses.json': () => (fail ? new Response('', { status: 500 }) : new Response(JSON.stringify({ issue_statuses: [] }))) } });
    expect(await screen.findByText('Помилка Redmine: HTTP 500')).toBeTruthy();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Повторити' }));
    expect(await screen.findByText('#58666')).toBeTruthy();
  });

  it('без спринту «спитати» показує шаблон як є; кольори статусів', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    const issues = [myIssue(1, 'A', 4), { ...myIssue(2, 'B', 1), status: { id: 77, name: 'Blocked' } }, { ...myIssue(3, 'C', 1), status: { id: 78, name: 'Testing' } }];
    await withServer(S, tasksServer({ issues }).routes);
    const user = userEvent.setup();
    renderWithToast(<Tasks ctx={makeCtx({ settings: S })} />);
    await user.click(within(await screen.findByText('#1').then((e) => e.closest('.border-t') as HTMLElement)).getByRole('button', { name: 'Ready for testing' }));
    expect((screen.getByLabelText('Server version') as HTMLInputElement).value).toBe('{version}.');
    expect(screen.getByText('Blocked').className).toContain('text-urgent');
    expect(screen.getByText('Testing').className).toContain('text-good');
  });
});

describe('popup — вкладки Час / Таски', () => {
  it('перемикання запам’ятовується; наступне відкриття — на тасках', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    await withServer(S, { ...redmineServer().routes, ...tasksServer({ issues: ISSUES.map((i) => structuredClone(i)) }).routes });
    const user = userEvent.setup();
    const { unmount } = renderWithToast(<App />);
    await user.click(await screen.findByRole('tab', { name: /Таски/ }));
    expect(await screen.findByText('#58666')).toBeTruthy();
    expect(await loadPopupTab()).toBe('tasks');
    unmount();

    renderWithToast(<App />);
    expect(await screen.findByText('#58666')).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: /Час/ }));
    expect(screen.getByRole('tab', { name: /Час/ }).getAttribute('aria-selected')).toBe('true');
    expect(await loadPopupTab()).toBe('time');
  });

  it('збережена вкладка «Час» — відкриваємось на огляді', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    await savePopupTab('time');
    await withServer(S, { ...redmineServer().routes, ...tasksServer({ issues: ISSUES.map((i) => structuredClone(i)) }).routes });
    renderWithToast(<App />);
    expect(await screen.findByRole('tab', { name: /Час/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Час/ }).getAttribute('aria-selected')).toBe('true');
  });
});
