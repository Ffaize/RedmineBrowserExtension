// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { entry } from './helpers';
import { issue, redmineServer } from './fakeRedmine';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';

// Canvas у jsdom немає — графіки підміняємо, перевіряємо передані дані
vi.mock('react-chartjs-2', () => ({
  Chart: ({ data }: { data: { labels: string[]; datasets: { label: string; data: number[] }[] } }): ReactElement => (
    <div data-testid="bar">{JSON.stringify({ labels: data.labels, datasets: data.datasets.map((d) => ({ label: d.label, data: d.data })) })}</div>
  ),
  Doughnut: ({ data }: { data: { labels: string[]; datasets: { data: number[] }[] } }): ReactElement => (
    <div data-testid="donut">{JSON.stringify({ labels: data.labels, data: data.datasets[0]?.data })}</div>
  ),
}));

const { default: App } = await import('../entrypoints/dashboard/App');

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
  await screen.findByText('Всього');
  return { f, user };
}

const kpi = (label: string): string => (screen.getByText(label).nextElementSibling?.textContent ?? '');

describe('дашборд', () => {
  it('KPI за місяць: всього, норма до сьогодні, різниця, середнє, без логів', async () => {
    await open();
    expect(screen.getByText('Грудень 2026')).toBeTruthy();
    expect(kpi('Всього')).toBe('10 год');
    expect(kpi('Норма до сьогодні')).toBe('16 год');
    expect(kpi('Різниця')).toBe('−6 год');
    expect(kpi('Середнє за роб. день')).toBe('5 год');
    expect(kpi('Днів без логів')).toBe('0');
  });

  it('чип поточного спринту: «3.9.96 · S103 · 7/10»', async () => {
    await open();
    expect(screen.getByText('3.9.96 · S103 · 7/10')).toBeTruthy();
  });

  it('фільтр проєктів змінює KPI і таблицю', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Atlas CRM' }));
    expect(kpi('Всього')).toBe('3 год');
    expect(screen.getByText('Записи (1)')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Усі' }));
    expect(kpi('Всього')).toBe('10 год');
  });

  it('графік по днях: години і лінія норми (вихідні — 0)', async () => {
    await open();
    const data = JSON.parse(screen.getByTestId('bar').textContent ?? '{}') as { labels: string[]; datasets: { label: string; data: number[] }[] };
    expect(data.labels).toEqual(['вт 01.12', 'ср 02.12']);
    expect(data.datasets.find((d) => d.label === 'Години')?.data).toEqual([7, 3]);
    expect(data.datasets.find((d) => d.label === 'Норма')?.data).toEqual([8, 8]);
  });

  it('кругові: проєкти й активності з годинами', async () => {
    await open();
    const [projects, activities] = screen.getAllByTestId('donut').map((d) => JSON.parse(d.textContent ?? '{}') as { labels: string[]; data: number[] });
    expect(projects).toEqual({ labels: ['PortX', 'Atlas CRM', 'Internal'], data: [6, 3, 1] });
    expect(activities?.labels).toEqual(['Development', 'Testing', 'Meetings']);
  });

  it('топ задач: посилання {url}/issues/{id}, «Без задачі» окремо', async () => {
    await open();
    // Теми задач приходять окремим запитом — чекаємо саме посилання з темою, а не будь-яке
    const [link] = await screen.findAllByRole<HTMLAnchorElement>('link', { name: /Сторінка звітів/ });
    expect(link?.href).toBe('https://r.test/issues/100');
    expect(link?.target).toBe('_blank');
    expect(screen.getByText('Без задачі (1 зап.)')).toBeTruthy();
  });

  it('таблиця записів сортується за годинами', async () => {
    const { user } = await open();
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
    await waitFor(() => expect(kpi('Всього')).toBe('18 год'));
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

  it('календар: кольори днів за нормою', async () => {
    await open();
    expect(screen.getByTitle('01.12.2026: 7 год').getAttribute('style')).toContain('rgb(235, 194, 119)');
    // майбутній день не фарбується як «0 год»
    const future = screen.getByTitle('03.12.2026: 0 год').getAttribute('style') ?? '';
    expect(future).not.toContain('rgb(235, 194, 119)');
    expect(future).not.toMatch(/rgb\(2[0-9]{2}, [0-9]{1,2}, [0-9]{1,2}\)/);
  });
});
