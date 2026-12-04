// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LogDetails, LogPick } from '../entrypoints/popup/LogFlow';
import Tasks from '../entrypoints/popup/Tasks';
import { loadPinned, togglePinned } from '../lib/storage';
import type { Issue } from '../types/redmine';
import { fakeBrowser } from './fakeBrowser';
import { entry } from './helpers';
import { issue, json, redmineServer, type Handler } from './fakeRedmine';
import { myIssue, tasksServer } from './fakeTasks';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';
import { makeCtx } from './popupCtx';

const REPORTS = issue(100, 'Сторінка звітів', [1, 'Bug']);
const CSV = issue(101, 'Імпорт CSV', [1, 'Bug']);
const OTHER = issue(500, 'Чужа задача', [1, 'Bug']);

const group = (title: string): HTMLElement => (screen.getByText(title).parentElement as HTMLElement);

describe('storage: закріплені задачі', () => {
  it('порожньо за замовчуванням; toggle додає в кінець і прибирає; сміття відкидається', async () => {
    expect(await loadPinned()).toEqual([]);
    expect(await togglePinned(5)).toEqual([5]);
    expect(await togglePinned(7)).toEqual([5, 7]);
    expect(await togglePinned(5)).toEqual([7]);
    await fakeBrowser.storage.local.set({ pinned: [1, 'x', null, 2] });
    expect(await loadPinned()).toEqual([1, 2]);
    await fakeBrowser.storage.local.set({ pinned: 'bad' });
    expect(await loadPinned()).toEqual([]);
  });
});

async function pick(pinned: number[], extra: Record<string, Handler> = {}) {
  freezeNow(new Date(2026, 11, 2, 11, 0));
  await fakeBrowser.storage.local.set({ pinned });
  const srv = redmineServer({ issues: [REPORTS, CSV, OTHER] });
  const base = srv.routes['GET /issues.json'] as Handler;
  const f = await withServer(CONFIGURED, {
    ...srv.routes,
    // «оновлені сьогодні» — порожньо, решта — фейковий сервер
    'GET /issues.json': (c) => (c.url.searchParams.has('assigned_to_id') || c.url.searchParams.has('author_id') ? json({ issues: [], total_count: 0 }) : base(c)),
    ...extra,
  });
  const ctx = makeCtx({ recent: [entry('2026-12-02', 2, { issue: 100 }), entry('2026-12-01', 1, { issue: 101 })] });
  renderWithToast(<LogPick ctx={ctx} />);
  return { f, ctx, user: userEvent.setup() };
}

describe('LogPick — закріплені', () => {
  it('без закріплених блоку немає', async () => {
    await pick([]);
    await screen.findByText('Нещодавні');
    expect(screen.queryByText('Закріплені')).toBeNull();
  });

  it('закріплені — першим блоком у порядку закріплення, з годинами за сьогодні, без дублів нижче', async () => {
    const { ctx, user } = await pick([500, 100]);
    const pinned = group(await screen.findByText('Закріплені').then((e) => e.textContent as string));
    await waitFor(() => expect(within(pinned).getAllByRole('button', { name: /^Відкріпити/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['Відкріпити #500', 'Відкріпити #100']));
    expect(within(pinned).getByText('2 год')).toBeTruthy();
    // #100 логував сьогодні, але він уже в закріплених
    expect(screen.queryByText('Вже логував сьогодні')).toBeNull();
    await user.click(within(pinned).getByText('Чужа задача'));
    expect(ctx.go.details).toHaveBeenCalledWith(expect.objectContaining({ id: 500 }), undefined);
    expect(ctx.go.details).toHaveBeenCalledTimes(1);
  });

  it('шпилька на рядку: закріпити → блок з’являється; відкріпити — зникає одразу', async () => {
    const { user } = await pick([]);
    await screen.findByText('Нещодавні');
    await user.click(within(group('Нещодавні')).getByRole('button', { name: 'Закріпити #101' }));
    expect(await loadPinned()).toEqual([101]);
    const pinned = group(await screen.findByText('Закріплені').then((e) => e.textContent as string));
    expect(within(pinned).getByText('Імпорт CSV')).toBeTruthy();
    await user.click(within(pinned).getByRole('button', { name: 'Відкріпити #101' }));
    await waitFor(() => expect(screen.queryByText('Закріплені')).toBeNull());
    expect(await loadPinned()).toEqual([]);
  });

  it('у пошуку теж можна закріпити', async () => {
    const { user } = await pick([]);
    await user.type(await screen.findByLabelText('Пошук задачі'), 'Чужа');
    const found = group(await screen.findByText('Знайдено', {}, { timeout: 2000 }).then((e) => e.textContent as string));
    await user.click(await within(found).findByRole('button', { name: 'Закріпити #500' }));
    expect(await loadPinned()).toEqual([500]);
  });

  it('збій завантаження закріплених — блоку немає, решта працює', async () => {
    const srv = redmineServer({ issues: [REPORTS, CSV] });
    const base = srv.routes['GET /issues.json'] as Handler;
    await pick([100], {
      'GET /issues.json': (c) => (c.url.searchParams.get('issue_id') === '100' ? new Response('', { status: 500 }) : base(c)),
    });
    await screen.findByText('Вже логував сьогодні');
    expect(screen.queryByText('Закріплені')).toBeNull();
  });
});

describe('LogDetails — шпилька в картці задачі', () => {
  it('закріплює і відкріплює обрану задачу', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    await withServer(CONFIGURED, redmineServer({ issues: [REPORTS] }).routes);
    const user = userEvent.setup();
    renderWithToast(<LogDetails ctx={makeCtx()} issue={REPORTS} />);
    await user.click(screen.getByRole('button', { name: 'Закріпити #100' }));
    expect(await loadPinned()).toEqual([100]);
    const btn = await screen.findByRole('button', { name: 'Відкріпити #100' });
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    await user.click(btn);
    await screen.findByRole('button', { name: 'Закріпити #100' });
    expect(await loadPinned()).toEqual([]);
  });
});

describe('Таски — закріплені', () => {
  const MINE = [myIssue(1, 'Моя перша', 2), myIssue(2, 'Моя друга', 2), myIssue(3, 'Третя', 2)];
  const FOREIGN: Issue = { ...myIssue(9, 'Чужа', 2), assigned_to: { id: 77, name: 'Інший' } };

  async function open(pinned: number[]) {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    await fakeBrowser.storage.local.set({ pinned });
    const srv = tasksServer({ issues: MINE.map((i) => structuredClone(i)) });
    const base = srv.routes['GET /issues.json'] as Handler;
    await withServer(CONFIGURED, {
      ...srv.routes,
      'GET /issues.json': (c) => {
        const ids = c.url.searchParams.get('issue_id');
        if (!ids) return base(c);
        const list = [...MINE, FOREIGN].filter((i) => ids.split(',').includes(String(i.id)));
        return json({ issues: list, total_count: list.length });
      },
    });
    renderWithToast(<Tasks ctx={makeCtx()} />);
    return userEvent.setup();
  }

  const section = (title: string): HTMLElement => screen.getByText(title).closest('section') as HTMLElement;

  it('блок «Закріплені» вгорі з екшенами, закріплені прибираються з груп проєктів; чужі теж показуються', async () => {
    await open([9, 2]);
    await screen.findByText('Закріплені');
    const ids = within(section('Закріплені')).getAllByText(/^#\d+$/).map((e) => e.textContent);
    expect(ids).toEqual(['#9', '#2']);
    expect(document.querySelectorAll('section')[0]).toBe(section('Закріплені'));
    expect(within(section('PortX')).queryByText('#2')).toBeNull();
    expect(within(section('PortX')).getByText('#1')).toBeTruthy();
    expect(within(section('Закріплені')).getAllByRole('button', { name: 'Взяти в роботу' })).toHaveLength(2);
    // лічильник вкладки — лише мої
    expect(screen.getByRole('tab', { name: /Таски/ }).textContent).toContain('3');
  });

  it('без закріплених блоку немає; шпилька на рядку закріплює', async () => {
    const user = await open([]);
    await screen.findByText('#1');
    expect(screen.queryByText('Закріплені')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Закріпити #3' }));
    await screen.findByText('Закріплені');
    expect(await loadPinned()).toEqual([3]);
  });

  it('усі мої закріплені — без «Нічого не знайдено»', async () => {
    await open([1, 2, 3]);
    await screen.findByText('Закріплені');
    await waitFor(() => expect(within(section('Закріплені')).getAllByText(/^#\d+$/)).toHaveLength(3));
    expect(screen.queryByText('Нічого не знайдено')).toBeNull();
  });
});
