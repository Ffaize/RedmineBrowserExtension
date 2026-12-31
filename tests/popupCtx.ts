/** Контекст popup для рендеру окремих екранів у тестах. */
import { vi } from 'vitest';
import type { PopupCtx } from '../entrypoints/popup/types';
import type { MonthKey } from '../lib/dates';
import { CONFIGURED } from './dom';

export function makeCtx(over: Partial<PopupCtx> = {}): PopupCtx {
  return {
    settings: CONFIGURED, okMarks: {}, absences: [], recent: [], versions: [], monthEntries: [], month: '2026-12' as MonthKey, setMonth: vi.fn(),
    salaryShown: false, setSalaryShown: vi.fn(),
    sprint: null, meta: { lastActivityId: null, bestStreak: 0 }, refreshing: false, error: null,
    reload: vi.fn(async () => undefined),
    freshOnce: () => true,
    go: { overview: vi.fn(), pick: vi.fn(), details: vi.fn(), edit: vi.fn(), day: vi.fn(), daily: vi.fn(), calendar: vi.fn(), meetings: vi.fn(), copy: vi.fn(), tasks: vi.fn() },
    ...over,
  };
}
