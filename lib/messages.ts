/** Повідомлення між popup / options / dashboard і background. */
import { browser } from 'wxt/browser';

export type Message =
  | { type: 'settingsSaved' }
  | { type: 'entriesChanged' }
  | { type: 'refreshBadge' };

export function isMessage(v: unknown): v is Message {
  if (typeof v !== 'object' || v === null || !('type' in v)) return false;
  const t = (v as { type: unknown }).type;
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
