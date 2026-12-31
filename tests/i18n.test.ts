import { describe, expect, it } from 'vitest';
import { getLang, resolveLang, setLang, tr, translate } from '../lib/i18n';
import { EN } from '../lib/i18n.en';
import { daysWord, plural } from '../lib/format';
import { formatDayHuman, formatDayShort, monthTitle, weekdayLabels } from '../lib/dates';
import { KIND_LABELS, KIND_SHORT, PART_LABELS } from '../lib/absences';
import { NO_ISSUE_LABEL } from '../lib/stats';
import { INPUT_LABELS, STD_FIELD_LABELS } from '../lib/taskActions';
import { ICON_LABELS, MODE_LABELS } from '../entrypoints/options/TasksSettings';
import { STEPS } from '../entrypoints/options/Wizard';
import { migrateSettings } from '../lib/settings';

/** Сирий текст усіх модулів застосунку (Vite). */
const SOURCES = import.meta.glob(['../entrypoints/**/*.{ts,tsx}', '../components/**/*.{ts,tsx}', '../lib/**/*.ts'], {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>;

/** Усі ключі з викликів `tr('…')` / `trx('…')` у коді. */
function usedKeys(): Set<string> {
  const keys = new Set<string>();
  for (const text of Object.values(SOURCES)) {
    for (const m of text.matchAll(/\btrx?\(\s*'((?:[^'\\]|\\.)*)'/g)) {
      keys.add((m[1] as string).replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c)));
    }
  }
  return keys;
}

/** Ключі, що перекладаються динамічно (`tr(LABELS[k])`, форми `plural`). */
const DYNAMIC = [
  ...Object.values(ICON_LABELS),
  ...Object.values(MODE_LABELS),
  ...Object.values(STD_FIELD_LABELS),
  ...Object.values(INPUT_LABELS),
  ...Object.values(KIND_LABELS),
  ...Object.values(KIND_SHORT),
  ...Object.values(PART_LABELS),
  ...STEPS.flatMap((s) => [s.title, s.text]),
  NO_ISSUE_LABEL,
  'день', 'дні', 'днів', 'днях',
  'задача', 'задачі', 'задач',
  'запис', 'записи', 'записів',
  'година', 'години', 'годин',
  'В роботі', 'Чекає на інших', 'Далі',
  'Скільки годин?', 'Коментар?', 'З якої до якої?',
];

const placeholders = (s: string): string[] => [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort();

describe('i18n', () => {
  it('словник покриває всі тексти інтерфейсу і не має зайвих ключів', () => {
    const used = new Set([...usedKeys(), ...DYNAMIC]);
    expect([...used].filter((k) => !(k in EN))).toEqual([]);
    expect(Object.keys(EN).filter((k) => !used.has(k))).toEqual([]);
  });

  it('«Скасувати»: у формі — Cancel, у тості — Undo; українською однаково', () => {
    setLang('en');
    expect([tr('Скасувати'), tr('Скасувати§дію')]).toEqual(['Cancel', 'Undo']);
    setLang('uk');
    expect([tr('Скасувати'), tr('Скасувати§дію')]).toEqual(['Скасувати', 'Скасувати']);
  });

  it('переклади зберігають підстановки', () => {
    const bad = Object.entries(EN).filter(([k, v]) => placeholders(k).join() !== placeholders(v).join());
    expect(bad).toEqual([]);
  });

  it('англійські переклади без кирилиці', () => {
    expect(Object.values(EN).filter((v) => /[Ѐ-ӿ]/.test(v))).toEqual([]);
  });

  it('українська — за замовчуванням, ключ повертається як є', () => {
    expect(getLang()).toBe('uk');
    expect(tr('Сьогодні: {0} / {1} год', 5, '8')).toBe('Сьогодні: 5 / 8 год');
  });

  it('англійська: переклад, підстановки, невідомий ключ і зайвий плейсхолдер', () => {
    setLang('en');
    expect(tr('Сьогодні: {0} / {1} год', 5, '8')).toBe('Today: 5 / 8 h');
    expect(translate('Мій власний текст')).toBe('Мій власний текст');
    expect(tr('{0} о {1}', 'Mon')).toBe('Mon at {1}');
  });

  it('resolveLang: явна мова або мова браузера', () => {
    expect(resolveLang('en', 'uk-UA')).toBe('en');
    expect(resolveLang('uk', 'en-US')).toBe('uk');
    expect(resolveLang('auto', 'uk-UA')).toBe('uk');
    expect(resolveLang('auto', 'UK')).toBe('uk');
    expect(resolveLang('auto', 'en-US')).toBe('en');
    expect(resolveLang('auto', 'de')).toBe('en');
  });

  it('множина англійською — однина лише для 1', () => {
    setLang('en');
    expect(daysWord(1)).toBe('day');
    expect(daysWord(2)).toBe('days');
    expect(daysWord(21)).toBe('days');
    expect(plural(-1, 'дні', 'днях', 'днях')).toBe('day');
    setLang('uk');
    expect(daysWord(21)).toBe('день');
  });

  it('дати англійською', () => {
    setLang('en');
    expect(monthTitle('2026-12')).toBe('December 2026');
    expect(formatDayShort('2026-12-07')).toBe('Mon 07.12');
    expect(formatDayHuman('2026-12-03')).toBe('Thu, 3 Dec');
    expect(weekdayLabels()).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
  });

  it('мова в налаштуваннях: за замовчуванням uk, невідоме значення → uk', () => {
    expect(migrateSettings({}).view.language).toBe('uk');
    expect(migrateSettings({ view: { language: 'auto' } }).view.language).toBe('auto');
    expect(migrateSettings({ view: { language: 'de' } }).view.language).toBe('uk');
  });
});
