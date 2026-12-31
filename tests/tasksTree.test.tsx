// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Tasks from '../entrypoints/popup/Tasks';
import type { Issue, IssueRelation } from '../types/redmine';
import { loadTaskFilter, saveTaskFilter, togglePinned } from '../lib/storage';
import { fakeBrowser } from './fakeBrowser';
import type { Handler } from './fakeRedmine';
import { TEAM, myIssue, tasksServer } from './fakeTasks';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';
import { makeCtx } from './popupCtx';

const OTHER = { id: 7, name: 'Vlad Gorshkov' };
const TRACKER = { epic: { id: 3, name: 'Epic' }, story: { id: 4, name: 'User Story' } };
const relation = (id: number, from: number, type: string, to: number): IssueRelation => ({ id, issue_id: from, issue_to_id: to, relation_type: type });

const make = (): Issue[] => {
  const blocks = relation(1, 200, 'blocks', 102);
  return [
    { ...myIssue(100, 'Епік', 3, [2, 'Dispatch'], undefined, OTHER), tracker: TRACKER.epic },
    { ...myIssue(101, 'Сторі', 3, undefined, undefined, OTHER), tracker: TRACKER.story, parent: { id: 100 } },
    { ...myIssue(102, 'Моя', 3), parent: { id: 101 }, relations: [blocks, relation(2, 102, 'relates', 999)] },
    { ...myIssue(103, 'Чужа дочірня', 4, undefined, undefined, OTHER), parent: { id: 102 } },
    { ...myIssue(104, 'Закрита дочірня', 6, undefined, undefined, OTHER), parent: { id: 102 } },
    { ...myIssue(200, 'Блокер', 1, undefined, undefined, TEAM), relations: [blocks] },
  ];
};

async function open(extra: Record<string, Handler> = {}, opts: { allowed?: Record<number, number[]> } = {}) {
  const srv = tasksServer({ issues: make(), ...opts });
  const f = await withServer(CONFIGURED, { ...srv.routes, ...extra });
  renderWithToast(<Tasks ctx={makeCtx({ settings: CONFIGURED })} />);
  await screen.findByText('Моя');
  return { srv, f, user: userEvent.setup() };
}
const row = (text: string): HTMLElement => screen.getByText(text).closest('[data-testid^="task-"]') as HTMLElement;
const kid = (text: string): HTMLElement => screen.getByText(text).closest('li') as HTMLElement;
const TAKE = { name: 'Взяти на себе' };

describe('таски — батьки, дочірні, related', () => {
  it('чужі батьки — хлібними крихтами, клік відкриває; чужі діти розкриваються за чипом', async () => {
    const { user } = await open();
    const parent = await screen.findByRole('button', { name: 'Епік' });
    expect(row('Моя').textContent).toMatch(/^Епік›Сторі/);
    await user.click(parent);
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: 'https://r.test/issues/100' });
    expect(screen.queryByText('Чужа дочірня')).toBeNull();
    const kids = within(row('Моя')).getByRole('button', { name: 'Дочірні: 2' });
    await user.click(kids);
    await user.click(screen.getByText('Чужа дочірня'));
    expect(fakeBrowser.tabs.create).toHaveBeenLastCalledWith({ url: 'https://r.test/issues/103' });
    await user.click(kids);
    expect(screen.queryByText('Чужа дочірня')).toBeNull();
  });

  it('related: чип розкриває список, клік відкриває задачу; невидима — без назви', async () => {
    const { user } = await open();
    await screen.findByText('Епік');
    const chip = within(row('Моя')).getByRole('button', { name: 'Пов’язані: 2' });
    expect(chip.textContent).toBe('заблокована 200'); // блокер названо одразу
    await user.click(chip);
    const items = within(row('Моя')).getAllByRole('listitem').map((e) => e.textContent);
    expect(items).toEqual(['заблокованаFeature#200Блокер', 'пов’язана з#999—']);
    await user.click(within(row('Моя')).getByText('#200'));
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: 'https://r.test/issues/200' });
  });

  it('чип: блокую — теж названо, звичайні зв’язки — лише кількість', async () => {
    const blocks = relation(1, 1, 'blocks', 900);
    const relates = relation(2, 2, 'relates', 901);
    await withServer(CONFIGURED, tasksServer({ issues: [{ ...myIssue(1, 'Блокую', 3), relations: [blocks] }, { ...myIssue(2, 'Пов’язана', 3), relations: [relates] }] }).routes);
    renderWithToast(<Tasks ctx={makeCtx({ settings: CONFIGURED })} />);
    const chips = await screen.findAllByRole('button', { name: 'Пов’язані: 1' });
    expect(chips.map((c) => c.textContent).sort()).toEqual(['1', 'блокує 900']);
  });

  it('зв’язки не завантажились — плаский список і підказка', async () => {
    const base = tasksServer({ issues: make() }).routes['GET /issues.json'] as Handler;
    await open({ 'GET /issues.json': (c) => (c.url.searchParams.has('include') ? new Response('', { status: 500 }) : base(c)) });
    expect(await screen.findByText(/зв’язки не завантажились/)).toBeTruthy();
    expect(screen.queryByText('Епік')).toBeNull();
  });

  it('відповідь після закриття екрана нічого не ламає', async () => {
    const base = tasksServer({ issues: make() }).routes['GET /issues.json'] as Handler;
    for (const fail of [false, true]) {
      let release = (): void => undefined;
      const gate = new Promise<void>((r) => { release = r; });
      const srv = tasksServer({ issues: make() });
      await withServer({ ...CONFIGURED, url: `https://r${fail ? 2 : 1}.test` }, { ...srv.routes, 'GET /issues.json': async (c) => {
        if (!c.url.searchParams.has('include')) return base(c);
        await gate;
        return fail ? new Response('', { status: 500 }) : base(c);
      } });
      await fakeBrowser.storage.local.remove(Object.keys(await fakeBrowser.storage.local.get(null)).filter((k) => k.startsWith('cache:')));
      const ui = renderWithToast(<Tasks ctx={makeCtx({ settings: CONFIGURED })} />);
      await screen.findByText('Моя');
      ui.unmount();
      release();
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(screen.queryByText('Моя')).toBeNull();
  });

  it('«Граф» відкриває вкладку з графом', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Граф задач' }));
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://test/graph.html' });
  });
});

describe('таски — фільтри', () => {
  const V = { id: 9, name: '3.9.97' };
  const list = (): Issue[] => [
    { ...myIssue(1, 'Баг', 1), tracker: { id: 1, name: 'Bug' }, fixed_version: V },
    { ...myIssue(2, 'Фіча', 3), fixed_version: V },
    { ...myIssue(3, 'Без версії', 3) },
  ];
  const start = async () => {
    await withServer(CONFIGURED, tasksServer({ issues: list() }).routes);
    const ui = renderWithToast(<Tasks ctx={makeCtx({ settings: CONFIGURED })} />);
    await screen.findByRole('button', { name: 'Граф задач' });
    return ui;
  };
  const shown = (): string[] => ['Баг', 'Фіча', 'Без версії'].filter((t) => screen.queryByText(t));
  const options = (name: string): (string | null)[] => within(screen.getByLabelText(name)).getAllByRole('option').map((o) => o.textContent);

  it('поля поєднуються; варіанти — з задач; «Скинути» повертає все', async () => {
    const user = userEvent.setup();
    await start();
    await user.click(screen.getByRole('button', { name: 'Фільтри' }));
    expect(options('Трекер')).toEqual(['Трекер', 'Bug', 'Feature']);
    expect(options('Версія')).toEqual(['Версія', '(без версії)', '3.9.97']);
    await user.selectOptions(screen.getByLabelText('Версія'), '3.9.97');
    expect(shown()).toEqual(['Баг', 'Фіча']);
    await user.selectOptions(screen.getByLabelText('Статус'), 'In Progress');
    expect(shown()).toEqual(['Фіча']);
    await user.selectOptions(screen.getByLabelText('Трекер'), 'Bug');
    expect(shown()).toEqual([]);
    expect(screen.getByText('Зміни або скинь фільтри.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Скинути' }));
    expect(shown()).toHaveLength(3);
    await user.selectOptions(screen.getByLabelText('Версія'), '(без версії)');
    expect(shown()).toEqual(['Без версії']);
  });

  it('вибір переживає закриття popup і одразу видно; зниклий варіант лишається вибраним', async () => {
    const user = userEvent.setup();
    const ui = await start();
    await user.click(screen.getByRole('button', { name: 'Фільтри' }));
    await user.selectOptions(screen.getByLabelText('Трекер'), 'Bug');
    ui.unmount();
    await saveTaskFilter({ ...(await loadTaskFilter()), status: 'Зниклий' });
    await start();
    await waitFor(() => expect((screen.getByLabelText('Трекер') as HTMLSelectElement).value).toBe('Bug'));
    expect((screen.getByLabelText('Статус') as HTMLSelectElement).value).toBe('Зниклий');
    expect(screen.getByRole('button', { name: 'Фільтри' }).textContent).toBe('2');
  });
});

describe('таски — залежані', () => {
  it.each([[7, 0, '6 днів'], [8, 1, '7 днів'], [13, 1, '12 днів']])('%i грудня: чипів %i (без змін %s)', async (day, chips, days) => {
    freezeNow(new Date(2026, 11, day, 11, 0)); // задачі змінені 1 грудня
    await open();
    await screen.findByText('Епік');
    // Чужі задачі не позначаємо, хоч вони такі ж старі
    expect(screen.queryAllByTitle(/Без змін у Redmine/)).toHaveLength(chips);
    if (chips) expect(within(row('Моя')).getByText(`${days} тихо`)).toBeTruthy();
  });
});

describe('таски — «Взяти на себе»', () => {
  it('є лише на відкритих задачах не на мені', async () => {
    const { user } = await open();
    await screen.findByText('Епік');
    await user.click(within(row('Моя')).getByRole('button', { name: 'Дочірні: 2' }));
    const takes = within(row('Моя')).getAllByRole('button', TAKE); // на самій «Моїй» і закритій дочірній — немає
    expect(takes.map((b) => b.closest('li')?.textContent)).toEqual([expect.stringContaining('Чужа дочірня')]);
  });

  it('виконавець — я, статус — To Do; задача стає моєю', async () => {
    const { user, srv } = await open();
    await user.click(screen.getByRole('button', { name: /На команду/ }));
    await user.click(within(row('Блокер')).getByRole('button', TAKE));
    expect(await screen.findByText('#200 · Взяти на себе: Призначено → Іван Петренко, Статус → To Do')).toBeTruthy();
    expect(srv.puts).toEqual([{ id: 200, body: { issue: { assigned_to_id: 5, status_id: 2 } } }]);
    await waitFor(() => expect(within(row('Блокер')).queryByRole('button', TAKE)).toBeNull());
    expect(screen.queryByRole('button', { name: /На команду/ })).toBeNull();
  });

  it('дочірню взято — вона вже окремим рядком; «Скасувати» повертає статус і виконавця', async () => {
    const { user, srv } = await open();
    await user.click(await screen.findByRole('button', { name: 'Дочірні: 2' }));
    await user.click(within(kid('Чужа дочірня')).getByRole('button', TAKE));
    await waitFor(() => expect(row('Чужа дочірня').dataset.testid).toBe('task-103'));
    await user.click(await screen.findByRole('button', { name: 'Скасувати' }));
    await waitFor(() => expect(srv.puts[1]).toEqual({ id: 103, body: { issue: { assigned_to_id: 7, status_id: 4 } } }));
    await waitFor(() => expect(screen.queryByTestId('task-103')).toBeNull());
  });

  it('скасування: була нічия — знову нічия; Redmine повернув не все — видно', async () => {
    const issues = [...make(), { ...myIssue(300, 'Нічия', 1), assigned_to: undefined, parent: { id: 102 } }];
    const srv = tasksServer({ issues });
    let puts = 0;
    const put = srv.routes['PUT /issues/*'] as Handler;
    await withServer(CONFIGURED, { ...srv.routes, 'PUT /issues/*': (c) => (++puts === 4 ? new Response(null, { status: 204 }) : put(c)) });
    renderWithToast(<Tasks ctx={makeCtx({ settings: CONFIGURED })} />);
    const user = userEvent.setup();
    await screen.findByText('Епік');
    await user.click(within(row('Моя')).getByRole('button', { name: 'Дочірні: 3' }));
    await user.click(within(kid('Нічия')).getByRole('button', TAKE));
    await user.click(await screen.findByRole('button', { name: 'Скасувати' }));
    await waitFor(() => expect(srv.puts[1]?.body).toEqual({ issue: { assigned_to_id: '', status_id: 1 } }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Скасувати' })).toBeNull());
    await user.click(within(await waitFor(() => kid('Чужа дочірня'))).getByRole('button', TAKE));
    await user.click(await screen.findByRole('button', { name: 'Скасувати' }));
    expect(await screen.findByText('#103: Redmine повернув не все — перевір статус і виконавця')).toBeTruthy();
  });

  it('воркфлоу не пускає в To Do — нічого не записано, видно чому', async () => {
    const { user, srv } = await open({}, { allowed: { 103: [5] } });
    await user.click(await screen.findByRole('button', { name: 'Дочірні: 2' }));
    await user.click(within(kid('Чужа дочірня')).getByRole('button', TAKE));
    expect(await screen.findByText('Redmine не дозволяє перехід «Code Review» → «To Do»')).toBeTruthy();
    expect(srv.puts).toEqual([]);
  });

  it('закріплена чужа теж має кнопку, після взяття вона зникає', async () => {
    await togglePinned(200);
    const { user } = await open();
    const section = await screen.findByRole('region', { name: 'Закріплені' });
    await user.click(within(section).getByRole('button', TAKE));
    await waitFor(() => expect(within(section).queryByRole('button', TAKE)).toBeNull());
  });
});
