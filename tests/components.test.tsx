// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TIP_HIDE_DELAY, TIP_SHOW_DELAY, WeekCard } from '../components/WeekCard';
import { useToast } from '../components/Toast';
import { Switch, Segmented } from '../components/ui';
import { useTheme } from '../components/hooks';
import { DEFAULT_RULES } from '../lib/rules';
import { monthWeeks, type WeekSummary } from '../lib/stats';
import { issue } from './fakeRedmine';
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

  it('згорнутий тиждень: нестача чипом, клік розгортає і згортає; закритий підписано', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<WeekCard week={week} today="2026-12-02" collapsed />);
    const head = screen.getByRole('button', { name: /30\.11/ });
    expect(head.textContent).toContain('−3 · закрито');
    expect(screen.queryByText('пн 30.11')).toBeNull();
    await user.click(head);
    expect(screen.getByText('пн 30.11')).toBeTruthy();
    await user.click(head);
    expect(screen.queryByText('пн 30.11')).toBeNull();
    unmount();
    const open = monthWeeks([], '2026-12', '2026-12-02', cfg, {}, at('2026-12-02'))[0]!;
    render(<WeekCard week={open} today="2026-12-02" title="Цей тиждень" collapsed />);
    expect(screen.getByRole('button').textContent).toContain('Цей тиждень−8');
  });

  it('підказка на сегменті: години, активність, коментар, #id і проєкт', () => {
    vi.useFakeTimers();
    const { container } = render(<WeekCard week={week} today="2026-12-02" issues={new Map([[100, { ...issue(100, 'Сторінка звітів'), status: { id: 3, name: 'Code Review' } }]])} />);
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

  it('підказка поза карткою (не перекривається сусідніми); над сегментом, а біля верху вікна — під ним', () => {
    vi.useFakeTimers();
    const { container } = render(<WeekCard week={week} today="2026-12-02" />);
    const seg = container.querySelector('.anim-bar > span') as HTMLElement;
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(120);
    const rect = vi.spyOn(seg, 'getBoundingClientRect');
    const at = (top: number): DOMRect => ({ left: 100, width: 40, top, bottom: top + 8 }) as DOMRect;
    rect.mockReturnValue(at(300));
    fireEvent.mouseEnter(seg);
    act(() => { vi.advanceTimersByTime(TIP_SHOW_DELAY); });
    const tip = screen.getByRole('tooltip');
    expect(container.contains(tip)).toBe(false);
    expect(tip.style.top).toBe('292px');
    expect(tip.style.transform).toBe('translateY(-100%)');
    rect.mockReturnValue(at(60));
    fireEvent.mouseLeave(seg);
    fireEvent.mouseEnter(seg);
    expect(tip.style.top).toBe('76px');
    expect(tip.style.transform).toBe('');
    height.mockRestore();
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

  it('«Це норм» кнопкою: відкритий, закритий і позначений день; клік не відкриває день', async () => {
    const onDay = vi.fn();
    const onOk = vi.fn();
    const list = [entry('2026-12-09', 2), entry('2026-12-08', 2)];
    const w = monthWeeks(list, '2026-12', '2026-12-10', cfg, { '2026-12-08': { date: '2026-12-08', reason: 'Відгул' } }, new Date(2026, 11, 10, 11)).find((x) => x.from === '2026-12-07');
    const old = monthWeeks(list, '2026-12', '2026-12-10', cfg, {}, new Date(2026, 11, 10, 11)).find((x) => x.from === '2026-12-01');
    const { unmount } = render(<WeekCard week={w as WeekSummary} today="2026-12-10" onDayClick={onDay} onDayOk={onOk} />);
    const user = userEvent.setup();
    await user.click(screen.getByTitle('Не вистачає 6 год · клік — «Це норм»'));
    expect(onOk).toHaveBeenLastCalledWith(expect.objectContaining({ date: '2026-12-09' }));
    await user.click(screen.getByTitle('Зняти позначку «Це норм»'));
    expect(onOk).toHaveBeenLastCalledWith(expect.objectContaining({ date: '2026-12-08' }));
    unmount();
    render(<WeekCard week={old as WeekSummary} today="2026-12-10" onDayClick={onDay} onDayOk={onOk} />);
    await user.click(screen.getAllByTitle('День закрито · не вистачає 8 год · клік — «Це норм»')[0] as HTMLElement);
    expect(onOk).toHaveBeenCalledTimes(3);
    expect(onDay).not.toHaveBeenCalled();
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
