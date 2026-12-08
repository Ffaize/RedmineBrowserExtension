/**
 * «Відкрити popup на екрані X»: background кладе намір у storage і відкриває popup,
 * popup при старті забирає його (одноразово). Джерела — гарячі клавіші і кнопка на сторінці задачі Redmine.
 */
import { browser } from 'wxt/browser';

export type PopupIntent =
  | { screen: 'pick' }
  | { screen: 'meetings' }
  | { screen: 'daily' }
  | { screen: 'details'; issueId: number };

const KEY = 'popupIntent';
/** Старіший намір — popup відкрили вже не з нього */
export const INTENT_TTL_MS = 30_000;

/** Команди з `manifest.commands` → екран popup. */
export const COMMAND_INTENTS: Record<string, PopupIntent> = {
  'log-time': { screen: 'pick' },
  meetings: { screen: 'meetings' },
  'async-daily': { screen: 'daily' },
};

export async function saveIntent(intent: PopupIntent): Promise<void> {
  await browser.storage.local.set({ [KEY]: { ...intent, at: Date.now() } });
}

/** Забрати намір (і прибрати зі storage); протермінований або невалідний — null. */
export async function takeIntent(): Promise<PopupIntent | null> {
  const raw = (await browser.storage.local.get(KEY))[KEY] as (Partial<PopupIntent> & { at?: number; issueId?: unknown }) | undefined;
  if (raw === undefined) return null;
  await browser.storage.local.remove(KEY);
  if (typeof raw.at !== 'number' || Date.now() - raw.at > INTENT_TTL_MS) return null;
  if (raw.screen === 'pick' || raw.screen === 'meetings' || raw.screen === 'daily') return { screen: raw.screen };
  if (raw.screen === 'details' && typeof raw.issueId === 'number') return { screen: 'details', issueId: raw.issueId };
  return null;
}
