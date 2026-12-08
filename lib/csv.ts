/** Експорт записів у CSV (роздільник `;`, BOM — для Excel). */
import type { TimeEntry } from '../types/redmine';
import { tr } from './i18n';

function cell(v: string | number): string {
  const s = String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function entriesToCsv(entries: readonly TimeEntry[], baseUrl: string): string {
  const head = [tr('Дата'), tr('Години'), tr('Проєкт'), tr('Задача'), tr('Посилання'), tr('Активність'), tr('Коментар')];
  const rows = [...entries]
    .sort((a, b) => a.spent_on.localeCompare(b.spent_on) || a.id - b.id)
    .map((e) => [
      e.spent_on,
      String(e.hours).replace('.', ','),
      e.project.name,
      e.issue ? `#${e.issue.id}` : '',
      e.issue ? `${baseUrl}/issues/${e.issue.id}` : '',
      e.activity.name,
      e.comments,
    ]);
  return '﻿' + [head, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
}
