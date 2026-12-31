// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../entrypoints/dashboard/App';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { replaceAbsences, setOkMark } from '../lib/storage';
import type { TimeEntry } from '../types/redmine';
import { entry } from './helpers';
import { issue, redmineServer, type Handler } from './fakeRedmine';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';

const WED = new Date(2026, 11, 2, 11, 0);

async function open(entries: TimeEntry[], extra: Record<string, Handler> = {}, settings: Settings = CONFIGURED) {
  freezeNow(WED);
  const srv = redmineServer({ entries, issues: [issue(100, 'Сторінка звітів')] });
  const f = await withServer(settings, { ...srv.routes, ...extra });
  const user = userEvent.setup();
  renderWithToast(<App />);
  return { f, user, srv };
}

const ring = (): string => screen.getByRole('img', { name: /^Залоговано/ }).getAttribute('aria-label') ?? '';
const entryCalls = (f: { calls: { url: URL }[] }) => f.calls.filter((c) => c.url.pathname === '/time_entries.json');

describe('дашборд — крайові випадки', () => {
  it('не налаштовано — екран підключення', async () => {
    freezeNow(WED);
    await withServer(DEFAULT_SETTINGS, {});
    renderWithToast(<App />);
    expect(await screen.findByText('Підключи Redmine')).toBeTruthy();
  });

  it('норму виконано з запасом — «понад норму», без списку днів', async () => {
    await open([entry('2026-12-01', 8, { issue: 100 }), entry('2026-12-02', 9.5, { issue: 100 })]);
    expect(await screen.findByText('Норму виконано')).toBeTruthy();
    expect(screen.getByText('+1.5 год понад норму')).toBeTruthy();
    expect(screen.queryByText(/год за /)).toBeNull();
  });

  it('багато днів з нестачею — три останні й «і ще N»; закриті позначено', async () => {
    const { user } = await open([entry('2026-12-02', 8)]);
    await user.click(await screen.findByRole('button', { name: 'Назад' }));
    expect(await screen.findByText('8 год за 30.11, день закрито')).toBeTruthy();
    expect(screen.getByText('8 год за 27.11, день закрито')).toBeTruthy();
    expect(screen.getByText('і ще 18 днів')).toBeTruthy();
  });

  it('період «Версія» — 42 дні; 1-ше число з місяцем', async () => {
    const { user } = await open([entry('2026-12-01', 3)]);
    await user.click(await screen.findByRole('radio', { name: 'Версія' }));
    expect(await screen.findByText('Версія 3.9.96 · S102–S104')).toBeTruthy();
    const chart = within(await screen.findByRole('region', { name: 'Години по днях' }));
    expect(chart.getAllByTitle(/год/)).toHaveLength(42);
    expect(chart.getByText('01.12')).toBeTruthy();
  });

  it('тиждень — з назвами днів; відсутність і «Це норм» у підказці', async () => {
    await setOkMark('2026-12-01', 'Відгул');
    await replaceAbsences([{ id: 'a', kind: 'vacation', from: '2026-12-04', to: '2026-12-04', part: 'day', start: '', end: '', note: '' }]);
    const { user } = await open([entry('2026-12-02', 8)]);
    await user.click(await screen.findByRole('radio', { name: 'Тиждень' }));
    expect(await screen.findByText('пн 30')).toBeTruthy();
    expect(screen.getByTitle('01.12.2026: 0 год · Відгул').getAttribute('data-level')).toBe('ok');
    expect(screen.getByTitle(/^04\.12\.2026: 0 год · Відпустка/).getAttribute('data-level')).toBe('off');
    expect(screen.getByTitle('30.11.2026: 0 год').getAttribute('data-level')).toBe('zero');
  });

  it('без робочих днів у періоді лінії норми немає', async () => {
    const { user } = await open([entry('2026-11-28', 2)]);
    await user.click(await screen.findByRole('radio', { name: 'Свій період' }));
    fireEvent.change(screen.getByLabelText('Від'), { target: { value: '2026-11-28' } });
    fireEvent.change(screen.getByLabelText('До'), { target: { value: '2026-11-29' } });
    const chart = await screen.findByRole('region', { name: 'Години по днях' });
    await waitFor(() => expect(chart.querySelectorAll('li')).toHaveLength(2));
  });

  it('понад 5 рядків — решта за «Показати всі»', async () => {
    const { user } = await open(Array.from({ length: 7 }, (_, i) => entry('2026-12-01', i + 1, { issue: 200 + i })));
    const top = within(await screen.findByRole('region', { name: 'Топ задач' }));
    expect(top.getAllByRole('link')).toHaveLength(5);
    await user.click(top.getByRole('button', { name: 'Показати всі (7)' }));
    expect(top.getAllByRole('link')).toHaveLength(7);
  });

  it('«Оновити» — новий запит повз кеш', async () => {
    const { f, user } = await open([entry('2026-12-01', 3)]);
    await screen.findByText('днів без логів');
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
    expect(await screen.findByText('днів без логів')).toBeTruthy();
  });

  it('назви задач не завантажились — лише #id', async () => {
    const { user } = await open([entry('2026-12-01', 3, { issue: 100 })], { 'GET /issues.json': () => new Response('', { status: 500 }) });
    await screen.findByText('днів без логів');
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByRole('link').textContent?.trim()).toBe('#100');
    await user.click(screen.getByRole('button', { name: /^Усі записи/ }));
    expect(within(screen.getByRole('table')).getByRole('link').textContent?.trim()).toBe('#100');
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
    await user.click(await screen.findByRole('radio', { name: 'Свій період' }));
    const from = screen.getByLabelText('Від') as HTMLInputElement;
    const to = screen.getByLabelText('До') as HTMLInputElement;
    expect([from.value, to.value]).toEqual(['2026-12-01', '2026-12-02']);
    fireEvent.change(from, { target: { value: '2026-11-15' } });
    await waitFor(() => expect(ring()).toContain('Залоговано 4 з'));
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

  it('записи на 0 год: відсотки 0%, ширина смужок без NaN', async () => {
    await open([entry('2026-12-01', 0, { issue: 100 })]);
    await screen.findByText('днів без логів');
    expect(screen.getAllByText('0%').length).toBeGreaterThan(0);
    const bars = Array.from(document.querySelectorAll<HTMLElement>('.bg-track > .bg-accent'));
    expect(bars.length).toBeGreaterThan(0);
    for (const b of bars) expect(b.style.width).toBe('0%');
  });

  it('таблиця: сортування за датою ↑/↓ і «Показати ще» після 50', async () => {
    const many = Array.from({ length: 60 }, (_, i) => entry(i % 2 ? '2026-12-01' : '2026-12-02', 0.25, { issue: 100 }));
    const { user } = await open(many);
    await user.click(await screen.findByRole('button', { name: /^Усі записи/ }));
    const table = screen.getByRole('table');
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
