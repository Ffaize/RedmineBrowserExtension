/** Коментарі в MR для тасок на рев’ю: чисті функції без I/O. */
import type { MergeRequest, MrNote } from './gitlab';
import { mrMatchesIssue } from './gitlab';
import { normName } from './taskActions';

export interface MrComments {
  url: string;
  iid: number;
  /** Усі коментарі людей (і мої теж) */
  total: number;
  /** Невирішені треди-коментарі */
  unresolved: number;
  /** Час коментарів інших людей (ISO) — для «нових» */
  othersAt: string[];
}

/** Мапа url MR → коли востаннє відкривали (ISO). */
export type MrSeen = Record<string, string>;

/** Статуси, де чекаємо фідбек по MR: Code Review, Feedback тощо. */
export function isReviewStatus(name: string): boolean {
  const n = normName(name);
  return n.includes('review') || n.includes('feedback');
}

/** MR, що стосуються задачі (номер у гілці або заголовку). */
export function mrsForIssue(mrs: MergeRequest[], issueId: number): MergeRequest[] {
  return mrs.filter((mr) => mrMatchesIssue(mr, issueId));
}

export function summarize(mr: MergeRequest, notes: MrNote[], me: string): MrComments {
  return {
    url: mr.web_url,
    iid: mr.iid,
    total: notes.length,
    unresolved: notes.filter((n) => n.resolvable === true && n.resolved !== true).length,
    othersAt: notes.filter((n) => n.author.username !== me).map((n) => n.created_at),
  };
}

/** Нові = коментарі інших після останнього перегляду (не відкривали — усі нові). */
export function newCount(c: MrComments, seen: MrSeen): number {
  const at = seen[c.url];
  if (at === undefined) return c.othersAt.length;
  const t = Date.parse(at);
  return c.othersAt.filter((x) => Date.parse(x) > t).length;
}
