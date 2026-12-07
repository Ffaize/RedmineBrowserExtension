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
  red: '#d4574e',
  green: '#2f9e68',
  orange: '#d9822b',
  gray: '#6b7080',
} as const;

export function computeBadge(i: BadgeInput): Badge | null {
  if (i.mode === 'off') return null;
  const h = i.todayHours;
  const title = tr('Сьогодні: {0} / {1} год', badgeText(h), badgeText(i.norm));
  if (i.deadlineToday) return { text: '!', color: BADGE_COLORS.orange, title: tr('{0} · сьогодні дедлайн', title) };
  const text = i.mode === 'logged' ? badgeText(h) : badgeText(Math.max(0, i.norm - h));
  if (!i.workday) return { text: h > 0 ? text : '', color: BADGE_COLORS.gray, title };
  return { text, color: h >= i.norm ? BADGE_COLORS.green : BADGE_COLORS.red, title };
}
