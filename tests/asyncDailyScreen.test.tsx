// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { browser } from 'wxt/browser';
import userEvent from '@testing-library/user-event';
import AsyncDaily from '../entrypoints/popup/AsyncDaily';
import type { Issue, TimeEntry } from '../types/redmine';
import { entry } from './helpers';
import { json, redmineServer, type Handler } from './fakeRedmine';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';
import { makeCtx } from './popupCtx';

const iss = (id: number, subject: string, status = 'Testing', assignee = 5): Issue => ({
  id, subject, tracker: { id: 2, name: 'Feature' }, project: { id: 1, name: 'APM' }, status: { id: 3, name: status },
  updated_on: '', assigned_to: { id: assignee, name: 'X' },
});

const WORK = iss(100, 'Звіти');
const DAILY = iss(200, 'Daily Meetings S103');
const PROGRESS = iss(300, 'Роутер', 'In Progress');
const TEAM_PROGRESS = iss(301, 'Командна', 'In Progress', 40);
const OTHER = iss(400, 'Чужа задача', 'Testing', 40);

const ENTRIES: TimeEntry[] = [
  { ...entry('2026-12-01', 2, { issue: 100, comments: 'вичитувала умову' }), created_on: '2026-12-01T08:00:00Z' },
  { ...entry('2026-12-01', 0.5, { issue: 200, comments: 'Daily' }), created_on: '2026-12-01T07:00:00Z' },
];

class FakeClipboardItem {
  constructor(public items: Record<string, Blob>) {}
}

async function open(opts: { routes?: Record<string, Handler>; entries?: TimeEntry[] } = {}) {
  freezeNow(new Date(2026, 11, 2, 11, 0));
  const srv = redmineServer({ entries: opts.entries ?? ENTRIES, issues: [WORK, DAILY, PROGRESS, OTHER] });
  const base = srv.routes['GET /issues.json'] as Handler;
  await withServer(CONFIGURED, {
    ...srv.routes,
    'GET /issues.json': (c) => (c.url.searchParams.get('assigned_to_id') === 'me'
      ? json({ issues: [PROGRESS, TEAM_PROGRESS, WORK], total_count: 3 })
      : base(c)),
    ...opts.routes,
  });
  const user = userEvent.setup(); // до підміни буфера: user-event ставить свій
  const write = vi.fn(async (_items: FakeClipboardItem[]) => undefined);
  vi.stubGlobal('ClipboardItem', FakeClipboardItem);
  Object.defineProperty(navigator, 'clipboard', { value: { write }, configurable: true });
  const ctx = makeCtx();
  renderWithToast(<AsyncDaily ctx={ctx} date="2026-12-01" onBack={ctx.go.overview} />);
  return { write, ctx, user };
}

const preview = (): string => screen.getByLabelText('Прев’ю').textContent as string;

describe('AsyncDaily — екран', () => {
  it('задачі дня з галочками, мітинг вимкнено; план — лише мої In Progress; копіює HTML і текст', async () => {
    const { write, ctx, user } = await open();
    expect(screen.getByText('за вт 01.12')).toBeTruthy();
    await screen.findByText('Feature #100: Звіти - APM - Redmine');
    expect(screen.getByRole('checkbox', { name: '#200' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('checkbox', { name: '#100' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(/0.5 год · мітинг · Daily/)).toBeTruthy();
    await waitFor(() => expect(preview()).toContain('План на сьогодні:\n#300 Роутер'));
    expect(preview()).not.toContain('Командна');
    expect(preview()).not.toContain('Daily Meetings');
    expect(preview()).toContain('Статус: вичитувала умову');
    expect(screen.getByText('1 задача · план: 1')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Копіювати/ }));
    await screen.findByText('AsyncDaily скопійовано');
    const item = write.mock.calls[0]![0][0]!;
    expect(await item.items['text/plain']!.text()).toBe(preview());
    expect(await item.items['text/html']!.text()).toContain('<a href="https://r.test/issues/100">#100</a> Звіти');

    // увімкнути мітинг, вимкнути задачу
    await user.click(screen.getByLabelText('#200'));
    await user.click(screen.getByLabelText('#100'));
    expect(preview()).toContain('Daily Meetings S103');
    expect(preview()).not.toContain('Звіти');
    // помилковий клік — повторний клік повертає як було
    await user.click(screen.getByLabelText('#200'));
    expect(screen.getByRole('checkbox', { name: '#200' }).getAttribute('aria-checked')).toBe('false');
    expect(preview()).not.toContain('Daily Meetings');
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(ctx.go.overview).toHaveBeenCalled();
  });

  it('статус, блокери й план редагуються; чернетка дня зберігається й повертається; чужий день — без чернетки', async () => {
    const { user } = await open();
    const status = (await screen.findByLabelText('Статус #100')) as HTMLTextAreaElement;
    expect(status.value).toBe('вичитувала умову');
    // вимкнена задача — без полів
    expect(screen.queryByLabelText('Статус #200')).toBeNull();
    await user.clear(status);
    await user.type(status, 'Я вичитав умову');
    await user.type(screen.getByLabelText('Блокери #100'), 'немає доступу');
    await user.type(await screen.findByLabelText('План #300'), 'доробити');
    expect(preview()).toBe([
      'Задача: #100 Звіти', 'Статус: Я вичитав умову', 'Блокери: немає доступу',
      '---', 'План на сьогодні:', '#300 Роутер — доробити',
    ].join('\n'));
    await waitFor(async () => expect((await browser.storage.local.get('asyncDailyDraft')).asyncDailyDraft).toEqual({
      date: '2026-12-01', status: { 100: 'Я вичитав умову' }, blockers: { 100: 'немає доступу' }, plan: { 300: 'доробити' },
      picked: {}, planPicked: {}, added: [], planAdded: [],
    }));

    cleanup();
    renderWithToast(<AsyncDaily ctx={makeCtx()} date="2026-12-01" onBack={vi.fn()} />);
    expect(((await screen.findByLabelText('Статус #100')) as HTMLTextAreaElement).value).toBe('Я вичитав умову');
    expect((screen.getByLabelText('Блокери #100') as HTMLInputElement).value).toBe('немає доступу');
    expect(((await screen.findByLabelText('План #300')) as HTMLInputElement).value).toBe('доробити');

    cleanup();
    renderWithToast(<AsyncDaily ctx={makeCtx()} date="2026-11-30" onBack={vi.fn()} />);
    expect(await screen.findByText('За цей день немає записів на задачі')).toBeTruthy();
    expect(((await screen.findByLabelText('План #300')) as HTMLInputElement).value).toBe('');
  });

  it('пошук додає будь-яку задачу в звіт і в план; копіювання між блоками; галочки плану; прибрати додану', async () => {
    const { user } = await open();
    await screen.findByLabelText('Статус #100');
    const toReport = screen.getByLabelText('Додати задачу в звіт');
    // задачі, що вже є в блоці, у результатах не показуються
    await user.type(toReport, 'Звіти');
    expect(await screen.findByText('Нічого не знайдено')).toBeTruthy();
    await user.clear(toReport);
    expect(screen.queryByText('Нічого не знайдено')).toBeNull();
    // чужа задача за номером → у звіт, статус порожній
    await user.type(toReport, '#400');
    await user.click(await screen.findByRole('button', { name: 'Feature #400: Чужа задача - APM - Redmine' }));
    expect((toReport as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Статус #400') as HTMLTextAreaElement).value).toBe('');
    await user.type(screen.getByLabelText('Статус #400'), 'Я допоміг');
    expect(preview()).toContain('Задача: #400 Чужа задача\nСтатус: Я допоміг');

    // зі звіту в план (копія: у звіті лишається)
    await user.click(screen.getByRole('button', { name: 'Додати #400 у план' }));
    await user.type(screen.getByLabelText('План #400'), 'дописати');
    expect(preview()).toContain('Статус: Я допоміг');
    expect(preview()).toContain('#300 Роутер\n#400 Чужа задача — дописати');
    // In Progress можна зняти галочкою — без поля й без рядка в плані
    await user.click(screen.getAllByRole('checkbox', { name: '#300' })[0]!);
    expect(screen.queryByLabelText('План #300')).toBeNull();
    expect(preview()).not.toContain('#300');
    // з плану в задачі: In Progress задача з’являється у звіті вибраною
    await user.click(screen.getByRole('button', { name: 'Додати #300 у задачі' }));
    expect(preview()).toContain('Задача: #300 Роутер\nСтатус: ');
    // повторна копія вже наявної задачі — без дубля, галочка знову стоїть
    await user.click(screen.getByLabelText('Статус #100'));
    await user.click(screen.getByRole('checkbox', { name: '#100' }));
    await user.click(screen.getByRole('button', { name: 'Додати #100 у план' }));
    await user.click(screen.getByRole('button', { name: 'Додати #300 у план' }));
    expect(screen.getAllByRole('checkbox', { name: '#300' })).toHaveLength(2);
    expect(screen.getAllByRole('checkbox', { name: '#300' })[1]!.getAttribute('aria-checked')).toBe('true');

    // у план пошуком за назвою; прибрати додану хрестиком
    await user.type(screen.getByLabelText('Додати задачу в план'), 'Daily');
    await user.click(await screen.findByRole('button', { name: 'Feature #200: Daily Meetings S103 - APM - Redmine' }));
    expect(screen.getAllByRole('checkbox', { name: '#200' })).toHaveLength(2);
    await user.click(screen.getAllByRole('button', { name: 'Прибрати #400' })[0]!);
    expect(screen.queryByLabelText('Статус #400')).toBeNull();
    expect(screen.getByLabelText('План #400')).toBeTruthy();
    await user.click(screen.getAllByRole('button', { name: 'Прибрати #400' })[0]!);
    expect(screen.queryByLabelText('План #400')).toBeNull();
    // In Progress у плані прибрати не можна (лише галочкою); копія #300 у звіті — можна
    expect(screen.getAllByRole('button', { name: 'Прибрати #300' })).toHaveLength(1);
  });

  it('збій пошуку — «Нічого не знайдено»; стара чернетка без нових полів читається', async () => {
    await browser.storage.local.set({ asyncDailyDraft: { date: '2026-12-01', status: { 100: 'старий' }, blockers: {}, plan: {} } });
    // пошук за назвою падає; решта запитів задач — як звичайно
    const { user } = await open({ routes: { 'GET /issues.json': ({ url }) => (url.searchParams.has('subject')
      ? new Response('', { status: 500 })
      : json({ issues: [WORK, DAILY], total_count: 2 })) } });
    expect(((await screen.findByLabelText('Статус #100')) as HTMLTextAreaElement).value).toBe('старий');
    await user.type(screen.getByLabelText('Додати задачу в план'), 'роутер');
    expect(await screen.findByText('Нічого не знайдено')).toBeTruthy();
  });

  it('день без записів — задачу можна додати пошуком', async () => {
    const { user } = await open({ entries: [] });
    await screen.findByText('За цей день немає записів на задачі');
    await user.type(screen.getByLabelText('Додати задачу в звіт'), '400');
    await user.click(await screen.findByRole('button', { name: 'Feature #400: Чужа задача - APM - Redmine' }));
    expect(screen.queryByText('За цей день немає записів на задачі')).toBeNull();
    expect(preview()).toContain('Задача: #400 Чужа задача');
  });

  it('нічого не обрано і плану немає — копіювати нічого', async () => {
    const { user } = await open({ routes: { 'GET /users/current.json': () => new Response('', { status: 500 }) } });
    await screen.findByText('Feature #100: Звіти - APM - Redmine');
    await user.click(screen.getByLabelText('#100'));
    expect(screen.queryByLabelText('Прев’ю')).toBeNull();
    expect((screen.getByRole('button', { name: /Копіювати/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('0 задач')).toBeTruthy();
  });

  it('день без записів на задачі — підказка', async () => {
    await open({ entries: [entry('2026-12-01', 1)] });
    expect(await screen.findByText('За цей день немає записів на задачі')).toBeTruthy();
  });

  it('збій Redmine — помилка; збій буфера — тост з помилкою', async () => {
    await open({ routes: { 'GET /time_entries.json': () => new Response('', { status: 401 }) } });
    expect((await screen.findByRole('alert')).textContent).toMatch(/ключ/i);
  });

  it('буфер недоступний — тост з помилкою', async () => {
    const { write, user } = await open();
    write.mockRejectedValueOnce(new Error('denied'));
    await screen.findByText('Feature #100: Звіти - APM - Redmine');
    await user.click(screen.getByRole('button', { name: /Копіювати/ }));
    expect(await screen.findByText(/Не вдалося скопіювати/)).toBeTruthy();
  });
});
