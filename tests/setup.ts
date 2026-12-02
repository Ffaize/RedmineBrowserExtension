import { afterEach, beforeEach, vi } from 'vitest';
import { fakeBrowser, resetFakeBrowser } from './fakeBrowser';

vi.mock('wxt/browser', () => ({ browser: fakeBrowser }));

beforeEach(() => {
  resetFakeBrowser();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
