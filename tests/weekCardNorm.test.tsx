// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { SEGMENT_GAP, WeekCard } from '../components/WeekCard';
import { DEFAULT_RULES } from '../lib/rules';
import { monthWeeks } from '../lib/stats';
import { at, entry, WORKDAYS } from './helpers';

// Тиждень зі скриншота бага: вт 4, ср 7.5, чт 8, пт 9 год, норма 8 год/день.
// Багато дрібних записів — саме вони давали зайві проміжки й зсув смуги за риску.
const cfg = { normHours: 8, workdays: WORKDAYS, rules: DEFAULT_RULES };
const entries = [
  entry('2026-12-01', 4),
  ...[1.5, 1, 2, 1, 1.5, 0.5].map((h) => entry('2026-12-02', h)), // 7.5
  ...[1, 0.5, 1.5, 1, 2, 2].map((h) => entry('2026-12-03', h)), // 8
  ...[0.5, 0.5, 3, 1.5, 3.5].map((h) => entry('2026-12-04', h)), // 9
];
// Тижні йдуть від новішого; потрібен 01.12–06.12
const week = monthWeeks(entries, '2026-12', '2026-12-09', cfg, {}, at('2026-12-09')).find((w) => w.from === '2026-12-01')!;

function renderDay(label: string) {
  render(<WeekCard week={week} today="2026-12-09" onEntryClick={vi.fn()} />);
  const row = screen.getByText(label).closest('.group') as HTMLElement;
  const segments = [...row.querySelectorAll<HTMLElement>('.anim-bar > span')];
  const marker = row.querySelector<HTMLElement>('span.absolute[aria-hidden="true"]');
  return { row, segments, marker };
}

afterEach(cleanup);

const pct = (v: string): number => Number.parseFloat(v);
const sumWidth = (segs: HTMLElement[]): number => segs.reduce((s, el) => s + pct(el.style.width), 0);

describe('WeekCard — риска норми збігається з довжиною смуги', () => {
  it('шкала тижня — максимум годин (9), риска норми 8 год стоїть на 8/9 ширини', () => {
    expect(week.scale).toBe(9);
    const { marker } = renderDay('чт 03.12');
    expect(pct(marker!.style.left)).toBeCloseTo((8 / 9) * 100, 3);
  });

  it('день рівно на норму (чт, 8 год, 6 записів): смуга закінчується рівно на рисці', () => {
    const { segments, marker } = renderDay('чт 03.12');
    expect(segments).toHaveLength(6);
    expect(sumWidth(segments)).toBeCloseTo(pct(marker!.style.left), 3);
  });

  it('день менше норми (ср, 7.5 год): смуга закінчується до риски', () => {
    const { segments, marker } = renderDay('ср 02.12');
    expect(sumWidth(segments)).toBeCloseTo((7.5 / 9) * 100, 3);
    expect(sumWidth(segments)).toBeLessThan(pct(marker!.style.left));
  });

  it('день більше норми (пт, 9 год): смуга заходить за риску', () => {
    const { segments, marker } = renderDay('пт 04.12');
    expect(sumWidth(segments)).toBeCloseTo(100, 3);
    expect(sumWidth(segments)).toBeGreaterThan(pct(marker!.style.left));
  });

  it('проміжки між записами не додають довжини: flex-gap немає, проміжок — padding усередині сегмента', () => {
    const { row, segments } = renderDay('чт 03.12');
    for (const el of row.querySelectorAll<HTMLElement>('div')) {
      expect(el.className).not.toMatch(/\bgap-\[/);
    }
    const last = segments.at(-1) as HTMLElement; // segments має 6 елементів (перевірено вище)
    for (const el of segments.slice(0, -1)) {
      expect(el.style.paddingRight).toBe(`${SEGMENT_GAP}px`);
      expect(el.style.backgroundClip).toBe('content-box');
      expect(el.className).toContain('shrink-0');
    }
    expect(last.style.paddingRight).toBe('');
    expect(last.style.backgroundClip).toBe('');
  });

  it('один запис (вт, 4 год) — без проміжку, ширина 4/9', () => {
    const { segments } = renderDay('вт 01.12');
    expect(segments).toHaveLength(1);
    expect(segments[0]!.style.paddingRight).toBe('');
    expect(pct(segments[0]!.style.width)).toBeCloseTo((4 / 9) * 100, 3);
  });
});
