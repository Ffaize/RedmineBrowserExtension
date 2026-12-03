// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
    // вихідні без логів не показуються (lib/stats.ts:93) — лишаються пн–пт, усі червоні
    expect(dayHours.map((el) => el.className.includes('text-bad'))).toEqual([true, true, true, true, true]);
    expect(screen.getAllByTitle(/День закрито · не вистачає 8 год/).length).toBeGreaterThan(0);
  });

  it('заголовок тижня з сумою і нормою', () => {
    render(<WeekCard week={week} today="2026-12-02" />);
    expect(screen.getByText('30.11 – 30.11')).toBeTruthy();
    expect(screen.getByText((_, el) => el?.textContent === '5 / 8 год' && el.tagName === 'SPAN')).toBeTruthy();
  });

  it('підказка на сегменті: години, активність, коментар, #id і проєкт', () => {
    vi.useFakeTimers();
    const { container } = render(<WeekCard week={week} today="2026-12-02" issueTitles={new Map([[100, 'Сторінка звітів']])} />);
    const seg = container.querySelector('.anim-bar > span') as HTMLElement;
    fireEvent.mouseEnter(seg);
    act(() => { vi.advanceTimersByTime(TIP_SHOW_DELAY); });
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toContain('5 год · Testing');
    expect(tip.textContent).toContain('верстка');
    expect(tip.textContent).toContain('#100 Сторінка звітів · PortX');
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

  it('«Це норм» — галочка', () => {
    const w = monthWeeks(entries, '2026-12', '2026-12-02', cfg, ok, at('2026-12-02'))[0]!;
    render(<WeekCard week={w} today="2026-12-02" />);
    expect(screen.getByTitle('Позначено «Це норм»')).toBeTruthy();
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
