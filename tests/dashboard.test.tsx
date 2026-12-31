// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../entrypoints/dashboard/App';
import { entry } from './helpers';
import { issue, redmineServer } from './fakeRedmine';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';

const ENTRIES = [
  entry('2026-12-01', 6, { issue: 100, project: [1, 'PortX'] }),
  entry('2026-12-01', 1, { project: [3, 'Internal'], activity: [12, 'Meetings'] }),
  entry('2026-12-02', 3, { issue: 200, project: [2, 'Atlas CRM'], activity: [10, 'Testing'], comments: 'тест; «лапки»' }),
  entry('2026-11-30', 8, { issue: 100 }),
];

async function open(entries = ENTRIES) {
  freezeNow(new Date(2026, 11, 2, 11, 0));
  const f = await withServer(CONFIGURED, redmineServer({ entries, issues: [issue(100, 'Сторінка звітів'), issue(200, 'CRM')] }).routes);
  const user = userEvent.setup();
  renderWithToast(<App />);
  await screen.findByText('днів без логів');
  return { f, user };
}

const kpi = (label: string): string => (screen.getByText(label).parentElement?.textContent ?? '');
const ring = (): string => screen.getByRole('img', { name: /^Залоговано/ }).getAttribute('aria-label') ?? '';
const panel = (name: string): string[] => [...screen.getByRole('region', { name }).querySelectorAll('.truncate')].map((e) => {
  const row = e.parentElement as HTMLElement;
  return [...row.children].map((c) => c.textContent).join(' | ');
});

describe('статистика', () => {
  it('кільце місяця: залоговано з максимуму, скільки бракує і за які дні', async () => {
    await open();
    expect(screen.getByText('Грудень 2026')).toBeTruthy();
    expect(ring()).toBe('Залоговано 10 з 184 год');
    expect(screen.getByText('Бракує 6 год')).toBeTruthy();
    expect(screen.getByText('5 год за сьогодні')).toBeTruthy();
    expect(screen.getByText('1 год за 01.12')).toBeTruthy();
    expect(kpi('год на день')).toBe('5год на деньу середньому');
    expect(kpi('днів без логів')).toBe('0днів без логівз 2 робочих');
  });

  it('фільтр проєктів: частка часу в кільці й лише їхні записи; норма не міняється', async () => {
    const { user } = await open();
    expect(screen.queryByRole('group', { name: 'Проєкти' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Усі проєкти' }));
    const chips = within(screen.getByRole('group', { name: 'Проєкти' }));
    await user.click(chips.getByRole('button', { name: 'Atlas CRM' }));
    expect(ring()).toBe('Залоговано 3 з 10 год');
    expect(screen.getByText('30% усього часу')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Проєкти: 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Усі записи/ }).textContent).toBe('Усі записи1 запис');
    expect(kpi('год на день')).toContain('5');
    await user.click(chips.getByRole('button', { name: 'Atlas CRM' }));
    expect(ring()).toContain('10 з 184');
    await user.click(chips.getByRole('button', { name: 'PortX' }));
    await user.click(chips.getByRole('button', { name: 'Усі' }));
    expect(ring()).toContain('10 з 184');
  });

  it('фільтр лишився, а в новому періоді записів немає — 0%, і його можна скинути', async () => {
    const { user } = await open(ENTRIES.filter((e) => e.spent_on >= '2026-12-01'));
    await user.click(screen.getByRole('button', { name: 'Усі проєкти' }));
    await user.click(within(screen.getByRole('group', { name: 'Проєкти' })).getByRole('button', { name: 'PortX' }));
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('0% усього часу')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Проєкти: 1' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Усі' }));
    expect(screen.queryByText('0% усього часу')).toBeNull();
  });

  it('дні: повний, неповний, вихідний і майбутній; підказка з годинами', async () => {
    await open([entry('2026-12-01', 8), entry('2026-12-02', 3)]);
    const level = (title: string): string | null => screen.getByTitle(title).getAttribute('data-level');
    expect(level('01.12.2026: 8 год')).toBe('full');
    expect(level('02.12.2026: 3 год')).toBe('low');
    expect(level('03.12.2026: 0 год')).toBe('future');
    expect(screen.getByRole('region', { name: 'Години по днях' }).querySelectorAll('li[title]')).toHaveLength(31);
  });

  it('рекорд стріку не менший за найдовший у показаному періоді', async () => {
    const { user } = await open(['2026-11-03', '2026-11-04', '2026-11-05'].map((d) => entry(d, 8)));
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('рекорд 3 · у періоді 3')).toBeTruthy();
  });

  it('смужки: проєкти, що робив, топ задач із посиланнями', async () => {
    await open();
    expect(panel('Проєкти')).toEqual(['PortX | 6 | 60%', 'Atlas CRM | 3 | 30%', 'Internal | 1 | 10%']);
    expect(panel('Що робив').map((x) => x.split(' | ')[0])).toEqual(['Development', 'Testing', 'Meetings']);
    // Теми задач приходять окремим запитом
    const link = await screen.findByRole<HTMLAnchorElement>('link', { name: '#100 Сторінка звітів' });
    expect([link.href, link.target]).toEqual(['https://r.test/issues/100', '_blank']);
    expect(panel('Топ задач').at(-1)).toBe('Без задачі | 1 | 10%');
  });

  it('таблиця записів сортується за годинами', async () => {
    const { user } = await open();
    expect(screen.queryByRole('table')).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Усі записи/ }));
    const table = screen.getByRole('table');
    const hoursCol = (): string[] => within(table).getAllByRole('row').slice(1).map((r) => r.children[1]?.textContent ?? '');
    expect(hoursCol()).toEqual(['3', '1', '6']); // дата ↓, потім id
    await user.click(within(table).getByRole('button', { name: /Год/ }));
    expect(hoursCol()).toEqual(['6', '3', '1']);
    await user.click(within(table).getByRole('button', { name: /Год/ }));
    expect(hoursCol()).toEqual(['1', '3', '6']);
  });

  it('CSV містить відфільтровані записи', async () => {
    const { user } = await open();
    let blob: Blob | null = null;
    URL.createObjectURL = (b: Blob) => { blob = b; return 'blob:x'; };
    await user.click(screen.getByRole('button', { name: /CSV/ }));
    const text = await (blob as unknown as Blob).text();
    expect(text.split('\r\n')).toHaveLength(4);
    expect(text).toContain('"тест; «лапки»"');
  });

  it('період «Спринт»: S103 з 24.11, запит за весь спринт до сьогодні', async () => {
    const { user, f } = await open();
    await user.click(screen.getByRole('radio', { name: 'Спринт' }));
    expect(await screen.findByText('Спринт 103 · 24.11 – 07.12')).toBeTruthy();
    expect(f.calls.some((c) => c.url.searchParams.get('from') === '2026-11-24' && c.url.searchParams.get('to') === '2026-12-02')).toBe(true);
    await waitFor(() => expect(ring()).toContain('18 з 80 год'));
  });

  it('стрілки: вперед за сьогодні недоступно; назад — листопад', async () => {
    const { user } = await open();
    expect((screen.getByRole('button', { name: 'Вперед' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('Листопад 2026')).toBeTruthy();
  });

  it('порожній період — окремий стан', async () => {
    await open([]);
    expect(await screen.findByText('За цей період записів немає')).toBeTruthy();
  });

  it('помилка — стан помилки з «Повторити»', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    await withServer(CONFIGURED, { 'GET /time_entries.json': () => new Response('', { status: 500 }) });
    renderWithToast(<App />);
    expect(await screen.findByText('Помилка Redmine: HTTP 500')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Повторити' })).toBeTruthy();
  });
});
