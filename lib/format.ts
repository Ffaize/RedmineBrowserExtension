import { getLang, tr } from './i18n';

/** Округлення до 2 знаків без похибок float. */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** `5.5`, `8`, `0.25` — без зайвого `.0`. */
export function formatHours(h: number): string {
  return String(round2(h));
}

/** Знак для різниці: `+2`, `−1.5`, `0`. */
export function formatSigned(h: number): string {
  const r = round2(h);
  if (r > 0) return `+${formatHours(r)}`;
  if (r < 0) return `−${formatHours(-r)}`;
  return '0';
}

/**
 * Бейдж: максимум 4 символи. Точне значення, якщо влазить (`1.25`);
 * інакше один знак після коми (`12.75` → `12.8`), інакше ціле.
 */
export function badgeText(h: number): string {
  const r = round2(h);
  const exact = formatHours(r);
  if (exact.length <= 4) return exact;
  const one = formatHours(Math.round(r * 10) / 10);
  return one.length <= 4 ? one : String(Math.round(r));
}

/**
 * Множина: 1 день, 2 дні, 5 днів. Форми — українські ключі перекладу;
 * англійською лише однина/множина (`few` і `many` мають однаковий переклад).
 */
export function plural(n: number, one: string, few: string, many: string): string {
  if (getLang() === 'en') return tr(Math.abs(n) === 1 ? one : many);
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

export function daysWord(n: number): string {
  return plural(n, 'день', 'дні', 'днів');
}

/** Парсинг годин: `1,5`, `1.5`, `1:30`. */
export function parseHours(value: string): number | null {
  const v = value.trim().replace(',', '.');
  if (v === '') return null;
  const hm = /^(\d+):(\d{1,2})$/.exec(v);
  if (hm) return round2(Number(hm[1]) + Number(hm[2]) / 60);
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? round2(n) : null;
}
