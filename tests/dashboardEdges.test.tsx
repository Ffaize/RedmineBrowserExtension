// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { setOkMark } from '../lib/storage';
import type { TimeEntry } from '../types/redmine';
import { entry } from './helpers';
import { issue, redmineServer, type Handler } from './fakeRedmine';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';

interface TipCtx { dataset: { label?: string }; label?: string; raw: unknown }
type ChartProps = { data: { labels: string[] }; options?: { plugins?: { tooltip?: { callbacks?: { label?: (c: TipCtx) => string } } } } };

// Canvas у jsdom немає: рендеримо результат колбеків підказок, щоб перевірити їхній текст
vi.mock('react-chartjs-2', () => ({
  Chart: ({ options }: ChartProps): ReactElement => {
    const label = options?.plugins?.tooltip?.callbacks?.label;
    return <div data-testid="bar-tip">{label?.({ dataset: { label: 'Години' }, raw: 2.5 })}|{label?.({ dataset: {}, raw: 1 })}</div>;
  },
  Doughnut: ({ options }: ChartProps): ReactElement => (
    <div data-testid="donut-tip">{options?.plugins?.tooltip?.callbacks?.label?.({ dataset: {}, label: 'PortX', raw: 3 })}</div>
  ),
}));

const { default: App } = await import('../entrypoints/dashboard/App');

const WED = new Date(2026, 11, 2, 11, 0);

async function open(entries: TimeEntry[], extra: Record<string, Handler> = {}, settings: Settings = CONFIGURED) {
  freezeNow(WED);
  const srv = redmineServer({ entries, issues: [issue(100, 'Сторінка звітів')] });
  const f = await withServer(settings, { ...srv.routes, ...extra });
  const user = userEvent.setup();
  renderWithToast(<App />);
  return { f, user, srv };
}

const kpi = (label: string): HTMLElement => screen.getByText(label).nextElementSibling as HTMLElement;
const entryCalls = (f: { calls: { url: URL }[] }) => f.calls.filter((c) => c.url.pathname === '/time_entries.json');

describe('дашборд — крайові випадки', () => {
  it('не налаштовано — екран підключення', async () => {
    freezeNow(WED);
    await withServer(DEFAULT_SETTINGS, {});
    renderWithToast(<App />);
    expect(await screen.findByText('Підключи Redmine')).toBeTruthy();
  });

  it('підказки графіків: «Години: 2.5 год», без назви набору — «: 1 год»; кругова — «PortX: 3 год»', async () => {
    await open([entry('2026-12-01', 3, { issue: 100 })]);
    expect((await screen.findByTestId('bar-tip')).textContent).toBe('Години: 2.5 год|: 1 год');
    expect(screen.getAllByTestId('donut-tip')[0]?.textContent).toBe('PortX: 3 год');
  });

  it('норму виконано — «Різниця» зелена', async () => {
    await open([entry('2026-12-01', 8, { issue: 100 }), entry('2026-12-02', 8, { issue: 100 })]);
    await screen.findByText('Всього');
    expect(kpi('Різниця').className).toContain('text-good');
    expect(kpi('Різниця').textContent).toBe('0 год');
  });

  it('без версій — чип лише зі спринтом', async () => {
    await open([], {}, { ...CONFIGURED, sprints: { ...CONFIGURED.sprints, versionRule: { name: '', firstSprint: 1, sprintsPerVersion: 1 } } });
    expect(await screen.findByText('S103 · 7/10')).toBeTruthy();
  });

  it('«Оновити» — новий запит повз кеш', async () => {
    const { f, user } = await open([entry('2026-12-01', 3)]);
    await screen.findByText('Всього');
    const before = entryCalls(f).length;
    await user.click(screen.getByRole('button', { name: /Оновити/ }));
    await waitFor(() => expect(entryCalls(f).length).toBeGreaterThan(before));
  });

  it('помилка → «Повторити» завантажує заново', async () => {
    let fail = true;
    const srv = redmineServer({ entries: [entry('2026-12-01', 3)] });
    const { user } = await open([], { 'GET /time_entries.json': (c) => (fail ? new Response('', { status: 500 }) : (srv.routes['GET /time_entries.json'] as Handler)(c)) });
    const retry = await screen.findByRole('button', { name: 'Повторити' });
    fail = false;
    await user.click(retry);
    expect(await screen.findByText('Всього')).toBeTruthy();
  });

  it('назви задач не завантажились — лише #id', async () => {
    await open([entry('2026-12-01', 3, { issue: 100 })], { 'GET /issues.json': () => new Response('', { status: 500 }) });
    await screen.findByText('Всього');
    await new Promise((r) => setTimeout(r, 30));
    expect(within(screen.getByRole('table')).getByRole('link').textContent?.trim()).toBe('#100');
  });

  it('фільтр проєктів: повторний клік знімає фільтр', async () => {
    const { user } = await open([entry('2026-12-01', 3, { project: [1, 'PortX'] }), entry('2026-12-01', 2, { project: [2, 'Atlas'] })]);
    await screen.findByText('Всього');
    await user.click(screen.getByRole('button', { name: 'Atlas' }));
    expect(kpi('Всього').textContent).toBe('2 год');
    await user.click(screen.getByRole('button', { name: 'Atlas' }));
    expect(kpi('Всього').textContent).toBe('5 год');
  });

  it('«Назад» → листопад, «Вперед» → знову грудень', async () => {
    const { user } = await open([]);
    await user.click(await screen.findByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('Листопад 2026')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Вперед' }));
    expect(await screen.findByText('Грудень 2026')).toBeTruthy();
  });

  it('діапазон: дати змінюються, порожнє значення ігнорується; майбутній діапазон — без запиту', async () => {
    const { f, user } = await open([entry('2026-11-20', 4)]);
    await user.click(await screen.findByRole('radio', { name: 'Діапазон' }));
    const from = screen.getByLabelText('Від') as HTMLInputElement;
    const to = screen.getByLabelText('До') as HTMLInputElement;
    expect([from.value, to.value]).toEqual(['2026-12-01', '2026-12-02']);
    fireEvent.change(from, { target: { value: '2026-11-15' } });
    await waitFor(() => expect(kpi('Всього').textContent).toBe('4 год'));
    fireEvent.change(from, { target: { value: '' } });
    expect(from.value).toBe('2026-11-15');
    fireEvent.change(to, { target: { value: '' } });
    expect(to.value).toBe('2026-12-02');
    const before = entryCalls(f).length;
    fireEvent.change(to, { target: { value: '2027-01-31' } });
    fireEvent.change(from, { target: { value: '2027-01-10' } });
    expect(await screen.findByText('За цей період записів немає')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 30));
    expect(entryCalls(f).filter((c) => c.url.searchParams.get('from') === '2027-01-10')).toHaveLength(0);
    expect(entryCalls(f).length).toBeGreaterThanOrEqual(before);
  });

  it('«Це норм» у календарі — у підказці з причиною', async () => {
    await setOkMark('2026-12-01', 'Відгул');
    await open([entry('2026-12-02', 8)]);
    expect(await screen.findByTitle('01.12.2026: 0 год · Відгул')).toBeTruthy();
  });

  it('записи на 0 год: відсотки 0%, ширина смужок без NaN', async () => {
    await open([entry('2026-12-01', 0, { issue: 100 })]);
    await screen.findByText('Всього');
    expect(screen.getAllByText('0%').length).toBeGreaterThan(0);
    const bars = Array.from(document.querySelectorAll<HTMLElement>('.bg-track > .bg-accent'));
    expect(bars.length).toBeGreaterThan(0);
    for (const b of bars) expect(b.style.width).toBe('0%');
  });

  it('таблиця: сортування за датою ↑/↓ і «Показати ще» після 50', async () => {
    const many = Array.from({ length: 60 }, (_, i) => entry(i % 2 ? '2026-12-01' : '2026-12-02', 0.25, { issue: 100 }));
    const { user } = await open(many);
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(51);
    await user.click(screen.getByRole('button', { name: 'Показати ще (10)' }));
    expect(within(table).getAllByRole('row')).toHaveLength(61);
    expect(screen.queryByRole('button', { name: /Показати ще/ })).toBeNull();
    const firstDate = (): string => within(table).getAllByRole('row')[1]?.children[0]?.textContent ?? '';
    expect(firstDate()).toBe('ср 02.12');
    await user.click(within(table).getByRole('button', { name: /Дата/ }));
    expect(within(table).getByRole('button', { name: 'Дата ↑' })).toBeTruthy();
    expect(firstDate()).toBe('вт 01.12');
    await user.click(within(table).getByRole('button', { name: /Дата/ }));
    expect(firstDate()).toBe('ср 02.12');
  });
});
