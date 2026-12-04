/** Повідомлення між popup / options / dashboard і background. */
import { browser } from 'wxt/browser';

export type Message =
  | { type: 'settingsSaved' }
  | { type: 'entriesChanged' }
  | { type: 'refreshBadge' }
  /** Зі сторінки задачі Redmine: відкрити popup з формою логування */
  | { type: 'openLog'; issueId: number };

export function isMessage(v: unknown): v is Message {
  if (typeof v !== 'object' || v === null || !('type' in v)) return false;
  const t = (v as { type: unknown }).type;
  if (t === 'openLog') return typeof (v as { issueId?: unknown }).issueId === 'number';
  return t === 'settingsSaved' || t === 'entriesChanged' || t === 'refreshBadge';
}

/** Надіслати в background; помилку «немає отримувача» ігноруємо. */
export async function sendMessage(msg: Message): Promise<void> {
  try {
    await browser.runtime.sendMessage(msg);
  } catch {
    /* background ще не готовий — оновиться за alarm */
  }
}
