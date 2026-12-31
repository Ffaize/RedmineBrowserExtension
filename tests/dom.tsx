/** Спільне для UI-тестів (jsdom). */
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup, render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { ToastProvider } from '../components/Toast';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { saveSettings } from '../lib/storage';
import { fakeFetch, type Handler } from './fakeRedmine';

beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined,
  }));
  window.matchMedia = globalThis.matchMedia;
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  Element.prototype.scrollIntoView = vi.fn(); // у jsdom немає
});

afterEach(() => {
  cleanup();
});

export const CONFIGURED: Settings = {
  ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'KEY', userName: 'Іван Петренко', setupDone: true,
};

/** Фіксований «зараз» (лише Date — таймери справжні). */
export function freezeNow(d: Date): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(d);
}

export async function withServer(settings: Settings | null, routes: Record<string, Handler>) {
  if (settings) await saveSettings(settings);
  const f = fakeFetch(routes);
  vi.stubGlobal('fetch', f.fn);
  return f;
}

export function renderWithToast(ui: ReactElement): RenderResult {
  return render(<ToastProvider>{ui}</ToastProvider>);
}

export const posts = (calls: { method: string; url: URL; body: unknown }[]) =>
  calls.filter((c) => c.method === 'POST').map((c) => (c.body as { time_entry: Record<string, unknown> }).time_entry);
