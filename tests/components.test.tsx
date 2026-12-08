// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TIP_HIDE_DELAY, TIP_SHOW_DELAY, WeekCard } from '../components/WeekCard';
import { useToast } from '../components/Toast';
import { Switch, Segmented } from '../components/ui';
import { useTheme } from '../components/hooks';
import { DEFAULT_RULES } from '../lib/rules';
import { monthWeeks } from '../lib/stats';
import { at, entry, WORKDAYS } from './helpers';
import { renderWithToast } from './dom';

const cfg = { normHours: 8, workdays: WORKDAYS, rules: DEFAULT_RULES };

describe('WeekCard', () => {
  const entries = [
    entry('2026-11-30', 5, { issue: 100, comments: 'верстка', activity: [10, 'Testing'] }),
    entry('2026-12-01', 8, { issue: 101 }),
  ];
  const ok = { '2026-12-01': { date: '2026-12-01', reason: 'Відгул' } };
  const week = monthWeeks(entries, '2026-11', '2026-12-02', cfg, ok, at('2026-12-02'))[0]!;

  it('день з 0 год у робочий день — червоні години; закритий з нестачею — замок', () => {
    const w = monthWeeks([], '2026-11', '2026-12-02', cfg, {}, at('2026-12-02'))[1]!;
    render(<WeekCard week={w} today="2026-12-02" />);
    const dayHours = screen.getAllByText('0').filter((el) => el.tagName === 'SPAN');
    // пн–пт без логів — червоні; вихідні без логів — «—» і лінія з галочкою, не червоні
    expect(dayHours.map((el) => el.className.includes('text-bad'))).toEqual([true, true, true, true, true]);
    expect(screen.getAllByText('—').map((el) => el.className.includes('text-bad'))).toEqual([false, false]);
    expect(screen.getAllByTestId('rest-day')).toHaveLength(2);
    expect(screen.getAllByTitle('Вихідний')).toHaveLength(2);
    expect(screen.getAllByTitle(/День закрито · не вистачає 8 год/).length).toBeGreaterThan(0);
  });

  it('заголовок тижня з сумою і нормою', () => {
    render(<WeekCard week={week} today="2026-12-02" />);
    expect(screen.getByText('30.11 – 30.11')).toBeTruthy();
    expect(screen.getByText((_, el) => el?.textContent === '5 / 8 год' && el.tagName === 'SPAN')).toBeTruthy();
  });

  it('підказка на сегменті: години, активність, коментар, #id і проєкт', () => {
    vi.useFakeTimers();
    const { container } = render(<WeekCard week={week} today="2026-12-02" issueTitles={new Map([[100, 'Сторінка звітів']])} issueStatuses={new Map([[100, 'Code Review']])} />);
    const seg = container.querySelector('.anim-bar > span') as HTMLElement;
    fireEvent.mouseEnter(seg);
    act(() => { vi.advanceTimersByTime(TIP_SHOW_DELAY); });
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toContain('5 год · Testing');
    expect(tip.textContent).toContain('верстка');
    expect(tip.textContent).toContain('#100 Сторінка звітів · PortX');
    expect(within(tip).getByText('Code Review').className).toContain('text-warn');
    fireEvent.mouseLeave(seg);
    act(() => { vi.advanceTimersByTime(TIP_HIDE_DELAY); });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('підказка з’являється лише після затримки; швидкий проліт мишею її не показує', () => {
    vi.useFakeTimers();
    const { container, unmount } = render(<WeekCard week={week} today="2026-12-02" />);
    const seg = container.querySelector('.anim-bar > span') as HTMLElement;
    fireEvent.mouseEnter(seg);
    act(() => { vi.advanceTimersByTime(TIP_SHOW_DELAY - 10); });
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseLeave(seg);
    act(() => { vi.advanceTimersByTime(TIP_SHOW_DELAY); });
    expect(screen.queryByRole('tooltip')).toBeNull();
    // таймер, що лишився при розмонтуванні, не падає
    fireEvent.mouseEnter(seg);
    unmount();
    act(() => { vi.advanceTimersByTime(TIP_SHOW_DELAY); });
  });

  it('клік по відкритому дню — логування; по закритому — нічого', () => {
    const onDay = vi.fn();
    const w = monthWeeks(entries, '2026-12', '2026-12-02', cfg, {}, at('2026-12-02'))[0]!;
    render(<WeekCard week={w} today="2026-12-02" onDayClick={onDay} />);
    fireEvent.click(screen.getByText('сьогодні'));
    expect(onDay).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-02' }));
  });

  it('клік або Enter по сегменту відкритого дня — змінити запис (не логування дня); закритий день — без кліку', () => {
    vi.useFakeTimers();
    const onDay = vi.fn();
    const onEntry = vi.fn();
    const open = [entries[1]!, entry('2026-12-02', 1)];
    const w = monthWeeks([entries[0]!, ...open],'2026-12', '2026-12-02', cfg, {}, at('2026-12-02'))[0]!;
    const { unmount } = render(<WeekCard week={w} today="2026-12-02" onDayClick={onDay} onEntryClick={onEntry} />);
    const seg = screen.getByRole('button', { name: 'Змінити запис: 8 год #101' });
    fireEvent.mouseEnter(seg);
    act(() => { vi.advanceTimersByTime(TIP_SHOW_DELAY); });
    expect(screen.getByRole('tooltip').textContent).toContain('Клік — змінити або видалити');
    fireEvent.click(seg);
    expect(onEntry).toHaveBeenCalledWith(open[0]);
    expect(onDay).not.toHaveBeenCalled();
    expect(screen.queryByRole('tooltip')).toBeNull();
    const noIssue = screen.getByRole('button', { name: 'Змінити запис: 1 год' });
    fireEvent.keyDown(noIssue, { key: 'a' });
    expect(onEntry).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(noIssue, { key: 'Enter' });
    expect(onEntry).toHaveBeenLastCalledWith(open[1]);
    expect(onDay).not.toHaveBeenCalled();
    unmount();

    // листопад закрито: сегменти не клікабельні, у підказці немає «клік — змінити»
    const { container } = render(<WeekCard week={week} today="2026-12-02" onEntryClick={onEntry} />);
    expect(screen.queryByRole('button')).toBeNull();
    fireEvent.mouseEnter(container.querySelector('.anim-bar > span') as HTMLElement);
    act(() => { vi.advanceTimersByTime(TIP_SHOW_DELAY); });
    expect(screen.getByRole('tooltip').textContent).not.toContain('Клік');
  });

  it('AsyncDaily: кнопка лише в днях із записами (і в закритих), не відкриває логування', () => {
    const onDay = vi.fn();
    const onCopy = vi.fn();
    render(<WeekCard week={week} today="2026-12-02" onDayClick={onDay} onDayCopy={onCopy} />);
    fireEvent.click(screen.getByRole('button', { name: 'AsyncDaily за пн 30.11' }));
    expect(onCopy).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-11-30' }));
    expect(onDay).not.toHaveBeenCalled();
    expect(screen.getAllByRole('button', { name: /AsyncDaily/ })).toHaveLength(1);
  });

  it('день рівно на норму закінчується на рисці норми: проміжки між сегментами не подовжують смугу', () => {
    const es = [
      entry('2026-12-03', 3, { issue: 1 }), entry('2026-12-03', 3, { issue: 2 }), entry('2026-12-03', 2, { issue: 3 }),
      entry('2026-12-04', 9, { issue: 4 }),
    ];
    const w = monthWeeks(es, '2026-12', '2026-12-04', cfg, {}, at('2026-12-04')).find((x) => x.days.some((d) => d.date === '2026-12-03'))!;
    expect(w.scale).toBe(9);
    const { container } = render(<WeekCard week={w} today="2026-12-04" />);
    const thu = w.days.findIndex((d) => d.date === '2026-12-03');
    const row = container.querySelectorAll('.anim-bar')[thu]!.parentElement!;
    const widths = [...row.querySelectorAll<HTMLElement>('.anim-bar > span')].map((el) => el.style.width);
    // 3 сегменти → 2 проміжки по 2px; кожен, крім останнього, віддає 2px на свій проміжок
    expect(widths.map((x) => x.endsWith(' - 2px)'))).toEqual([true, true, false]);
    const pcts = widths.map((x) => parseFloat(x.replace('calc(', '')));
    expect(pcts[0]).toBeCloseTo(100 / 3, 3);
    expect(pcts[2]).toBeCloseTo(200 / 9, 3);
    // Відсотки сегментів + 2·2px проміжків − 2·2px = позиція риски (8 з 9 год)
    const marker = row.querySelector<HTMLElement>('span[aria-hidden="true"].absolute')!;
    expect(pcts.reduce((a, b) => a + b, 0)).toBeCloseTo(parseFloat(marker.style.left), 2);
    expect(parseFloat(marker.style.left)).toBeCloseTo(800 / 9, 3);
  });

  it('«Це норм» — галочка', () => {
    const w = monthWeeks(entries, '2026-12', '2026-12-02', cfg, ok, at('2026-12-02'))[0]!;
    render(<WeekCard week={w} today="2026-12-02" />);
    expect(screen.getByTitle('Позначено «Це норм»')).toBeTruthy();
  });

  it('виконана норма — галочка «Норму виконано»; неповний день і вихідний — ні', () => {
    const w = monthWeeks(entries, '2026-12', '2026-12-02', cfg, {}, at('2026-12-02'))[0]!;
    const full = { ...w, days: w.days.map((d, i) => (i === 0 ? { ...d, hours: d.norm } : i === 1 ? { ...d, hours: d.norm - 1 } : d)) };
    render(<WeekCard week={full} today="2026-12-02" />);
    expect(screen.getAllByTitle('Норму виконано')).toHaveLength(1);
  });
});

function ToastButton({ undo, duration }: { undo?: () => Promise<void>; duration?: number }) {
  const toast = useToast();
  return <button type="button" onClick={() => toast({ text: 'Готово', undo, duration })}>show</button>;
}

describe('Toast', () => {
  it('«Скасувати» викликає undo і ховає тост', async () => {
    const undo = vi.fn(async () => undefined);
    const user = userEvent.setup();
    renderWithToast(<ToastButton undo={undo} />);
    await user.click(screen.getByText('show'));
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(undo).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText('Готово')).toBeNull());
  });

  it('хрестик закриває тост одразу, undo не викликається', async () => {
    const undo = vi.fn(async () => undefined);
    const user = userEvent.setup();
    renderWithToast(<ToastButton undo={undo} duration={60_000} />);
    await user.click(screen.getByText('show'));
    await user.click(screen.getByRole('button', { name: 'Закрити' }));
    expect(screen.queryByText('Готово')).toBeNull();
    expect(undo).not.toHaveBeenCalled();
  });

  it('помилка в undo показується, а не ковтається', async () => {
    const user = userEvent.setup();
    renderWithToast(<ToastButton undo={async () => { throw new Error('Запис уже видалено'); }} />);
    await user.click(screen.getByText('show'));
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(await screen.findByText('Запис уже видалено')).toBeTruthy();
  });

  it('зникає після заданого часу (5 с)', async () => {
    vi.useFakeTimers();
    renderWithToast(<ToastButton duration={5000} />);
    fireEvent.click(screen.getByText('show'));
    expect(screen.getByText('Готово')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(4900); });
    expect(screen.getByText('Готово')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.queryByText('Готово')).toBeNull();
  });
});

describe('ui', () => {
  it('Switch — role=switch і aria-checked', () => {
    const onChange = vi.fn();
    render(<Switch label="Нагадування" checked={false} onChange={onChange} />);
    const sw = screen.getByRole('switch', { name: 'Нагадування' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('Segmented — вибір варіанта', () => {
    const onChange = vi.fn();
    render(<Segmented value="a" onChange={onChange} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} />);
    expect(screen.getByRole('radio', { name: 'A' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'B' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('тема: dark / light / системна', () => {
    function T({ t }: { t: 'dark' | 'light' | 'system' }) { useTheme(t); return null; }
    const { rerender } = render(<T t="dark" />);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    rerender(<T t="light" />);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
    rerender(<T t="system" />);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });
});
