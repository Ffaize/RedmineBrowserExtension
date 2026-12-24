// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TrackerBadge } from '../components/TrackerBadge';
import App from '../entrypoints/graph/App';
import type { Issue, IssueRelation } from '../types/redmine';
import { fakeBrowser } from './fakeBrowser';
import type { Handler } from './fakeRedmine';
import { myIssue, tasksServer } from './fakeTasks';
import { CONFIGURED, renderWithToast, withServer } from './dom';

const OTHER = { id: 7, name: 'Vlad Gorshkov' };
const relation = (id: number, from: number, type: string, to: number): IssueRelation => ({ id, issue_id: from, issue_to_id: to, relation_type: type });
const make = (): Issue[] => {
  const r1 = relation(1, 2, 'relates', 4);
  const r2 = relation(2, 2, 'blocked', 5);
  return [
    { ...myIssue(1, 'Епік', 3, [2, 'Dispatch'], undefined, OTHER), tracker: { id: 3, name: 'Epic' } },
    { ...myIssue(2, 'Моя', 3), parent: { id: 1 }, relations: [r1, r2] },
    { ...myIssue(3, 'Закрита', 6, undefined, undefined, OTHER), parent: { id: 2 } },
    { ...myIssue(4, 'Сусід', 1, [2, 'Dispatch'], undefined, OTHER), relations: [r1, relation(3, 4, 'relates', 6)] },
    { ...myIssue(5, 'Блокер', 1, undefined, undefined, OTHER), tracker: { id: 1, name: 'Bug' }, relations: [r2, relation(4, 3, 'relates', 5)] },
    { ...myIssue(6, 'Далекий', 1, undefined, undefined, OTHER), relations: [relation(3, 4, 'relates', 6)] },
  ];
};

async function open(issues = make(), extra: Record<string, Handler> = {}) {
  const srv = tasksServer({ issues });
  const f = await withServer(CONFIGURED, { ...srv.routes, ...extra });
  renderWithToast(<App />);
  return { srv, f, user: userEvent.setup() };
}
const node = (text: string): HTMLElement => screen.getByText(text).closest('button') as HTMLElement;
const opacity = (text: string): string => (node(text).parentElement as HTMLElement).style.opacity;
const world = (): string => screen.getByTestId('world').style.transform;

describe('чип трекера', () => {
  it('у кожного виду своя іконка, назва як у Redmine', () => {
    renderWithToast(<>{['Epic', 'User Story', 'Bug', 'Feature', 'Task', 'Meeting'].map((n) => <TrackerBadge key={n} name={n} />)}</>);
    const icons = ['Epic', 'User Story', 'Bug', 'Feature', 'Task', 'Meeting'].map((n) => screen.getByTitle(n).querySelector('svg')?.innerHTML);
    expect(new Set(icons).size).toBe(6);
  });
});

describe('граф задач', () => {
  it('проєкти, трекери, чужі й закриті; лінії дочірніх і related', async () => {
    await open();
    await screen.findByText('Моя');
    expect(screen.getAllByRole('region').map((e) => e.getAttribute('aria-label'))).toEqual(['Dispatch', 'PortX']);
    expect(screen.getAllByText('Epic').length).toBeGreaterThan(0);
    expect(screen.queryByText('Далекий')).toBeNull();
    const edges = [...document.querySelectorAll('[data-edge]')].map((e) => `${e.getAttribute('data-edge')} ${e.getAttribute('data-kind')}`);
    // «2 заблокована 5» намальовано як «5 блокує 2»
    expect(edges.sort()).toEqual(['1-2 child', '2-3 child', '2-4 related', '3-5 related', '5-2 related']);
    // Зв'язок без стрілки веде зліва направо, хоч Redmine віддає його навпаки
    const starts = document.querySelector('[data-edge="3-5"] path')?.getAttribute('d');
    expect(starts).toMatch(/^M260 /);
    expect(document.querySelectorAll('[marker-end]')).toHaveLength(1);
  });

  it('прогрес епіка рахує й тих нащадків, яких на графі немає; «Оновити» перераховує', async () => {
    const extra = [7, 8].map((id): Issue => ({ ...myIssue(id, `Чужа гілка ${id}`, id === 7 ? 6 : 1, undefined, undefined, OTHER), parent: { id: 1 } }));
    const { user, srv } = await open([...make(), ...extra]);
    expect(await within(await screen.findByText('Епік').then(() => node('Епік'))).findByText('закрито 2 з 4')).toBeTruthy();
    expect(screen.queryByText('Чужа гілка 7')).toBeNull();
    (srv.issues.find((i) => i.id === 8) as Issue).status = { id: 6, name: 'Closed' };
    await user.click(screen.getByRole('button', { name: 'Оновити' }));
    expect(await within(node('Епік')).findByText('закрито 3 з 4')).toBeTruthy();
  });

  it('прогрес не завантажився — картка без нього', async () => {
    const base = tasksServer({ issues: make() }).routes['GET /issues.json'] as Handler;
    let failed = 0;
    await open(make(), { 'GET /issues.json': (c) => (c.url.searchParams.get('parent_id') === '1' ? (failed++, new Response('', { status: 500 })) : base(c)) });
    await screen.findByText('Епік');
    await waitFor(() => expect(failed).toBe(1));
    expect(screen.queryByText(/закрито/)).toBeNull();
  });

  it('клік: дотягує сусідів, підсвічує зв’язки з підписами; повторний — знімає', async () => {
    const { user } = await open();
    await screen.findByText('Моя');
    await user.click(node('Сусід'));
    await screen.findByText('Далекий');
    await waitFor(() => expect(opacity('Далекий')).toBe('1'));
    expect(opacity('Епік')).toBe('0.2');
    expect(screen.getAllByText('пов’язана з')).toHaveLength(2);
    await user.click(node('Моя'));
    expect(await screen.findByText('блокує', { selector: 'text' })).toBeTruthy();
    await waitFor(() => expect(document.querySelector('[role=status]')).toBeNull());
    await user.click(node('Моя'));
    expect(opacity('Епік')).toBe('1');
  });

  it('сусіди не завантажились — тост, граф на місці', async () => {
    const base = tasksServer({ issues: make() }).routes['GET /issues.json'] as Handler;
    const { user } = await open(make(), {
      'GET /issues.json': (c) => (c.url.searchParams.get('issue_id') === '4' && c.url.searchParams.get('limit') === '100' && document.querySelector('[aria-pressed=true]')
        ? new Response('', { status: 500 }) : base(c)),
    });
    await screen.findByText('Моя');
    await user.click(node('Сусід'));
    expect(await screen.findByText(/500/)).toBeTruthy();
    expect(node('Моя')).toBeTruthy();
  });

  it('пошук підсвічує; «Закриті» ховає; закрита вибрана не ламає перехід', async () => {
    const { user } = await open();
    await screen.findByText('Моя');
    await user.type(screen.getByLabelText('Пошук на графі'), '#5');
    expect([opacity('Блокер'), opacity('Моя')]).toEqual(['1', '0.2']);
    await user.clear(screen.getByLabelText('Пошук на графі'));
    fireEvent.click(node('Закрита'));
    fireEvent.click(screen.getByRole('switch', { name: 'Показувати закриті' }));
    expect(screen.queryByText('Закрита')).toBeNull();
    await waitFor(() => expect(document.querySelector('[role=status]')).toBeNull());
  });

  it('«Що мене блокує» лишає ланцюжок; клік там не дотягує сусідів; вимкнув — весь граф', async () => {
    const { user, f } = await open();
    await screen.findByText('Моя');
    const mode = screen.getByRole('switch', { name: 'Лише ланцюжок блокерів' });
    await user.click(mode);
    await waitFor(() => expect(screen.queryByText('Епік')).toBeNull());
    expect([screen.queryByText('Моя'), screen.queryByText('Блокер'), screen.queryByText('Сусід')].map(Boolean)).toEqual([true, true, false]);
    const n = f.calls.length;
    await user.click(node('Блокер'));
    expect(node('Блокер').getAttribute('aria-pressed')).toBe('true');
    expect(f.calls).toHaveLength(n);
    await user.click(mode);
    expect(screen.getByText('Епік')).toBeTruthy();
  });

  it('«Що мене блокує»: нічого — так і пишемо; збій — тост і весь граф', async () => {
    const free = make().map((i) => ({ ...i, relations: [] }));
    const base = tasksServer({ issues: free }).routes['GET /issues.json'] as Handler;
    let fail = false;
    const { user } = await open(free, { 'GET /issues.json': (c) => (fail ? new Response('', { status: 500 }) : base(c)) });
    await screen.findByText('Моя');
    const mode = screen.getByRole('switch', { name: 'Лише ланцюжок блокерів' });
    fail = true;
    await user.click(mode);
    expect(await screen.findByText(/500/)).toBeTruthy();
    expect(mode.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('Моя')).toBeTruthy();
    fail = false;
    await user.click(mode);
    expect(await screen.findByText('Тебе ніщо не блокує')).toBeTruthy();
  });

  it.each([false, true])('режим блокерів вимкнули до відповіді (збій: %s) — вона нічого не міняє', async (fail) => {
    let release = (): void => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    let hold = false;
    const base = tasksServer({ issues: make() }).routes['GET /issues.json'] as Handler;
    const { user } = await open(make(), { 'GET /issues.json': async (c) => {
      if (hold) { await gate; if (fail) return new Response('', { status: 500 }); }
      return base(c);
    } });
    await screen.findByText('закрито 1 з 2');
    const mode = screen.getByRole('switch', { name: 'Лише ланцюжок блокерів' });
    hold = true;
    await user.click(mode);
    await user.click(mode);
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText('Епік')).toBeTruthy();
    expect(screen.queryByText(/500/)).toBeNull();
  });

  it('«Взяти на себе» на картці: задача стає моєю, «Скасувати» повертає', async () => {
    const { user, srv } = await open();
    await screen.findByText('Моя');
    expect(screen.queryByRole('button', { name: 'Взяти на себе #2' })).toBeNull(); // моя
    expect(screen.queryByRole('button', { name: /#3$/ })).toBeNull(); // закрита
    await user.click(screen.getByRole('button', { name: 'Взяти на себе #5' }));
    expect(await screen.findByText('#5 · Взяти на себе: Призначено → Іван Петренко, Статус → To Do')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Взяти на себе #5' })).toBeNull());
    expect(within(node('Блокер')).getByText('To Do')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(await screen.findByRole('button', { name: 'Взяти на себе #5' })).toBeTruthy();
    expect(srv.puts.map((p) => p.body)).toEqual([{ issue: { assigned_to_id: 5, status_id: 2 } }, { issue: { assigned_to_id: 7, status_id: 1 } }]);
  });

  it('взяти не вдалося — тост; «Залогувати час» просить фон відкрити форму', async () => {
    const { user } = await open(make(), { 'PUT /issues/*': () => new Response('', { status: 403 }) });
    await screen.findByText('Моя');
    await user.click(screen.getByRole('button', { name: 'Взяти на себе #5' }));
    expect(await screen.findByText('Немає доступу або REST API вимкнено')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Залогувати час у #2' }));
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'openLog', issueId: 2 });
  });

  it('масштаб, перетягування, відкрити в Redmine', async () => {
    const { user } = await open();
    await screen.findByText('Моя');
    const canvas = screen.getByTestId('canvas');
    let last = world();
    const changed = (): void => { expect(world()).not.toBe(last); last = world(); };
    await user.click(screen.getByRole('button', { name: 'Збільшити' })); changed();
    await user.click(screen.getByRole('button', { name: 'Зменшити' })); changed();
    fireEvent.wheel(canvas, { deltaY: -200, clientX: 50, clientY: 50 }); changed();
    fireEvent.pointerMove(canvas, { clientX: 9, clientY: 9 });
    fireEvent.pointerDown(node('Моя'));
    fireEvent.pointerMove(canvas, { clientX: 5, clientY: 5 });
    expect(world()).toBe(last); // з картки не тягнемо
    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0 });
    fireEvent.pointerMove(canvas, { clientX: 30, clientY: 10 }); changed();
    fireEvent.pointerUp(canvas);
    fireEvent.pointerMove(canvas, { clientX: 90, clientY: 90 });
    expect(world()).toBe(last);
    await user.click(screen.getByRole('button', { name: 'Усе на екран' })); changed();
    await user.click(screen.getByRole('button', { name: 'Відкрити #2 в Redmine' }));
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: 'https://r.test/issues/2' });
  });

  it('помилка → «Повторити»; «Оновити» перечитує', async () => {
    let fail = true;
    const base = tasksServer({ issues: make() }).routes['GET /issues.json'] as Handler;
    const { user, f } = await open(make(), { 'GET /issues.json': (c) => (fail ? new Response('', { status: 403 }) : base(c)) });
    const retry = await screen.findByRole('button', { name: /Повторити|Спробувати/ });
    fail = false;
    await user.click(retry);
    await screen.findByText('Моя');
    const n = f.calls.length;
    await user.click(screen.getByRole('button', { name: 'Оновити' }));
    await waitFor(() => expect(f.calls.length).toBeGreaterThan(n));
  });

  it('тасок немає; не налаштовано', async () => {
    await open([]);
    expect(await screen.findByText('Відкритих тасок немає')).toBeTruthy();
    await withServer({ ...CONFIGURED, url: '', apiKey: '' }, {});
    expect(await screen.findByText('Підключи Redmine')).toBeTruthy();
    expect(within(document.body).queryByTestId('canvas')).toBeNull();
  });
});
