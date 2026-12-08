import {
  addDays, addMonths, endOfWeek, formatDM, formatDMY, monthEnd, monthKey, monthStart, monthTitle, startOfWeek,
  type ISODate,
} from '../../lib/dates';
import { sprintByNumber, sprintFor, versionFor, type SprintSchedule, type VersionDef } from '../../lib/sprints';
import { tr } from '../../lib/i18n';

export type PeriodKind = 'week' | 'sprint' | 'version' | 'month' | 'range';

export interface Period {
  from: ISODate;
  to: ISODate;
  title: string;
}

export function periodFor(
  kind: PeriodKind, anchor: ISODate, s: SprintSchedule, versions: readonly VersionDef[], custom: { from: ISODate; to: ISODate },
): Period {
  switch (kind) {
    case 'week': {
      const from = startOfWeek(anchor);
      const to = endOfWeek(anchor);
      return { from, to, title: tr('Тиждень {0} – {1}', formatDM(from), formatDM(to)) };
    }
    case 'sprint': {
      const sp = sprintFor(anchor, s);
      return { from: sp.start, to: sp.end, title: tr('Спринт {0} · {1} – {2}', sp.number, formatDM(sp.start), formatDM(sp.end)) };
    }
    case 'version': {
      const sp = sprintFor(anchor, s);
      const v = versionFor(sp.number, versions);
      if (!v) return { from: sp.start, to: sp.end, title: tr('Спринт {0} (версію не задано)', sp.number) };
      const from = sprintByNumber(v.firstSprint, s).start;
      const to = sprintByNumber(v.lastSprint, s).end;
      return { from, to, title: tr('Версія {0} · S{1}–S{2}', v.name, v.firstSprint, v.lastSprint) };
    }
    case 'month': {
      const key = monthKey(anchor);
      return { from: monthStart(key), to: monthEnd(key), title: monthTitle(key) };
    }
    case 'range':
      return { from: custom.from, to: custom.to, title: `${formatDMY(custom.from)} – ${formatDMY(custom.to)}` };
  }
}

/** Новий якір при натисканні стрілок. */
export function shiftAnchor(kind: PeriodKind, anchor: ISODate, dir: -1 | 1, p: Period): ISODate {
  switch (kind) {
    case 'week':
      return addDays(anchor, 7 * dir);
    case 'month':
      return monthStart(addMonths(monthKey(anchor), dir));
    case 'sprint':
    case 'version':
      return dir < 0 ? addDays(p.from, -1) : addDays(p.to, 1);
    case 'range':
      return anchor;
  }
}
