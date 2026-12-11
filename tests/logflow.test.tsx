// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LogDetails, LogPick } from '../entrypoints/popup/LogFlow';
import { makeCtx } from './popupCtx';
import type { Settings } from '../lib/settings';
import { loadMeta } from '../lib/storage';
import type { Issue, TimeEntry } from '../types/redmine';
import { fakeBrowser } from './fakeBrowser';
import { entry } from './helpers';
import { issue, json, redmineServer, type Handler } from './fakeRedmine';
import { CONFIGURED, freezeNow, posts, renderWithToast, withServer } from './dom';

const REPORTS = issue(100, 'Сторінка звітів', [1, 'Bug']);
const CSV = issue(101, 'Імпорт CSV', [1, 'Bug']);
const CRM: Issue = { ...issue(200, 'CRM інтеграція', [1, 'Bug']), assigned_to: { id: 5, name: 'Іван Петренко' } };
const TEAM: Issue = { ...issue(300, 'Задача команди', [1, 'Bug']), assigned_to: { id: 40, name: 'Developers' } };
const OLD = issue(102, 'Стара задача', [1, 'Bug']);
const ALL = [REPORTS, CSV, CRM, OLD];
const MINE = (i: Issue): Issue => ({ ...i, assigned_to: { id: 5, name: 'Іван Петренко' } });

function deferred(): { promise: Promise<void>; release: () => void } {
  let release!: () => void;
  const promise = new Promise<void>((r) => { release = r; });
  return { promise, release };
}

/**
 * issues.json: мої відкриті (`status_id=open`) → assigned; «оновлені з дня» (assigned/author) → updated (за замовчуванням CRM);
 * решта — як у фейковому сервері.
 */
function issuesRoute(base: Handler, updated: Issue[] = [CRM], assigned: Issue[] = []): Handler {
  return (call) => {
    const p = call.url.searchParams;
    if (p.get('status_id') === 'open') return json({ issues: assigned, total_count: assigned.length, offset: 0, limit: 100 });
    if (p.has('assigned_to_id') || p.has('author_id')) return json({ issues: updated, total_count: updated.length, offset: 0, limit: 50 });
    return base(call);
  };
}

async function server(extra: Record<string, Handler> = {}, settings: Settings = CONFIGURED) {
  freezeNow(new Date(2026, 11, 2, 11, 0)); // ср 02.12.2026
  const srv = redmineServer({ issues: ALL });
  const routes = { ...srv.routes, 'GET /issues.json': issuesRoute(srv.routes['GET /issues.json'] as Handler), ...extra };
  const f = await withServer(settings, routes);
  return { srv, f, user: userEvent.setup() };
}

const RECENT: TimeEntry[] = [
  entry('2026-12-02', 2, { issue: 100 }),
  entry('2026-11-28', 3, { issue: 101 }),
  entry('2026-11-27', 1, { issue: 200 }),
];

const group = (title: string): HTMLElement => (screen.getByText(title).parentElement as HTMLElement);

describe('LogPick — списки', () => {
  it('сьогодні: логував → на мені → оновлені → нещодавні, без дублів; клік — крок 2', async () => {
    const base = redmineServer({ issues: ALL }).routes['GET /issues.json'] as Handler;
    const { user } = await server({ 'GET /issues.json': issuesRoute(base, [CRM], [MINE(CSV)]) });
    const ctx = makeCtx({ recent: [...RECENT, entry('2026-11-30', 1, { issue: 102 })] });
    renderWithToast(<LogPick ctx={ctx} />);
    await screen.findByText('Нещодавні');
    const order = ['Вже логував сьогодні', 'На мені', 'Оновлені сьогодні', 'Нещодавні'].map((t) => screen.getByText(t));
    for (let i = 1; i < order.length; i++) {
      expect((order[i - 1] as HTMLElement).compareDocumentPosition(order[i] as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(within(group('Вже логував сьогодні')).getByText('2 год')).toBeTruthy();
    expect(within(group('На мені')).getByText('Імпорт CSV')).toBeTruthy();
    expect(within(group('Оновлені сьогодні')).getByText('CRM інтеграція')).toBeTruthy();
    // статус задачі — бейджем у кожному рядку
    expect(within(group('Нещодавні')).getByText('New').className).toContain('rounded-full');
    // CSV уже «на мені», CRM — в «оновлених»: у нещодавніх лише стара задача
    expect(within(group('Нещодавні')).getAllByRole('button', { name: /^(?!Закріпити)/ })).toHaveLength(1);
    expect(within(group('Нещодавні')).getByText('Стара задача')).toBeTruthy();
    await user.click(within(group('На мені')).getByText('Імпорт CSV'));
    expect(ctx.go.details).toHaveBeenLastCalledWith(expect.objectContaining({ id: 101 }), undefined);
  });

  it('вчора: «Логував вчора» з годинами того дня, «Оновлені з …» від того дня; клік — крок 2 з датою', async () => {
    const { user, f } = await server();
    const ctx = makeCtx({ recent: [...RECENT, entry('2026-12-01', 1.5, { issue: 101 })] });
    renderWithToast(<LogPick ctx={ctx} date="2026-12-01" />);
    const updated = (await screen.findByText(/^Оновлені з /)).parentElement as HTMLElement;
    expect(within(updated).getByText('CRM інтеграція')).toBeTruthy();
    expect(screen.queryByText('Вже логував сьогодні')).toBeNull();
    expect(within(group('Логував вчора')).getByText('1.5 год')).toBeTruthy();
    expect(f.calls.some((c) => c.url.searchParams.get('updated_on') === '>=2026-12-01')).toBe(true);
    await user.click(within(group('Логував вчора')).getByText('Імпорт CSV'));
    expect(ctx.go.details).toHaveBeenLastCalledWith(expect.objectContaining({ id: 101 }), '2026-12-01');
  });

  it('давніший день — «Логував» з датою дня', async () => {
    await server();
    renderWithToast(<LogPick ctx={makeCtx({ recent: [entry('2026-11-30', 2, { issue: 102 })] })} date="2026-11-30" />);
    const logged = (await screen.findByText(/^Логував пн/)).parentElement as HTMLElement;
    expect(within(logged).getByText('Стара задача')).toBeTruthy();
    expect(within(logged).getByText('2 год')).toBeTruthy();
  });

  it('на команду (з моїх відкритих і оновлених, без дублів) — окремим згорнутим блоком', async () => {
    const base = redmineServer({ issues: ALL }).routes['GET /issues.json'] as Handler;
    const TEAM2: Issue = { ...issue(301, 'Ще для команди', [1, 'Bug']), assigned_to: { id: 40, name: 'Developers' } };
    const { user } = await server({ 'GET /issues.json': issuesRoute(base, [CRM, TEAM], [TEAM, TEAM2]) });
    const ctx = makeCtx();
    renderWithToast(<LogPick ctx={ctx} />);
    const toggle = await screen.findByRole('button', { name: /На команду/ });
    expect(within(toggle).getByText('2')).toBeTruthy();
    expect(screen.queryByText('Задача команди')).toBeNull();
    await user.click(toggle);
    await user.click(screen.getByText('Задача команди'));
    expect(ctx.go.details).toHaveBeenLastCalledWith(expect.objectContaining({ id: 300 }), undefined);
  });

  it('«На мені»: перші 8, «Показати всі (N)» розкриває решту', async () => {
    const base = redmineServer({ issues: ALL }).routes['GET /issues.json'] as Handler;
    const many = Array.from({ length: 10 }, (_, i) => MINE(issue(400 + i, `Моя задача ${i}`, [1, 'Bug'])));
    const { user } = await server({ 'GET /issues.json': issuesRoute(base, [], many) });
    renderWithToast(<LogPick ctx={makeCtx()} />);
    await screen.findByText('На мені');
    expect(within(group('На мені')).getAllByText(/^Моя задача/)).toHaveLength(8);
    await user.click(screen.getByRole('button', { name: 'Показати всі (10)' }));
    expect(within(group('На мені')).getAllByText(/^Моя задача/)).toHaveLength(10);
    expect(screen.queryByRole('button', { name: /Показати всі/ })).toBeNull();
  });

  it('відкрито з екрана дня: «Назад» — на день, вибір задачі пам’ятає це', async () => {
    const { user } = await server();
    const ctx = makeCtx();
    renderWithToast(<LogPick ctx={ctx} date="2026-12-01" fromDay />);
    await user.click(screen.getByRole('button', { name: /Назад/ }));
    expect(ctx.go.day).toHaveBeenCalledWith('2026-12-01');
    expect(ctx.go.overview).not.toHaveBeenCalled();
    await user.click(await screen.findByText('CRM інтеграція'));
    expect(ctx.go.details).toHaveBeenLastCalledWith(expect.objectContaining({ id: 200 }), '2026-12-01', 'day');
  });

  it('помилка «моїх задач» — без блоку, решта працює', async () => {
    const base = redmineServer({ issues: ALL }).routes['GET /issues.json'] as Handler;
    const route = issuesRoute(base);
    await server({
      'GET /issues.json': (c) => (c.url.searchParams.get('status_id') === 'open' ? new Response('', { status: 500 }) : route(c)),
    });
    renderWithToast(<LogPick ctx={makeCtx()} />);
    expect(await screen.findByText('Оновлені сьогодні')).toBeTruthy();
    expect(screen.queryByText('На мені')).toBeNull();
  });

  it('помилка «оновлених» — просто без цього блоку', async () => {
    await server({ 'GET /users/current.json': () => new Response('', { status: 500 }) });
    renderWithToast(<LogPick ctx={makeCtx()} />);
    expect(await screen.findByText('Знайди задачу за назвою або номером')).toBeTruthy();
  });

  it('підзаголовок «на …» лише для не-сьогоднішньої дати; «Назад» — до огляду', async () => {
    const { user } = await server();
    const ctx = makeCtx();
    renderWithToast(<LogPick ctx={ctx} date="2026-12-01" />);
    expect(screen.getByText(/^на /)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Назад/ }));
    expect(ctx.go.overview).toHaveBeenCalled();
  });

  it('поле пошуку у фокусі одразу', async () => {
    await server();
    renderWithToast(<LogPick ctx={makeCtx()} />);
    expect(document.activeElement).toBe(screen.getByLabelText('Пошук задачі'));
  });

  it('recent = null і нічого не оновлено — підказка', async () => {
    await server({ 'GET /issues.json': issuesRoute(() => json({ issues: [] }), []) });
    renderWithToast(<LogPick ctx={makeCtx({ recent: null })} />);
    expect(await screen.findByText('Знайди задачу за назвою або номером')).toBeTruthy();
  });

  it('Redmine недоступний — списки порожні, без падіння', async () => {
    await server({ 'GET /issues.json': () => new Response('', { status: 500 }) });
    renderWithToast(<LogPick ctx={makeCtx({ recent: RECENT })} />);
    expect(await screen.findByText('Знайди задачу за назвою або номером')).toBeTruthy();
    expect(screen.queryByText('Вже логував сьогодні')).toBeNull();
  });
});

describe('LogPick — пошук', () => {
  it('за назвою: група «Знайдено», години сьогодні, клік', async () => {
    const { user } = await server();
    const ctx = makeCtx({ recent: RECENT });
    renderWithToast(<LogPick ctx={ctx} />);
    await user.type(screen.getByLabelText('Пошук задачі'), 'звіт');
    const found = (await screen.findByText('Знайдено', {}, { timeout: 2000 })).parentElement as HTMLElement;
    expect(within(found).getByText('Сторінка звітів')).toBeTruthy();
    expect(within(found).getByText('2 год')).toBeTruthy();
    expect(screen.queryByText('Оновлені сьогодні')).toBeNull();
    await user.click(within(found).getByText('Сторінка звітів'));
    expect(ctx.go.details).toHaveBeenCalledWith(expect.objectContaining({ id: 100 }), undefined);
  });

  it('за номером «#101»', async () => {
    const { user } = await server();
    renderWithToast(<LogPick ctx={makeCtx()} />);
    await user.type(screen.getByLabelText('Пошук задачі'), '#101');
    const found = (await screen.findByText('Знайдено', {}, { timeout: 2000 })).parentElement as HTMLElement;
    expect(within(found).getByText('Імпорт CSV')).toBeTruthy();
  });

  it('нічого не знайдено; очищення повертає списки', async () => {
    const { user } = await server();
    renderWithToast(<LogPick ctx={makeCtx()} />);
    const input = screen.getByLabelText('Пошук задачі');
    await user.type(input, 'немає такого');
    expect(await screen.findByText('Нічого не знайдено', {}, { timeout: 2000 })).toBeTruthy();
    await user.clear(input);
    expect(await screen.findByText('Оновлені сьогодні', {}, { timeout: 2000 })).toBeTruthy();
    expect(screen.queryByText('Знайдено')).toBeNull();
  });

  it('помилка пошуку — «Нічого не знайдено»', async () => {
    const base = redmineServer({ issues: ALL }).routes['GET /issues.json'] as Handler;
    const { user } = await server({
      'GET /issues.json': issuesRoute((c) => (c.url.searchParams.has('subject') ? new Response('', { status: 500 }) : base(c))),
    });
    renderWithToast(<LogPick ctx={makeCtx()} />);
    await user.type(screen.getByLabelText('Пошук задачі'), 'звіт');
    expect(await screen.findByText('Нічого не знайдено', {}, { timeout: 2000 })).toBeTruthy();
  });

  it('спінер під час пошуку; запізніла відповідь старого запиту ігнорується', async () => {
    const gate = deferred();
    const base = redmineServer({ issues: ALL }).routes['GET /issues.json'] as Handler;
    let first = true;
    const { user, f } = await server({
      'GET /issues.json': issuesRoute(async (c) => {
        if (c.url.searchParams.get('subject') === '~звіт' && first) {
          first = false;
          await gate.promise;
        }
        return base(c);
      }),
    });
    renderWithToast(<LogPick ctx={makeCtx()} />);
    const input = screen.getByLabelText('Пошук задачі');
    await user.type(input, 'звіт');
    await waitFor(() => expect(f.calls.some((c) => c.url.searchParams.get('subject') === '~звіт')).toBe(true), { timeout: 2000 });
    expect(screen.getByLabelText('Пошук задачі').parentElement?.querySelector('.animate-spin')).toBeTruthy();
    await user.clear(input);
    await user.type(input, 'CSV');
    const found = (await screen.findByText('Знайдено', {}, { timeout: 2000 })).parentElement as HTMLElement;
    await within(found).findByText('Імпорт CSV', {}, { timeout: 2000 });
    gate.release();
    await new Promise((r) => setTimeout(r, 50));
    expect(within(found).queryByText('Сторінка звітів')).toBeNull();
    expect(within(found).getByText('Імпорт CSV')).toBeTruthy();
  });
});

describe('LogDetails', () => {
  const ACTS_NO_DEFAULT: Handler = () => json({ time_entry_activities: [{ id: 20, name: 'Design' }, { id: 21, name: 'Review' }] });

  it('дефолтна дата — сьогодні; недоступна передана дата теж дає сьогодні', async () => {
    await server();
    renderWithToast(<LogDetails ctx={makeCtx()} issue={REPORTS} date="2026-10-01" />);
    expect(screen.getByRole('radio', { name: 'Сьогодні' }).getAttribute('aria-checked')).toBe('true');
  });

  it('старіші відкриті дні підписані датою; вибір дня змінює підсумок', async () => {
    const s = { ...CONFIGURED, rules: { ...CONFIGURED.rules, backDays: 5 } };
    const { user } = await server({}, s);
    freezeNow(new Date(2026, 11, 10, 11, 0)); // чт 10.12 — 2 грудня листопад уже закритий
    renderWithToast(<LogDetails ctx={makeCtx({ settings: s, recent: [entry('2026-12-07', 3, { issue: 100 })] })} issue={REPORTS} />);
    const labels = screen.getAllByRole('radio').map((r) => r.textContent);
    expect(labels.slice(0, 2)).toEqual(['Сьогодні', 'Вчора']);
    expect(labels.length).toBeGreaterThan(2);
    await user.click(screen.getByRole('radio', { name: /07\.12/ }));
    expect(screen.getByRole('radio', { name: /07\.12/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && (el.textContent ?? '').endsWith('стане 4 / 8'))).toBeTruthy();
  });

  it('свої швидкі значення з налаштувань', async () => {
    const s = { ...CONFIGURED, form: { ...CONFIGURED.form, quickMode: 'custom' as const, customValues: [0.25, 3, 5, 6, 7] } };
    const { user } = await server({}, s);
    renderWithToast(<LogDetails ctx={makeCtx({ settings: s })} issue={REPORTS} />);
    expect(screen.queryByRole('button', { name: '7' })).toBeNull(); // не більше 4
    await user.click(screen.getByRole('button', { name: '3' }));
    expect((screen.getByLabelText('Години') as HTMLInputElement).value).toBe('3');
    expect(screen.getByRole('button', { name: '3' }).className).toContain('bg-accent');
  });

  it('невалідні години ігноруються, на blur повертається останнє валідне', async () => {
    const { user } = await server();
    renderWithToast(<LogDetails ctx={makeCtx()} issue={REPORTS} />);
    const h = screen.getByLabelText('Години') as HTMLInputElement;
    await user.clear(h);
    await user.type(h, '2,5');
    await user.type(h, 'x');
    expect(h.value).toBe('2,5x');
    await user.tab();
    expect(h.value).toBe('2.5');
  });

  it('понад норму — підсумок дня жовтий', async () => {
    const { user } = await server();
    renderWithToast(<LogDetails ctx={makeCtx({ recent: [entry('2026-12-02', 7.5, { issue: 101 })] })} issue={REPORTS} />);
    const total = screen.getByText('8.5');
    expect(total.className).toContain('text-warn');
    await user.click(screen.getByRole('button', { name: 'Менше' }));
    expect(screen.getByText('8.25').className).toContain('text-warn');
  });

  it('пам\'ятати активність: береться остання використана', async () => {
    await server();
    renderWithToast(<LogDetails ctx={makeCtx({ meta: { lastActivityId: 10, bestStreak: 0 } })} issue={REPORTS} />);
    await waitFor(() => expect((screen.getByLabelText('Активність') as HTMLSelectElement).value).toBe('10'));
  });

  it('не пам\'ятати активність: дефолтна з Redmine, навіть якщо є остання', async () => {
    const s = { ...CONFIGURED, form: { ...CONFIGURED.form, rememberActivity: false } };
    await server({}, s);
    renderWithToast(<LogDetails ctx={makeCtx({ settings: s, meta: { lastActivityId: 10, bestStreak: 0 } })} issue={REPORTS} />);
    await waitFor(() => expect((screen.getByLabelText('Активність') as HTMLSelectElement).value).toBe('9'));
  });

  it('без дефолтної активності — перша зі списку; зміна активності йде в запис і в meta', async () => {
    const { user, f } = await server({ 'GET /enumerations/time_entry_activities.json': ACTS_NO_DEFAULT });
    renderWithToast(<LogDetails ctx={makeCtx()} issue={REPORTS} />);
    const sel = await screen.findByLabelText('Активність') as HTMLSelectElement;
    expect(sel.value).toBe('20');
    await user.selectOptions(sel, '21');
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(() => expect(posts(f.calls)).toHaveLength(1));
    expect(posts(f.calls)[0]).toMatchObject({ activity_id: 21, issue_id: 100, hours: 1 });
    await waitFor(async () => expect((await loadMeta()).lastActivityId).toBe(21));
  });

  it('активностей немає — без списку, запис без activity_id, meta не чіпаємо', async () => {
    const { user, f } = await server({ 'GET /enumerations/time_entry_activities.json': () => json({ time_entry_activities: [] }) });
    const ctx = makeCtx({ recent: null });
    renderWithToast(<LogDetails ctx={ctx} issue={REPORTS} />);
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await waitFor(() => expect(ctx.go.overview).toHaveBeenCalled());
    expect(screen.queryByLabelText('Активність')).toBeNull();
    expect(posts(f.calls)[0]).not.toHaveProperty('activity_id');
    expect((await loadMeta()).lastActivityId).toBeNull();
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'entriesChanged' });
    expect(ctx.reload).toHaveBeenCalledWith(false);
  });

  it('помилка завантаження активностей — форма працює без списку', async () => {
    await server({ 'GET /enumerations/time_entry_activities.json': () => new Response('', { status: 500 }) });
    renderWithToast(<LogDetails ctx={makeCtx()} issue={REPORTS} />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByLabelText('Активність')).toBeNull();
    expect((screen.getByRole('button', { name: 'Зберегти' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('Ctrl+Enter і ⌘+Enter у коментарі зберігають, просто Enter — ні', async () => {
    const { user, f } = await server();
    renderWithToast(<LogDetails ctx={makeCtx()} issue={REPORTS} />);
    const ta = screen.getByPlaceholderText('Коротко про роботу');
    await user.type(ta, 'рев\'ю{Enter}');
    expect(posts(f.calls)).toHaveLength(0);
    await user.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() => expect(posts(f.calls)).toHaveLength(1));
    expect(posts(f.calls)[0]?.comments).toBe('рев\'ю');
  });

  it('⌘+Enter теж зберігає', async () => {
    const { user, f } = await server();
    renderWithToast(<LogDetails ctx={makeCtx()} issue={REPORTS} />);
    await user.click(screen.getByPlaceholderText('Коротко про роботу'));
    await user.keyboard('{Meta>}{Enter}{/Meta}');
    await waitFor(() => expect(posts(f.calls)).toHaveLength(1));
  });

  it('Ctrl+Enter з 0 год — нічого не відправляється', async () => {
    const { user, f } = await server();
    renderWithToast(<LogDetails ctx={makeCtx()} issue={REPORTS} />);
    const h = screen.getByLabelText('Години');
    await user.clear(h);
    await user.type(h, '0');
    expect((screen.getByRole('button', { name: 'Зберегти' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByPlaceholderText('Коротко про роботу'));
    await user.keyboard('{Control>}{Enter}{/Control}');
    await new Promise((r) => setTimeout(r, 30));
    expect(posts(f.calls)).toHaveLength(0);
  });

  it('«Назад» і картка задачі ведуть на крок 1 з тією ж датою', async () => {
    const { user } = await server();
    const ctx = makeCtx();
    renderWithToast(<LogDetails ctx={ctx} issue={REPORTS} date="2026-12-01" />);
    await user.click(screen.getByRole('button', { name: /Назад/ }));
    await user.click(screen.getByTitle('Змінити задачу'));
    expect(ctx.go.pick).toHaveBeenCalledTimes(2);
    expect(ctx.go.pick).toHaveBeenNthCalledWith(1, '2026-12-01');
    expect(ctx.go.pick).toHaveBeenNthCalledWith(2, '2026-12-01');
  });

  it('відкрито з екрана дня: «Назад» і картка задачі — вибір задачі для дня, збереження — назад на день', async () => {
    const { user, f } = await server();
    const ctx = makeCtx();
    renderWithToast(<LogDetails ctx={ctx} issue={REPORTS} date="2026-12-01" from="day" />);
    await user.click(screen.getByRole('button', { name: /Назад/ }));
    await user.click(screen.getByTitle('Змінити задачу'));
    expect(ctx.go.pick).toHaveBeenCalledTimes(2);
    expect(ctx.go.pick).toHaveBeenNthCalledWith(1, '2026-12-01', true);
    expect(ctx.go.pick).toHaveBeenNthCalledWith(2, '2026-12-01', true);
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await screen.findByText('Залоговано 1 год на #100');
    expect(posts(f.calls)[0]).toMatchObject({ spent_on: '2026-12-01' });
    expect(ctx.go.day).toHaveBeenCalledWith('2026-12-01');
    expect(ctx.go.overview).not.toHaveBeenCalled();
  });

  it('бейдж статусу в шапці задачі', async () => {
    await server();
    renderWithToast(<LogDetails ctx={makeCtx()} issue={{ ...REPORTS, status: { id: 2, name: 'In Progress' } }} />);
    expect(screen.getByText('In Progress').className).toContain('text-accent');
  });

  it('відкрито з «Тасок»: «Назад» і збереження повертають на «Таски»', async () => {
    const { user } = await server();
    const ctx = makeCtx();
    renderWithToast(<LogDetails ctx={ctx} issue={REPORTS} from="tasks" />);
    await user.click(screen.getByRole('button', { name: /Назад/ }));
    expect(ctx.go.tasks).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await screen.findByText('Залоговано 1 год на #100');
    expect(ctx.go.tasks).toHaveBeenCalledTimes(2);
    expect(ctx.go.overview).not.toHaveBeenCalled();
    expect(ctx.go.pick).not.toHaveBeenCalled();
  });

  it('після збереження «Скасувати» в тості видаляє запис', async () => {
    const { user, srv } = await server();
    const ctx = makeCtx();
    renderWithToast(<LogDetails ctx={ctx} issue={REPORTS} />);
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('Залоговано 1 год на #100')).toBeTruthy();
    expect(srv.entries).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    await waitFor(() => expect(srv.entries).toHaveLength(0));
    expect(ctx.reload).toHaveBeenCalledTimes(2);
  });
});
