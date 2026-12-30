/** Повідомлення між popup / options / dashboard і background. */
import { browser } from 'wxt/browser';

export type Message =
  | { type: 'settingsSaved' }
  | { type: 'entriesChanged' }
  | { type: 'refreshBadge' }
  /** Зі сторінки задачі Redmine: відкрити popup з формою логування */
  | { type: 'openLog'; issueId: number }
  /** Зі сторінки задачі: які екшени показати → `IssueButton[]` */
  | { type: 'issueActions'; issueId: number }
  /** Зі сторінки задачі: запустити екшен → `ActionReply`; answers: null — форму ще не показували */
  | { type: 'runIssueAction'; issueId: number; actionId: string; answers: Record<string, string> | null };

export function isMessage(v: unknown): v is Message {
  if (typeof v !== 'object' || v === null || !('type' in v)) return false;
  const { type: t, issueId, actionId } = v as { type: unknown; issueId?: unknown; actionId?: unknown };
  if (t === 'openLog' || t === 'issueActions') return typeof issueId === 'number';
  if (t === 'runIssueAction') return typeof issueId === 'number' && typeof actionId === 'string';
  return t === 'settingsSaved' || t === 'entriesChanged' || t === 'refreshBadge';
}

/** Спитати background; немає відповіді (розширення щойно оновилось) — undefined. */
export async function request<T>(msg: Message): Promise<T | undefined> {
  try {
    return await browser.runtime.sendMessage(msg) as T | undefined;
  } catch {
    return undefined;
  }
}

/** Надіслати в background; помилку «немає отримувача» ігноруємо. */
export async function sendMessage(msg: Message): Promise<void> {
  try {
    await browser.runtime.sendMessage(msg);
  } catch {
    /* background ще не готовий — оновиться за alarm */
  }
}
