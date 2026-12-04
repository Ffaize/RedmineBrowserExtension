import { describe, expect, it } from 'vitest';
import { BADGE_COLORS, computeBadge, progressColor, type BadgeInput } from '../lib/badge';

const base: BadgeInput = { mode: 'logged', todayHours: 5.5, norm: 8, workday: true, deadlineToday: false };

describe('badge (SPEC §5 «Бейдж»)', () => {
  it('менше норми в робочий день — не зелений; текст — години за сьогодні', () => {
    expect(computeBadge(base)).toMatchObject({ text: '5.5', color: progressColor(5.5 / 8) });
    expect(progressColor(5.5 / 8)).not.toBe(BADGE_COLORS.green);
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
const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const hue = (hex: string): number => {
  const [r, g, b] = rgb(hex).map((x) => x / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

describe('badge: плавний колір за часткою норми', () => {
  it('0 год — червоний; з годинами колір плавно йде до зеленого; норма — зелений', () => {
    const colors = [0, 2, 4, 6, 7.5].map((h) => computeBadge({ ...base, todayHours: h })?.color as string);
    expect(colors.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
    const [r0, g0] = rgb(colors[0] as string);
    expect(r0).toBeGreaterThan(180);
    expect(g0).toBeLessThan(80);
    // відтінок (hue) росте з кожною годиною: червоний → помаранчевий → жовтий → салатовий
    const hues = colors.map(hue);
    expect(hues).toEqual([...hues].sort((a, b) => a - b));
    expect(new Set(hues).size).toBe(colors.length);
    expect(hues[0]).toBeLessThan(15);
    expect(hues[4]).toBeGreaterThan(70);
    expect(rgb(colors[4] as string)[0]).toBeLessThan(r0);
    expect(computeBadge({ ...base, todayHours: 8 })?.color).toBe(BADGE_COLORS.green);
  });

  it('той самий колір у режимі «залишилось»; від’ємна частка — як 0; норма 0 — зелений', () => {
    expect(computeBadge({ ...base, mode: 'remaining' })?.color).toBe(computeBadge(base)?.color);
    expect(progressColor(-1)).toBe(progressColor(0));
    expect(computeBadge({ ...base, norm: 0, todayHours: 0 })?.color).toBe(BADGE_COLORS.green);
  });
});
