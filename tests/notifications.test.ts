import { describe, expect, it } from 'vitest';
import { dueNotifications } from '../lib/notifications';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { at } from './helpers';

const S: Settings = { ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'k' };
const by = (o: Record<string, number>): Map<string, number> => new Map(Object.entries(o));
const keys = (n: { key: string }[]): string[] => n.map((x) => x.key).sort();

describe('системні сповіщення (SPEC §5)', () => {
  it('10:00 у робочий день — вчора не добрав', () => {
    const n = dueNotifications(at('2026-12-02', '10:00'), by({ '2026-12-01': 6 }), S, {}, 0);
    expect(keys(n)).toEqual(['morning:2026-12-02']);
    expect(n[0]?.message).toBe('вт 01.12: 6 з 8 год');
  });

  it('до 10:00 ранкового нагадування ще немає', () => {
    expect(dueNotifications(at('2026-12-02', '09:59'), by({ '2026-12-01': 6 }), S, {}, 0)).toEqual([]);
  });

  it('17:30 — сьогодні менше норми', () => {
    const n = dueNotifications(at('2026-12-02', '17:30'), by({ '2026-12-01': 8, '2026-12-02': 3 }), S, {}, 0);
    expect(keys(n)).toEqual(['evening:2026-12-02']);
    expect(n[0]?.message).toBe('Залоговано 3 з 8 год');
  });

  it('вихідний — нагадувань немає', () => {
    expect(dueNotifications(at('2026-12-05', '18:00'), by({}), S, {}, 0)).toEqual([]);
  });

  it('вимкнені нагадування і «Це норм» не надсилаються', () => {
    const off: Settings = { ...S, reminders: { morning: { enabled: false, time: '10:00' }, evening: { enabled: false, time: '17:30' } } };
    expect(dueNotifications(at('2026-12-02', '18:00'), by({ '2026-12-01': 2 }), off, {}, 0)).toEqual([]);
    const ok = { '2026-12-01': { date: '2026-12-01', reason: 'Відгул' }, '2026-12-02': { date: '2026-12-02', reason: 'Відгул' } };
    expect(dueNotifications(at('2026-12-02', '18:00'), by({}), S, ok, 0)).toEqual([]);
  });

  it('свій час нагадування', () => {
    const s: Settings = { ...S, reminders: { ...S.reminders, evening: { enabled: true, time: '16:00' } } };
    expect(keys(dueNotifications(at('2026-12-02', '16:05'), by({ '2026-12-01': 8 }), s, {}, 0))).toEqual(['evening:2026-12-02']);
  });

  it('закриття місяця: за N год до закриття і вранці в день закриття — різні ключі', () => {
    const s: Settings = { ...S, rules: { ...S.rules, backDays: 4 } };
    const early = dueNotifications(at('2026-11-30', '14:00'), by({ '2026-11-26': 8, '2026-11-27': 2 }), s, {}, 0);
    expect(early.map((x) => x.key)).toContain('close:2026-11:early');
    const day = dueNotifications(at('2026-12-01', '09:00'), by({ '2026-11-27': 2, '2026-11-30': 8 }), s, {}, 0);
    expect(day.map((x) => x.key)).toContain('close:2026-11:day');
    expect(day.find((x) => x.key.startsWith('close'))?.title).toBe('Листопад закривається');
    expect(day.find((x) => x.key.startsWith('close'))?.message).toBe('сьогодні о 12:00 · не вистачає 6 год у 1 дні');
  });

  it('досягнення: норма за сьогодні, стрік і рекорд', () => {
    const n = dueNotifications(at('2026-12-02', '15:00'), by({ '2026-11-30': 8, '2026-12-01': 8, '2026-12-02': 8 }), S, {}, 2);
    expect(keys(n)).toEqual(['goal:2026-12-02', 'record:3']);
    expect(n.find((x) => x.key.startsWith('goal'))?.message).toBe('Стрік: 3 дні поспіль');
  });

  it('рекорд не повідомляється, якщо не перевищено', () => {
    const n = dueNotifications(at('2026-12-02', '15:00'), by({ '2026-11-30': 8, '2026-12-01': 8, '2026-12-02': 8 }), S, {}, 3);
    expect(keys(n)).toEqual(['goal:2026-12-02']);
  });

  it('«Тиждень закрито» — в останній робочий день, коли всі дні з нормою', () => {
    const week = { '2026-11-30': 8, '2026-12-01': 8, '2026-12-02': 8, '2026-12-03': 8, '2026-12-04': 8 };
    expect(keys(dueNotifications(at('2026-12-04', '15:00'), by(week), S, {}, 99))).toEqual(['goal:2026-12-04', 'week:2026-11-30']);
    expect(keys(dueNotifications(at('2026-12-04', '15:00'), by({ ...week, '2026-12-02': 7 }), S, {}, 99))).toEqual(['goal:2026-12-04']);
  });

  it('досягнення вимикаються', () => {
    const s: Settings = { ...S, alerts: { ...S.alerts, achievements: false } };
    expect(dueNotifications(at('2026-12-02', '15:00'), by({ '2026-12-01': 8, '2026-12-02': 8 }), s, {}, 0)).toEqual([]);
  });
});
