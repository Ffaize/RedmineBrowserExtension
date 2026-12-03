// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ErrorState, openOptions } from '../components/States';
import { useToast } from '../components/Toast';
import { TIP_SHOW_DELAY, WeekCard } from '../components/WeekCard';
import { NetworkError, NotConfiguredError } from '../lib/redmine';
import { DEFAULT_RULES } from '../lib/rules';
import { monthWeeks } from '../lib/stats';
import { fakeBrowser } from './fakeBrowser';
import { at, entry, WORKDAYS } from './helpers';
import { renderWithToast } from './dom';

const cfg = { normHours: 8, workdays: WORKDAYS, rules: DEFAULT_RULES };

function ToastButton({ undo, duration }: { undo?: () => Promise<void>; duration?: number }) {
  const toast = useToast();
  return <button type="button" onClick={() => toast({ text: 'Готово', undo, duration })}>show</button>;
}

describe('Toast — крайові випадки', () => {
  it('без провайдера — тихий no-op', () => {
    render(<ToastButton />);
    fireEvent.click(screen.getByText('show'));
    expect(screen.queryByText('Готово')).toBeNull();
  });

  it('за замовчуванням зникає через 5 с', () => {
    vi.useFakeTimers();
    renderWithToast(<ToastButton />);
    fireEvent.click(screen.getByText('show'));
    act(() => { vi.advanceTimersByTime(4900); });
    expect(screen.getByText('Готово')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.queryByText('Готово')).toBeNull();
  });

  it('undo кидає не-Error — «Не вдалося скасувати»', async () => {
    const user = userEvent.setup();
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    renderWithToast(<ToastButton undo={async () => { throw 'boom'; }} />);
    await user.click(screen.getByText('show'));
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(await screen.findByText('Не вдалося скасувати')).toBeTruthy();
  });
});

describe('States', () => {
  it('openOptions з хешем відкриває вкладку налаштувань, без — сторінку опцій', () => {
    openOptions('meetings');
    expect(fakeBrowser.tabs.create).toHaveBeenCalledWith({ url: expect.stringContaining('/options.html#meetings') });
    openOptions();
    expect(fakeBrowser.runtime.openOptionsPage).toHaveBeenCalled();
  });

  it('звичайна помилка: «Спробуй ще раз», «Повторити» основна', async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup();
    render(<ErrorState error={new Error('Щось зламалось')} onRetry={onRetry} />);
    expect(screen.getByText('Спробуй ще раз трохи згодом.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Повторити' }));
    expect(onRetry).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Налаштування' }));
    expect(fakeBrowser.runtime.openOptionsPage).toHaveBeenCalled();
  });

  it('мережа — підказка про VPN', () => {
    render(<ErrorState error={new NetworkError('timeout')} onRetry={() => undefined} />);
    expect(screen.getByText('Перевір адресу Redmine та інтернет або VPN.')).toBeTruthy();
  });

  it('не налаштовано — лише «Налаштування», без «Повторити»', () => {
    render(<ErrorState error={new NotConfiguredError()} onRetry={() => undefined} />);
    expect(screen.getByText('Відкрий налаштування і вкажи адресу та ключ.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Повторити' })).toBeNull();
  });
});

describe('WeekCard — крайові випадки', () => {
  it('день понад норму — є позначка норми; вихідний з логами приглушений', () => {
    const entries = [entry('2026-12-01', 10, { issue: 100 }), entry('2026-12-05', 2, { project: [3, 'Internal'] })];
    const w = monthWeeks(entries, '2026-12', '2026-12-06', cfg, {}, at('2026-12-06'))[0]!;
    const { container } = render(<WeekCard week={w} today="2026-12-06" />);
    expect(container.querySelectorAll('[aria-hidden="true"].bg-muted\\/60').length).toBeGreaterThan(0);
    expect(screen.getByText('сб 05.12').className).toContain('opacity-70');
  });

  it('підказка: запис без задачі — лише проєкт; задача без назви — «#id · проєкт»', () => {
    vi.useFakeTimers();
    const entries = [entry('2026-12-01', 2, { project: [3, 'Internal'] }), entry('2026-12-01', 1, { issue: 100 })];
    const w = monthWeeks(entries, '2026-12', '2026-12-02', cfg, {}, at('2026-12-02'))[0]!;
    const { container } = render(<WeekCard week={w} today="2026-12-02" issueTitles={new Map()} />);
    const segs = container.querySelectorAll<HTMLElement>('.anim-bar > span');
    fireEvent.mouseEnter(segs[0] as HTMLElement);
    act(() => { vi.advanceTimersByTime(TIP_SHOW_DELAY); });
    expect(screen.getByRole('tooltip').textContent).toMatch(/Internal$/);
    expect(screen.getByRole('tooltip').textContent).not.toContain('#');
    // підказка вже видима — перехід на сусідній сегмент без повторної затримки
    fireEvent.mouseLeave(segs[0] as HTMLElement);
    fireEvent.mouseEnter(segs[1] as HTMLElement);
    expect(screen.getByRole('tooltip').textContent).toMatch(/#100 · PortX$/);
  });
});
