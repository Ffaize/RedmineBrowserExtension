import { describe, expect, it } from 'vitest';
import { BADGE_COLORS, computeBadge, type BadgeInput } from '../lib/badge';

const base: BadgeInput = { mode: 'logged', todayHours: 5.5, norm: 8, workday: true, deadlineToday: false };

describe('badge (SPEC §5 «Бейдж»)', () => {
  it('червоний, якщо менше норми в робочий день; текст — години за сьогодні', () => {
    expect(computeBadge(base)).toMatchObject({ text: '5.5', color: BADGE_COLORS.red });
  });

  it('зелений, якщо норму виконано', () => {
    expect(computeBadge({ ...base, todayHours: 8 })).toMatchObject({ text: '8', color: BADGE_COLORS.green });
    expect(computeBadge({ ...base, todayHours: 9.25 })?.color).toBe(BADGE_COLORS.green);
  });

  it('помаранчевий «!», якщо сьогодні дедлайн — має пріоритет над кольором годин', () => {
    expect(computeBadge({ ...base, deadlineToday: true })).toMatchObject({ text: '!', color: BADGE_COLORS.orange });
    expect(computeBadge({ ...base, todayHours: 8, deadlineToday: true })?.text).toBe('!');
  });

  it('сірий у вихідний', () => {
    expect(computeBadge({ ...base, workday: false, todayHours: 2 })).toMatchObject({ text: '2', color: BADGE_COLORS.gray });
  });

  it('режим «залишилось»: норма мінус залоговане, не менше 0', () => {
    expect(computeBadge({ ...base, mode: 'remaining' })?.text).toBe('2.5');
    expect(computeBadge({ ...base, mode: 'remaining', todayHours: 10 })?.text).toBe('0');
  });

  it('режим «нічого» — без бейджа', () => {
    expect(computeBadge({ ...base, mode: 'off' })).toBeNull();
  });

  it('у підказці — сьогодні X / норма', () => {
    expect(computeBadge(base)?.title).toContain('5.5 / 8');
  });
});
