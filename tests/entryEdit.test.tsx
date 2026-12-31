// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EntryEdit from '../entrypoints/popup/EntryEdit';
import type { TimeEntry } from '../types/redmine';
import { makeCtx } from './popupCtx';
import { fakeBrowser } from './fakeBrowser';
import { entry } from './helpers';
import { issue, json, redmineServer, type Handler } from './fakeRedmine';
import { CONFIGURED, freezeNow, posts, renderWithToast, withServer } from './dom';

const REPORTS = { ...issue(100, 'Сторінка звітів', [1, 'Bug']), status: { id: 2, name: 'In Progress' } };

async function open(e: TimeEntry, extra: Record<string, Handler> = {}, others: TimeEntry[] = []) {
  freezeNow(new Date(2026, 11, 2, 11, 0)); // ср 02.12.2026: відкриті 01.12 і 02.12 (листопад закрито)
  const srv = redmineServer({ entries: [e, ...others], issues: [REPORTS] });
  const f = await withServer(CONFIGURED, { ...srv.routes, ...extra });
  const ctx = makeCtx({ recent: [e, ...others] });
  renderWithToast(<EntryEdit ctx={ctx} entry={e} />);
  return { srv, f, ctx, user: userEvent.setup() };
}

const puts = (calls: { method: string; body: unknown }[]) =>
  calls.filter((c) => c.method === 'PUT').map((c) => (c.body as { time_entry: Record<string, unknown> }).time_entry);

const saveBtn = (): HTMLButtonElement => screen.getByRole('button', { name: 'Зберегти' });

describe('EntryEdit — змінити запис', () => {
  it('показує задачу зі статусом і поточні значення; «Зберегти» неактивна без змін', async () => {
    const e = entry('2026-12-02', 2, { issue: 100, comments: 'звіт' });
    const { ctx, user } = await open(e);
    expect(screen.getByText('2 год · Сьогодні')).toBeTruthy();
    expect(await screen.findByText('Сторінка звітів')).toBeTruthy();
    expect(screen.getByText('In Progress')).toBeTruthy();
    expect(screen.getByText('#100 · PortX')).toBeTruthy();
    expect((screen.getByLabelText('Години') as HTMLInputElement).value).toBe('2');
    expect((screen.getByPlaceholderText('Коротко про роботу') as HTMLTextAreaElement).value).toBe('звіт');
    expect(within(screen.getByRole('radiogroup', { name: 'Дата' })).getByRole('radio', { name: 'Сьогодні' }).getAttribute('aria-checked')).toBe('true');
    expect(saveBtn().disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(ctx.go.overview).toHaveBeenCalled();
  });

  it('зберігає лише змінені поля, повертає на огляд; «Скасувати» повертає старі значення', async () => {
    const e = entry('2026-12-02', 2, { issue: 100, comments: 'звіт' });
    const { f, srv, ctx, user } = await open(e);
    await screen.findByText('Сторінка звітів');
    await user.click(screen.getByRole('button', { name: 'Більше' }));
    await user.clear(screen.getByPlaceholderText('Коротко про роботу'));
    await user.type(screen.getByPlaceholderText('Коротко про роботу'), ' звіт і тести ');
    await user.click(screen.getByRole('radio', { name: 'Вчора' }));
    await user.selectOptions(screen.getByLabelText('Активність'), 'Testing');
    // «Вчора стане 2.25»: запис переїжджає з сьогодні
    expect(screen.getByText('2.25 з 8 год')).toBeTruthy();
    await user.click(saveBtn());
    await screen.findByText('Запис змінено');
    expect(puts(f.calls)).toEqual([{ hours: 2.25, spent_on: '2026-12-01', activity_id: 10, comments: 'звіт і тести' }]);
    expect(f.calls.find((c) => c.method === 'PUT')?.url.pathname).toBe(`/time_entries/${e.id}.json`);
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'entriesChanged' });
    expect(ctx.reload).toHaveBeenCalledWith(false);
    expect(ctx.go.overview).toHaveBeenCalled();
    expect(srv.entries[0]).toMatchObject({ hours: 2.25, spent_on: '2026-12-01', comments: 'звіт і тести' });

    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    await waitFor(() => expect(srv.entries[0]).toMatchObject({ hours: 2, spent_on: '2026-12-02', comments: 'звіт', activity: { id: 9 } }));
  });

  it('лише години: у PUT тільки hours; день рахується без старого значення запису', async () => {
    const e = entry('2026-12-02', 2, { issue: 100 });
    const { f, user } = await open(e, {}, [entry('2026-12-02', 5, { issue: 100 })]);
    const hours = screen.getByLabelText('Години');
    await user.clear(hours);
    await user.type(hours, '3');
    // 5 + 3 (а не 5 + 2 + 3) — понад норму не підсвічується, 8 / 8
    expect(screen.getByText('8 з 8 год').className).toContain('text-good');
    await user.clear(hours);
    await user.type(hours, '4');
    expect(screen.getByText('9 з 8 год').className).toContain('text-warn');
    await user.clear(hours);
    await user.type(hours, '3');
    await user.click(saveBtn());
    await screen.findByText('Запис змінено');
    expect(puts(f.calls)).toEqual([{ hours: 3 }]);
  });

  it('Ctrl+Enter у коментарі зберігає', async () => {
    const e = entry('2026-12-01', 1, { issue: 100, comments: 'a' });
    const { f, user } = await open(e);
    await user.type(screen.getByPlaceholderText('Коротко про роботу'), 'b{Control>}{Enter}{/Control}');
    await screen.findByText('Запис змінено');
    expect(puts(f.calls)).toEqual([{ comments: 'ab' }]);
  });

  it('0 год — не зберегти; понад ліміт — підказка і не зберегти', async () => {
    const e = entry('2026-12-02', 2, { issue: 100 });
    const { user } = await open(e);
    const hours = screen.getByLabelText('Години');
    await user.clear(hours);
    await user.type(hours, '0');
    expect(saveBtn().disabled).toBe(true);
    await user.clear(hours);
    await user.type(hours, '5');
    expect(screen.getByText(/Максимум 4 год за запис — решту залогуй окремим записом/)).toBeTruthy();
    expect(saveBtn().disabled).toBe(true);
    // Ctrl+Enter теж нічого не робить
    await user.type(screen.getByPlaceholderText('Коротко про роботу'), '{Control>}{Enter}{/Control}');
    expect(screen.queryByText('Запис змінено')).toBeNull();
  });

  it('помилка Redmine (422) — текст у формі, можна повторити', async () => {
    const e = entry('2026-12-02', 2, { issue: 100 });
    const { ctx, user } = await open(e, { 'PUT /time_entries/*': () => json({ errors: ['Дата закрита'] }, 422) });
    await user.click(screen.getByRole('button', { name: 'Більше' }));
    await user.click(saveBtn());
    expect((await screen.findByRole('alert')).textContent).toContain('Дата закрита');
    expect(ctx.go.overview).not.toHaveBeenCalled();
    expect(saveBtn().disabled).toBe(false);
  });

  it('задача недоступна або збій — показується лише #id; неактивна активність запису — у списку', async () => {
    const e = entry('2026-12-02', 2, { issue: 999, activity: [11, 'Old'] });
    await open(e);
    await waitFor(() => expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Old', 'Development', 'Testing']));
    expect(screen.getByText('#999')).toBeTruthy();
    expect((screen.getByLabelText('Активність') as HTMLSelectElement).value).toBe('11');
  });

  it('збій завантаження задачі й активностей — форма працює', async () => {
    const e = entry('2026-12-02', 2, { issue: 100 });
    const fail = (): Response => new Response('', { status: 500 });
    const { f, user } = await open(e, { 'GET /issues.json': fail, 'GET /enumerations/time_entry_activities.json': fail });
    await waitFor(() => expect(f.calls.some((c) => c.url.pathname === '/enumerations/time_entry_activities.json')).toBe(true));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Development']);
    expect(screen.getByText('#100')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Менше' }));
    await user.click(saveBtn());
    await screen.findByText('Запис змінено');
  });
});

describe('EntryEdit — видалити запис', () => {
  it('видаляє і повертає на огляд; «Скасувати» створює запис знову', async () => {
    const e = entry('2026-12-02', 2, { issue: 100, comments: 'звіт', activity: [10, 'Testing'] });
    const { f, srv, ctx, user } = await open(e);
    await user.click(screen.getByRole('button', { name: 'Видалити' }));
    await screen.findByText('Видалено 2 год');
    expect(srv.entries).toHaveLength(0);
    expect(ctx.go.overview).toHaveBeenCalled();
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'entriesChanged' });
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    await waitFor(() => expect(srv.entries).toHaveLength(1));
    expect(posts(f.calls)).toEqual([{ issue_id: 100, spent_on: '2026-12-02', hours: 2, activity_id: 10, comments: 'звіт' }]);
  });

  it('запис без задачі: «Без задачі», відновлення — на проєкт', async () => {
    const e = entry('2026-12-01', 1, { project: [3, 'Internal'] });
    const { f, srv, user } = await open(e);
    expect(screen.getByText('Без задачі')).toBeTruthy();
    expect(screen.getByText('Internal')).toBeTruthy();
    expect(screen.getByText('1 год · Вчора')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Видалити' }));
    await screen.findByText('Видалено 1 год');
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    await waitFor(() => expect(srv.entries).toHaveLength(1));
    expect(posts(f.calls)).toEqual([{ project_id: 3, spent_on: '2026-12-01', hours: 1, activity_id: 9, comments: '' }]);
    expect(f.calls.some((c) => c.url.pathname === '/issues.json')).toBe(false);
  });

  it('під час видалення — спінер і обидві кнопки неактивні; помилка — текст у формі, кнопки знову активні', async () => {
    const e = entry('2026-12-02', 2, { issue: 100 });
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { ctx, user } = await open(e, { 'DELETE /time_entries/*': async () => { await gate; return new Response('', { status: 403 }); } });
    await user.click(screen.getByRole('button', { name: 'Видалити' }));
    const del = screen.getByRole('button', { name: /Видалити/ }) as HTMLButtonElement;
    expect(within(del).getByRole('status')).toBeTruthy();
    expect(del.disabled).toBe(true);
    release();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(ctx.go.overview).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Видалити' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('EntryEdit — з екрана дня', () => {
  it('«Назад» і збереження повертають на день запису', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    const e = entry('2026-12-01', 2, { issue: 100 });
    const srv = redmineServer({ entries: [e], issues: [REPORTS] });
    await withServer(CONFIGURED, srv.routes);
    const ctx = makeCtx({ recent: [e] });
    const user = userEvent.setup();
    renderWithToast(<EntryEdit ctx={ctx} entry={e} fromDay />);
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    await user.click(screen.getByRole('button', { name: 'Більше' }));
    await user.click(saveBtn());
    await screen.findByText('Запис змінено');
    expect(ctx.go.day).toHaveBeenCalledTimes(2);
    expect(ctx.go.day).toHaveBeenCalledWith('2026-12-01');
    expect(ctx.go.overview).not.toHaveBeenCalled();
  });

  it('видалення теж повертає на день', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    const e = entry('2026-12-01', 2, { issue: 100 });
    await withServer(CONFIGURED, redmineServer({ entries: [e], issues: [REPORTS] }).routes);
    const ctx = makeCtx({ recent: [e] });
    renderWithToast(<EntryEdit ctx={ctx} entry={e} fromDay />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Видалити' }));
    await screen.findByText('Видалено 2 год');
    expect(ctx.go.day).toHaveBeenCalledWith('2026-12-01');
  });
});
