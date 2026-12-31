// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../entrypoints/popup/App';
import Tasks from '../entrypoints/popup/Tasks';
import type { Settings } from '../lib/settings';
import { loadPopupTab, loadTeamOpen, savePopupTab, saveTeamOpen } from '../lib/storage';
import type { TaskAction } from '../lib/taskActions';
import { fakeBrowser } from './fakeBrowser';
import { redmineServer, type Handler } from './fakeRedmine';
import { TEAM, TEAM_ACTIONS, myIssue, note, tasksServer, type MR, type Note } from './fakeTasks';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';
import { makeCtx } from './popupCtx';

const S: Settings = { ...CONFIGURED, gitlab: { url: 'https://gl.test', token: 'GLT', scope: 'created_by_me' }, tasks: { actions: TEAM_ACTIONS } };

const ISSUES = [
  myIssue(58666, 'Transactions: usp_ParcelLockerOffGridDeviceUpdates_AddList', 2),
  myIssue(58700, 'Офлайн-режим', 3),
  myIssue(58701, 'Звіт по комірках', 4),
  myIssue(58702, 'Імпорт', 1, [2, 'Dispatch'], '2026-12-02T10:00:00Z'),
];

async function open(opts: {
  issues?: typeof ISSUES; mrs?: MR[]; notes?: Record<number, Note[]>; settings?: Settings; extra?: Record<string, Handler>; allowed?: Record<number, number[]>;
} = {}) {
  freezeNow(new Date(2026, 11, 2, 11, 0));
  const srv = tasksServer({ issues: opts.issues ?? ISSUES.map((i) => structuredClone(i)), mrs: opts.mrs, notes: opts.notes, allowed: opts.allowed });
  const f = await withServer(opts.settings ?? S, { ...srv.routes, ...opts.extra });
  const user = userEvent.setup();
  const ctx = makeCtx({
    settings: opts.settings ?? S,
    sprint: { sprint: { number: 103 }, version: { name: '3.9.96' } } as never,
  });
  renderWithToast(<Tasks ctx={ctx} />);
  return { srv, f, user, ctx };
}

const row = (id: number): HTMLElement => screen.getByTestId(`task-${id}`);

describe('popup — таски', () => {
  it('групи за тим, на кому м’яч; лічильник у вкладці; кілька проєктів — підписані', async () => {
    await open();
    await screen.findByText('#58666');
    const groups = screen.getAllByRole('region').map((s) => [s.querySelector('h2')?.textContent, ...within(s).getAllByText(/^#\d+$/).map((e) => e.textContent)]);
    expect(groups).toEqual([['В роботі · 1', '#58700'], ['Чекає на інших · 1', '#58701'], ['Далі · 2', '#58702', '#58666']]);
    expect(within(row(58702)).getByText('Dispatch')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Таски/ }).textContent).toContain('4');
  });

  it('екшени лише для відповідних статусів; головний — підписаною кнопкою', async () => {
    await open();
    await screen.findByText('#58666');
    expect(within(row(58666)).getByRole('button', { name: 'Взяти в роботу' }).textContent).toBe('Взяти в роботу');
    expect(within(row(58666)).queryByRole('button', { name: 'На код-рев’ю' })).toBeNull();
    expect(within(row(58700)).getByRole('button', { name: 'На код-рев’ю' })).toBeTruthy();
    expect(within(row(58701)).getByRole('button', { name: 'Ready for testing' })).toBeTruthy();
    expect(within(row(58702)).getByRole('button', { name: 'Взяти в роботу' })).toBeTruthy();
  });

  it('перша доступна дія — кнопкою, решта за «⋯»; там же «Відкрити в Redmine»', async () => {
    const base = TEAM_ACTIONS[0] as TaskAction;
    const actions = ['Перша', 'Друга'].map((name, i): TaskAction => ({ ...base, id: name, name, fromStatuses: [], changes: i ? [] : base.changes }));
    const { user } = await open({ settings: { ...S, tasks: { actions } }, allowed: { 58666: [6] } });
    await screen.findByText('#58666');
    // перехід «Першої» воркфлоу не пускає — головною стає «Друга»
    await waitFor(() => expect(within(row(58666)).queryByRole('button', { name: 'Перша' })).toBeNull());
    expect(within(row(58666)).getByRole('button', { name: 'Друга' })).toBeTruthy();
    const more = within(row(58666)).getByRole('button', { name: 'Інші дії' });
    await user.click(more);
    const panel = within(screen.getByRole('group', { name: 'Інші дії' }));
    expect(panel.getByRole('button', { name: 'Перша' }).getAttribute('aria-disabled')).toBe('true');
    await user.click(panel.getByRole('button', { name: 'Відкрити в Redmine' }));
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: 'https://r.test/issues/58666' });
    await user.click(more);
    expect(screen.queryByRole('group', { name: 'Інші дії' })).toBeNull();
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

  it('MR не знайдено — нічого не записано, форма для посилань вручну; вставлене йде в поле', async () => {
    const { user, srv, f } = await open();
    await screen.findByText('#58700');
    await user.click(within(row(58700)).getByRole('button', { name: 'На код-рев’ю' }));
    expect(await screen.findByText('MR для #58700 не знайдено — встав посилання вручну')).toBeTruthy();
    expect(srv.puts).toEqual([]);
    const links = screen.getByLabelText('PR||MR') as HTMLTextAreaElement;
    expect(document.activeElement).toBe(links);
    expect(screen.getByText('PR||MR — MR не знайдено, встав посилання (кожне з нового рядка)')).toBeTruthy();
    await user.type(links, 'https://gl.test/mr/9');
    const searches = (): number => f.calls.filter((c) => c.url.searchParams.has('search')).length;
    const searchesBefore = searches();
    await user.click(screen.getByRole('button', { name: 'Застосувати' }));
    expect(await screen.findByText(/#58700 · На код-рев’ю: Статус → Code Review, PR\|\|MR → https:\/\/gl.test\/mr\/9/)).toBeTruthy();
    expect(srv.puts[0]?.body).toEqual({ issue: { status_id: 4, custom_fields: [{ id: 13, value: 'https://gl.test/mr/9' }] } });
    // ручні посилання — GitLab більше не питаємо
    expect(searches()).toBe(searchesBefore);
  });

  it('MR не знайдено, поле лишили порожнім — лише статус і попередження', async () => {
    const { user, srv } = await open();
    await screen.findByText('#58700');
    await user.click(within(row(58700)).getByRole('button', { name: 'На код-рев’ю' }));
    await screen.findByLabelText('PR||MR');
    await user.click(screen.getByRole('button', { name: 'Застосувати' }));
    expect(await screen.findByText(/Статус → Code Review · MR не знайдено/)).toBeTruthy();
    expect(srv.puts[0]?.body).toEqual({ issue: { status_id: 4 } });
  });

  it('змерджені MR теж підставляються', async () => {
    const { user, srv } = await open({ mrs: [{ iid: 3, title: 'Feature #58700', source_branch: 'a', web_url: 'https://gl.test/mr/3', state: 'merged' }] });
    await screen.findByText('#58700');
    await user.click(within(row(58700)).getByRole('button', { name: 'На код-рев’ю' }));
    await screen.findByText(/PR\|\|MR → https:\/\/gl.test\/mr\/3/);
    expect(srv.puts[0]?.body).toEqual({ issue: { status_id: 4, custom_fields: [{ id: 13, value: 'https://gl.test/mr/3' }] } });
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

  it('воркфлоу не дозволяє перехід — кнопка сіра з підказкою, клік лише пояснює', async () => {
    const { user, srv, f } = await open({ allowed: { 58666: [2, 6], 58700: [3, 4] } });
    await screen.findByText('#58666');
    const start = within(row(58666)).getByRole('button', { name: 'Взяти в роботу' });
    await waitFor(() => expect(start.getAttribute('aria-disabled')).toBe('true'));
    expect(start.title).toBe('Взяти в роботу — Redmine не дозволяє перехід «To Do» → «In Progress»');
    expect(start.getAttribute('aria-expanded')).toBeNull();
    await user.click(start);
    expect(await screen.findByText('#58666 · Взяти в роботу: Redmine не дозволяє перехід «To Do» → «In Progress»')).toBeTruthy();
    expect(srv.puts).toEqual([]);
    // дозволений перехід — звичайна кнопка
    expect(within(row(58700)).getByRole('button', { name: 'На код-рев’ю' }).getAttribute('aria-disabled')).toBeNull();
    // «Перезавантажити всі дані» перепитує й дозволені переходи
    const before = f.calls.length;
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    await user.click(screen.getByRole('menuitem', { name: /Перезавантажити всі дані/ }));
    await waitFor(() => expect(f.calls.slice(before).some((c) => c.url.searchParams.get('include') === 'allowed_statuses')).toBe(true));
  });

  it('напряму не пускає, а через проміжний статус — так: два записи поспіль', async () => {
    const a: TaskAction = { ...(S.tasks.actions.find((x) => x.name === 'Взяти в роботу') as TaskAction), via: 'Code Review' };
    const { user, srv } = await open({ settings: { ...S, tasks: { actions: [a] } }, allowed: { 58666: [4] } });
    await screen.findByText('#58666');
    const start = within(row(58666)).getByRole('button', { name: 'Взяти в роботу' });
    await waitFor(() => expect(start.getAttribute('aria-disabled')).toBeNull());
    await user.click(start);
    await waitFor(() => expect(srv.puts).toHaveLength(2));
    expect(JSON.stringify(srv.puts[0])).toContain('"status_id":4');
    expect(JSON.stringify(srv.puts[1])).toContain('"status_id":3');
  });

  it('проміжний крок пройшов, а решта — ні: тост пояснює, де лишилась задача', async () => {
    const a: TaskAction = { ...(S.tasks.actions.find((x) => x.name === 'Взяти в роботу') as TaskAction), via: 'Code Review' };
    let n = 0;
    const { user } = await open({
      settings: { ...S, tasks: { actions: [a] } }, allowed: { 58666: [4] },
      extra: { 'PUT /issues/*': () => (n++ ? new Response(JSON.stringify({ errors: ['Потрібна оцінка'] }), { status: 422 }) : new Response(null, { status: 204 })) },
    });
    await screen.findByText('#58666');
    const start = within(row(58666)).getByRole('button', { name: 'Взяти в роботу' });
    await waitFor(() => expect(start.getAttribute('aria-disabled')).toBeNull());
    await user.click(start);
    expect(await screen.findByText('#58666 переведено в «Code Review», але далі не вдалося: Потрібна оцінка')).toBeTruthy();
  });

  it('{input} у тексті: поле з підставленим значенням, текст довкола — підказкою; MR — з GitLab у textarea', async () => {
    const a: TaskAction = {
      id: 'n', name: 'Нотатка', icon: 'send', type: 'update', fromStatuses: [], confirm: false, enabled: true,
      changes: [
        { field: { kind: 'std', field: 'notes' }, value: { kind: 'value', value: 'Зібрано в {input;type:version}, MR: {input;type:mr}' } },
        { field: { kind: 'custom', name: 'Server version' }, value: { kind: 'value', value: '{input;type:sprint}' } },
      ],
    };
    const { user, srv } = await open({
      settings: { ...S, tasks: { actions: [a] } },
      mrs: [{ iid: 1, title: 'Feature #58666', source_branch: 'a', web_url: 'https://gl.test/mr/1' }],
    });
    await screen.findByText('#58666');
    await user.click(within(row(58666)).getByRole('button', { name: 'Нотатка' }));
    const ver = screen.getByLabelText('Коментар (1)') as HTMLInputElement;
    const mr = screen.getByLabelText('Коментар (2)') as HTMLTextAreaElement;
    expect(mr.tagName).toBe('TEXTAREA');
    expect(ver.value).toBe('3.9.96.');
    await waitFor(() => expect(mr.value).toBe('https://gl.test/mr/1'));
    // одне поле в значенні з текстом довкола — підказка; одне без тексту — без
    expect((screen.getByLabelText('Server version') as HTMLInputElement).value).toBe('103');
    expect(screen.getByLabelText('Server version').closest('label')?.textContent).toBe('Server version');
    await user.type(ver, '15');
    await user.type(mr, ' ');
    await user.click(screen.getByRole('button', { name: 'Застосувати' }));
    await screen.findByText(/#58666 · Нотатка/);
    expect(srv.puts[0]?.body).toEqual({
      issue: { notes: 'Зібрано в 3.9.96.15, MR: https://gl.test/mr/1', custom_fields: [{ id: 14, value: '103' }] },
    });
  });

  it('одне {input} з текстом довкола — текст підказкою біля назви; GitLab не відповів — MR порожньо', async () => {
    const a: TaskAction = {
      id: 'n', name: 'Нотатка', icon: 'send', type: 'update', fromStatuses: [], confirm: false, enabled: true,
      changes: [
        { field: { kind: 'std', field: 'notes' }, value: { kind: 'value', value: 'Готово: {input;type:mr}' } },
        { field: { kind: 'custom', name: 'Server version' }, value: { kind: 'value', value: '{input;type:mr;default:—}' } },
      ],
    };
    const { user } = await open({ settings: { ...S, tasks: { actions: [a] } }, extra: { 'GET /api/v4/merge_requests': () => new Response('', { status: 500 }) } });
    await screen.findByText('#58666');
    await user.click(within(row(58666)).getByRole('button', { name: 'Нотатка' }));
    const mr = screen.getByLabelText('Коментар') as HTMLTextAreaElement;
    expect(mr.closest('label')?.textContent).toContain('· Готово: ‹MR›');
    await waitFor(() => expect(mr.closest('label')?.querySelector('svg')).toBeNull());
    expect(mr.value).toBe('');
    expect((screen.getByLabelText('Server version') as HTMLTextAreaElement).value).toBe('—');
  });

  it('екшен без змін — «змінювати нічого»', async () => {
    const noop: TaskAction = { ...(TEAM_ACTIONS[0] as TaskAction), id: 'n', name: 'Нічого', fromStatuses: [], changes: [] };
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

  it('пошук за номером/назвою; «нічого не знайдено»', async () => {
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

  it('порожньо — «Відкритих тасок немає»; хедер як на «Сьогодні»: дзвіночок, у меню — перезавантаження і налаштування екшенів', async () => {
    const { user, f } = await open({ issues: [] });
    expect(await screen.findByText('Відкритих тасок немає')).toBeTruthy();
    const before = f.calls.length;
    expect(screen.getByRole('button', { name: 'Сповіщення' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    await user.click(screen.getByRole('menuitem', { name: /Перезавантажити всі дані/ }));
    await waitFor(() => expect(f.calls.slice(before).some((c) => c.url.pathname === '/issues.json')).toBe(true));
    await user.click(screen.getByRole('button', { name: 'Ще' }));
    await user.click(screen.getByRole('menuitem', { name: /Налаштувати екшени/ }));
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

  it('без спринту поле версії порожнє; кольори статусів', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    const issues = [myIssue(1, 'A', 4), { ...myIssue(2, 'B', 1), status: { id: 77, name: 'Blocked' } }, { ...myIssue(3, 'C', 1), status: { id: 78, name: 'Testing' } }];
    await withServer(S, tasksServer({ issues }).routes);
    const user = userEvent.setup();
    renderWithToast(<Tasks ctx={makeCtx({ settings: S })} />);
    await user.click(within(await screen.findByText('#1').then(() => row(1))).getByRole('button', { name: 'Ready for testing' }));
    expect((screen.getByLabelText('Server version') as HTMLInputElement).value).toBe('');
    expect(screen.getByText('Blocked').className).toContain('text-urgent');
    expect(screen.getByText('Testing').className).toContain('text-good');
  });
});

describe('popup — екшен «Залогувати час»', () => {
  it('є біля кожної моєї таски й відкриває форму логування з поверненням на «Таски»', async () => {
    const { user, ctx } = await open();
    await screen.findByText('#58666');
    for (const id of [58666, 58700, 58701, 58702]) expect(within(row(id)).getByRole('button', { name: 'Залогувати час' })).toBeTruthy();
    await user.click(within(row(58700)).getByRole('button', { name: 'Залогувати час' }));
    expect(ctx.go.details).toHaveBeenCalledWith(expect.objectContaining({ id: 58700 }), undefined, 'tasks');
  });
});

describe('popup — таски на команду', () => {
  it('задачі на групу — окремим згорнутим блоком без екшенів; лічильник вкладки — лише мої', async () => {
    const issues = [myIssue(1, 'Моя', 2), myIssue(2, 'Командна', 2, [1, 'PortX'], undefined, TEAM), myIssue(3, 'Ще командна', 3, [2, 'Dispatch'], undefined, TEAM)];
    const { user } = await open({ issues });
    await screen.findByText('#1');
    expect(screen.getByRole('tab', { name: /Таски/ }).textContent).toContain('1');
    expect(screen.queryByText('#2')).toBeNull();
    const toggle = screen.getByRole('button', { name: /На команду/ });
    expect(toggle.textContent).toContain('2');
    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    // екшенів і логування немає — лише «Взяти на себе»
    expect(within(row(2)).queryByRole('button', { name: 'Залогувати час' })).toBeNull();
    expect(within(row(2)).queryByRole('button', { name: 'Взяти в роботу' })).toBeNull();
    expect(within(row(2)).getByRole('button', { name: 'Взяти на себе' })).toBeTruthy();
    expect(within(row(1)).getByRole('button', { name: 'Взяти в роботу' })).toBeTruthy();
    // стан запам’ятовується
    expect(await loadTeamOpen()).toBe(true);
    await user.click(toggle);
    expect(screen.queryByText('#2')).toBeNull();
    expect(await loadTeamOpen()).toBe(false);
  });

  it('на мені нічого, на команду є — «Відкритих тасок немає» і блок команди', async () => {
    await open({ issues: [myIssue(2, 'Командна', 2, [1, 'PortX'], undefined, TEAM)] });
    expect(await screen.findByText('Відкритих тасок немає')).toBeTruthy();
    expect(screen.getByRole('button', { name: /На команду/ })).toBeTruthy();
  });

  it('пошук фільтрує і командні; розгорнутий стан з минулого разу', async () => {
    await saveTeamOpen(true);
    const issues = [...Array.from({ length: 6 }, (_, i) => myIssue(100 + i, 'Моя ' + i, 2)), myIssue(200, 'Командна', 2, [1, 'PortX'], undefined, TEAM)];
    const { user } = await open({ issues });
    expect(await screen.findByText('#200')).toBeTruthy();
    await user.type(screen.getByLabelText('Пошук тасок'), '#100');
    expect(screen.queryByText('#200')).toBeNull();
    expect(screen.queryByRole('button', { name: /На команду/ })).toBeNull();
  });
});

describe('popup — вкладки Сьогодні / Таски', () => {
  it('лічильник моїх тасок видно й на вкладці «Сьогодні» (командні не рахуються)', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    const issues = [...ISSUES.map((i) => structuredClone(i)), myIssue(58800, 'Командна', 1, [1, 'PortX'], '2026-12-01T10:00:00Z', TEAM)];
    await withServer(S, { ...redmineServer().routes, ...tasksServer({ issues }).routes });
    renderWithToast(<App />);
    const tab = await screen.findByRole('tab', { name: /Таски/ });
    expect(screen.getByRole('tab', { name: 'Сьогодні' }).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(tab.textContent).toBe('Таски4'));
  });

  it('збій завантаження тасок на «Сьогодні» — вкладка без лічильника', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    await withServer(S, { ...redmineServer().routes, 'GET /users/current.json': () => new Response('', { status: 500 }) });
    renderWithToast(<App />);
    await screen.findByText('Цей тиждень');
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByRole('tab', { name: /Таски/ }).textContent).toBe('Таски');
  });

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
    await user.click(screen.getByRole('tab', { name: 'Сьогодні' }));
    expect(screen.getByRole('tab', { name: 'Сьогодні' }).getAttribute('aria-selected')).toBe('true');
    expect(await loadPopupTab()).toBe('time');
  });

  it('таски: свіжі при першому відкритті вкладки, повторний захід без закриття popup — з кешу', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    const f = await withServer(S, { ...redmineServer().routes, ...tasksServer({ issues: ISSUES.map((i) => structuredClone(i)) }).routes });
    const issuesCalls = (): number => f.calls.filter((c) => c.url.pathname === '/issues.json' && c.url.searchParams.get('assigned_to_id') === 'me').length;
    const user = userEvent.setup();
    const { unmount } = renderWithToast(<App />);
    await user.click(await screen.findByRole('tab', { name: /Таски/ }));
    await screen.findByText('#58666');
    await new Promise((r) => setTimeout(r, 20));
    expect(issuesCalls()).toBe(1); // кеш порожній → запит; щойно отримане свіже — вдруге не тягнемо
    unmount();

    // нове відкриття через 2 хв — кеш застарів, тягнемо свіже
    freezeNow(new Date(2026, 11, 2, 11, 2));
    renderWithToast(<App />);
    await screen.findByText('#58666');
    await waitFor(() => expect(issuesCalls()).toBe(2));
    // повторний захід на вкладку без закриття popup — з кешу, навіть якщо вийшов TTL «свіжості»
    freezeNow(new Date(2026, 11, 2, 11, 4));
    await user.click(screen.getByRole('tab', { name: 'Сьогодні' }));
    await user.click(await screen.findByRole('tab', { name: /Таски/ }));
    await screen.findByText('#58666');
    await new Promise((r) => setTimeout(r, 20));
    expect(issuesCalls()).toBe(2);
  });

  it('збережена вкладка «Сьогодні» — відкриваємось на огляді', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    await savePopupTab('time');
    await withServer(S, { ...redmineServer().routes, ...tasksServer({ issues: ISSUES.map((i) => structuredClone(i)) }).routes });
    renderWithToast(<App />);
    expect(await screen.findByRole('tab', { name: 'Сьогодні' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Сьогодні' }).getAttribute('aria-selected')).toBe('true');
  });
});

describe('popup — коментарі в MR на тасках у рев’ю', () => {
  const mr = (iid: number, title: string, notes = 1): MR => ({
    iid, title, source_branch: 'f/x', web_url: `https://gl.test/g/p/-/merge_requests/${iid}`, project_id: 9, user_notes_count: notes,
  });

  it('бейдж з кількістю і новими; клік відкриває MR і знімає «нові»; на In Progress — немає', async () => {
    const { user } = await open({
      mrs: [mr(1, 'Feature #58701 - Звіт', 3), mr(2, 'Feature #58700 - Офлайн', 2)],
      notes: {
        1: [note(1, 'vlad', '2026-12-01T10:00:00Z'), note(2, 'ivan', '2026-12-01T11:00:00Z'), note(3, 'olga', '2026-12-01T12:00:00Z', { resolvable: true })],
        2: [note(4, 'vlad', '2026-12-01T10:00:00Z')],
      },
    });
    await screen.findByText('#58701');
    const chip = await within(row(58701)).findByRole('button', { name: /MR !1/ });
    expect(chip.getAttribute('aria-label')).toBe('MR !1 · коментарів: 3 · нових: 2 · невирішених: 1');
    expect(chip.textContent).toBe('3· +2 нов.');
    expect(within(row(58700)).queryByRole('button', { name: /MR !/ })).toBeNull();

    await user.click(chip);
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: 'https://gl.test/g/p/-/merge_requests/1' });
    await waitFor(() => expect(chip.textContent).toBe('3· 1 невир.'));
    expect(chip.getAttribute('aria-label')).toBe('MR !1 · коментарів: 3 · невирішених: 1');
  });

  it('кілька MR — номер у бейджі; без нових і невирішених — лише кількість', async () => {
    await open({
      mrs: [mr(1, 'Feature #58701 - A'), mr(2, 'Feature #58701 - B')],
      notes: { 1: [note(1, 'ivan', '2026-12-01T10:00:00Z')], 2: [note(2, 'ivan', '2026-12-01T10:00:00Z')] },
    });
    await screen.findByText('#58701');
    const chip = await within(row(58701)).findByRole('button', { name: /MR !2/ });
    expect(chip.textContent).toBe('!21');
    expect(within(row(58701)).getByRole('button', { name: /MR !1/ })).toBeTruthy();
  });

  it('збій GitLab не ламає список тасок', async () => {
    await open({ extra: { 'GET /api/v4/merge_requests': () => new Response('', { status: 500 }) } });
    await screen.findByText('#58701');
    await new Promise((r) => setTimeout(r, 0));
    expect(within(row(58701)).queryByRole('button', { name: /MR !/ })).toBeNull();
  });
});

describe('popup — заповнені поля й виконавець з поля', () => {
  const testing: TaskAction = {
    id: 't', name: 'У тест', icon: 'test', type: 'update', fromStatuses: [], confirm: false, enabled: true,
    changes: [
      { field: { kind: 'custom', name: 'Server version' }, value: { kind: 'value', value: '{input;type:text}' } },
      { field: { kind: 'std', field: 'assignee' }, value: { kind: 'field', name: 'Testers' } },
    ],
  };
  const settings: Settings = { ...S, tasks: { actions: [testing] } };
  const issue = (version: string, testers: string[]): typeof ISSUES[number] => ({
    ...structuredClone(ISSUES[0]!),
    custom_fields: [{ id: 14, name: 'Server version', value: version }, { id: 16, name: 'Testers', value: testers, multiple: true }],
  });

  it('поле заповнене — форми немає; кілька тестувальників — вибір людини', async () => {
    const { srv, user } = await open({ settings, issues: [issue('3.9.96.1', ['5', '7'])] });
    await screen.findByText('#58666');
    await user.click(within(row(58666)).getByRole('button', { name: 'У тест' }));
    const who = await screen.findByRole('combobox', { name: 'Призначено' });
    expect(screen.queryByRole('textbox', { name: 'Server version' })).toBeNull();
    expect(screen.getByText('вже заповнено — не чіпаю')).toBeTruthy();
    expect(srv.puts).toHaveLength(0);
    await user.selectOptions(who, '7');
    await user.click(screen.getByRole('button', { name: 'Застосувати' }));
    await waitFor(() => expect(srv.puts[0]?.body).toEqual({ issue: { assigned_to_id: 7 } }));
  });

  it('без зміни вибору — перша людина', async () => {
    const { srv, user } = await open({ settings, issues: [issue('1', ['5', '7'])] });
    await screen.findByText('#58666');
    await user.click(within(row(58666)).getByRole('button', { name: 'У тест' }));
    await screen.findByRole('combobox', { name: 'Призначено' });
    await user.click(screen.getByRole('button', { name: 'Застосувати' }));
    await waitFor(() => expect(srv.puts[0]?.body).toEqual({ issue: { assigned_to_id: 5 } }));
  });

  it('свіжу задачу не вдалося прочитати — помилка, нічого не записано', async () => {
    const { srv, user } = await open({
      settings, issues: [issue('', [])],
      extra: { 'GET /issues/*': () => new Response('', { status: 404 }) },
    });
    await screen.findByText('#58666');
    await user.click(within(row(58666)).getByRole('button', { name: 'У тест' }));
    await waitFor(() => expect(document.body.textContent).toMatch(/не знайдено/i));
    expect(screen.queryByRole('button', { name: 'Застосувати' })).toBeNull();
    expect(srv.puts).toHaveLength(0);
  });
});

describe('popup — вибір людини у вже відкритій формі', () => {
  it('підтвердження, потім вибір людини — відповіді форми не губляться', async () => {
    const action: TaskAction = {
      id: 'c', name: 'У тест', icon: 'test', type: 'update', fromStatuses: [], confirm: true, enabled: true,
      changes: [{ field: { kind: 'std', field: 'assignee' }, value: { kind: 'field', name: 'Testers' } }],
    };
    const task = { ...structuredClone(ISSUES[0]!), custom_fields: [{ id: 16, name: 'Testers', value: ['5', '7'], multiple: true }] };
    const { srv, user } = await open({ settings: { ...S, tasks: { actions: [action] } }, issues: [task] });
    await screen.findByText('#58666');
    await user.click(within(row(58666)).getByRole('button', { name: 'У тест' }));
    await user.click(await screen.findByRole('button', { name: 'Застосувати' }));
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Призначено' }), '7');
    await user.click(screen.getByRole('button', { name: 'Застосувати' }));
    await waitFor(() => expect(srv.puts[0]?.body).toEqual({ issue: { assigned_to_id: 7 } }));
  });
});
