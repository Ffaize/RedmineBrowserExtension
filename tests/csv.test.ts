import { describe, expect, it } from 'vitest';
import { entriesToCsv } from '../lib/csv';
import { entry } from './helpers';

describe('csv', () => {
  const rows = (csv: string): string[] => csv.replace(/^﻿/, '').split('\r\n');

  it('BOM, роздільник «;», заголовок українською', () => {
    const csv = entriesToCsv([], 'https://r.test');
    expect(csv.startsWith('﻿')).toBe(true);
    expect(rows(csv)).toEqual(['Дата;Години;Проєкт;Задача;Посилання;Активність;Коментар']);
  });

  it('рядки відсортовані за датою, десяткова кома, посилання на задачу', () => {
    const csv = entriesToCsv([
      entry('2026-12-02', 1.5, { issue: 7, comments: 'b' }),
      entry('2026-12-01', 2, { issue: 3, comments: 'a' }),
    ], 'https://r.test');
    const r = rows(csv);
    expect(r[1]).toBe('2026-12-01;2;PortX;#3;https://r.test/issues/3;Development;a');
    expect(r[2]).toBe('2026-12-02;1,5;PortX;#7;https://r.test/issues/7;Development;b');
  });

  it('запис без задачі — порожні колонки задачі', () => {
    const r = rows(entriesToCsv([entry('2026-12-01', 1)], 'https://r.test'));
    expect(r[1]).toBe('2026-12-01;1;PortX;;;Development;');
  });

  it('екранує «;», лапки й переноси рядків у коментарі', () => {
    const r = entriesToCsv([entry('2026-12-01', 1, { comments: 'a;b "c"\nd' })], 'https://r.test');
    expect(r).toContain('"a;b ""c""\nd"');
  });
});
