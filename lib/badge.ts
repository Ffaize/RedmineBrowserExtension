/** Обчислення бейджа іконки (чиста функція). */
import { badgeText } from './format';
import { tr } from './i18n';

export interface BadgeInput {
  mode: 'logged' | 'remaining' | 'off';
  todayHours: number;
  norm: number;
  workday: boolean;
  /** Сьогодні дедлайн для дня з нестачею */
  deadlineToday: boolean;
}

export interface Badge {
  text: string;
  color: string;
  title: string;
}

export const BADGE_COLORS = {
  green: '#2f9e68',
  orange: '#d9822b',
  gray: '#6b7080',
} as const;

/** HSL (h у градусах, s/l 0–1) → `#rrggbb` (бейдж Chrome надійно приймає лише hex). */
function hslHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return `#${[f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Колір прогресу дня, плавно: 0 год — червоний → помаранчевий → жовтий → салатовий; норма і більше — зелений.
 * `ratio` — частка норми.
 */
export function progressColor(ratio: number): string {
  if (ratio >= 1) return BADGE_COLORS.green;
  return hslHex(4 + Math.max(0, ratio) * 86, 0.64, 0.46);
}

export function computeBadge(i: BadgeInput): Badge | null {
  if (i.mode === 'off') return null;
  const h = i.todayHours;
  const title = tr('Сьогодні: {0} / {1} год', badgeText(h), badgeText(i.norm));
  if (i.deadlineToday) return { text: '!', color: BADGE_COLORS.orange, title: tr('{0} · сьогодні дедлайн', title) };
  const text = i.mode === 'logged' ? badgeText(h) : badgeText(Math.max(0, i.norm - h));
  if (!i.workday) return { text: h > 0 ? text : '', color: BADGE_COLORS.gray, title };
  // Норма 0 — вважаємо виконаною
  return { text, color: progressColor(i.norm > 0 ? h / i.norm : 1), title };
}
