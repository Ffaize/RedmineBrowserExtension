import type { TimeEntry } from '../types/redmine';

let nextId = 1;

export function entry(
  spent_on: string, hours: number,
  opts: { issue?: number; project?: [number, string]; activity?: [number, string]; comments?: string } = {},
): TimeEntry {
  const id = nextId++;
  const [pid, pname] = opts.project ?? [1, 'PortX'];
  const [aid, aname] = opts.activity ?? [9, 'Development'];
  return {
    id,
    project: { id: pid, name: pname },
    issue: opts.issue !== undefined ? { id: opts.issue } : undefined,
    user: { id: 5, name: 'Тест' },
    activity: { id: aid, name: aname },
    hours,
    comments: opts.comments ?? '',
    spent_on,
    created_on: `${spent_on}T10:00:00Z`,
    updated_on: `${spent_on}T10:00:${String(id % 60).padStart(2, '0')}Z`,
  };
}

/** Локальний момент `YYYY-MM-DD HH:MM`. */
export function at(iso: string, hhmm = '10:00'): Date {
  const [y = 1970, m = 1, d = 1] = iso.split('-').map(Number);
  const [h = 0, min = 0] = hhmm.split(':').map(Number);
  return new Date(y, m - 1, d, h, min);
}

export const WORKDAYS = [true, true, true, true, true, false, false];
