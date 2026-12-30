/** Екшени тасок для сторінки задачі Redmine: виконуються в background, сторінка (`issueBar.ts`) лише питає. */
import type { IdName, Issue } from '../types/redmine';
import { findMergeRequests, getClient, getFreshIssue, getMe, getStatuses, getVersions, runAction } from './data';
import { todayISO } from './dates';
import type { SubjectContext } from './quickTasks';
import { errorMessage } from './redmine';
import { isConfigured, type Settings } from './settings';
import { sprintContext } from './sprints';
import { loadPinned, loadSettings } from './storage';
import {
  blockedReason, ChooseUserError, isActionAvailable, MrNotFoundError, needsForm, PartialError, pendingInputs, planSummary, takeAction,
  type ActionIcon, type TaskAction,
} from './taskActions';
import { tr } from './i18n';

export interface IssueButton {
  id: string;
  name: string;
  icon: ActionIcon;
  /** Чому воркфлоу не пускає; null — можна */
  blocked: string | null;
}

/** Що спитати перед запуском; mrManual — MR вручну, choose — вибір людини, text — пояснення, чому форма відкрилась. */
export interface FormReply {
  kind: 'form';
  action: TaskAction;
  issue: Issue;
  tpl: SubjectContext;
  mrLinks: string[];
  text?: string;
  mrManual?: boolean;
  choose?: { change: number; users: IdName[] };
}

export type ActionReply =
  | FormReply
  | { kind: 'done'; text: string }
  /** changed — частину вже записано, сторінка застаріла */
  | { kind: 'error'; text: string; changed: boolean };

/**
 * Кнопки для задачі — за тими ж правилами, що у вкладці «Таски»: на моїх і закріплених — екшени за статусом,
 * на чужих відкритих — «Взяти на себе». «Залогувати час» сторінка має завжди, тому тут його немає.
 */
export async function issueButtons(issueId: number): Promise<IssueButton[]> {
  try {
    const s = await loadSettings();
    if (!isConfigured(s)) return [];
    const [issue, statuses, me, pinned] = await Promise.all([
      getClient(s).then((c) => c.issue(issueId, true)), getStatuses(s), getMe(s), loadPinned(),
    ]);
    const mine = issue.assigned_to?.id === me.id;
    const closed = statuses.find((x) => x.id === issue.status.id)?.is_closed === true;
    const own = mine || pinned.includes(issueId) ? s.tasks.actions.filter((a) => a.type === 'update' && isActionAvailable(a, issue.status.name)) : [];
    return [...(mine || closed ? [] : [takeAction()]), ...own]
      .map((a) => ({ id: a.id, name: a.name, icon: a.icon, blocked: blockedReason(a, issue, statuses, issue.allowed_statuses) }));
  } catch {
    return []; // без зв'язку чи доступу лишається тільки «Залогувати»
  }
}

/** Запуск екшену. answers: null — клік по кнопці: якщо є що спитати, нічого не пишемо й повертаємо форму. */
export async function runIssueAction(issueId: number, actionId: string, answers: Record<string, string> | null): Promise<ActionReply> {
  try {
    const s = await loadSettings();
    const action = [takeAction(), ...s.tasks.actions].find((a) => a.id === actionId && a.enabled && a.type === 'update');
    if (!action) return { kind: 'error', text: tr('Такого екшену вже немає — онови сторінку'), changed: false };
    const [issue, tpl] = await Promise.all([getFreshIssue(s, issueId), subjectContext(s)]);
    if (!answers && needsForm(action, issue)) {
      const wantsMr = pendingInputs(action, issue).some((i) => i.token.type === 'mr' && i.token.default === null);
      const mrLinks = wantsMr ? await findMergeRequests(s, issueId).catch(() => []) : [];
      return { kind: 'form', action, issue, tpl, mrLinks };
    }
    try {
      return { kind: 'done', text: planSummary(issueId, action.name, await runAction(s, issueId, action, answers ?? {}, tpl)) };
    } catch (e) {
      // Нічого не записано — даємо вставити посилання вручну чи вибрати людину
      const form: FormReply = { kind: 'form', action, issue, tpl, mrLinks: [] };
      if (e instanceof MrNotFoundError) return { ...form, text: e.message, mrManual: true };
      if (e instanceof ChooseUserError) return { ...form, text: e.message, choose: { change: e.change, users: e.users } };
      throw e;
    }
  } catch (e) {
    return { kind: 'error', text: errorMessage(e), changed: e instanceof PartialError };
  }
}

/** Поточні спринт і версія для `{sprint}` / `{version}`. */
async function subjectContext(s: Settings): Promise<SubjectContext> {
  const c = sprintContext(todayISO(), s.sprints.schedule, await getVersions(s), s.workdays);
  return { sprint: c.sprint.number, version: c.version?.name };
}
