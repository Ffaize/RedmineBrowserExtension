import { afterEach, beforeEach, vi } from 'vitest';
import { fakeBrowser, resetFakeBrowser } from './fakeBrowser';
import { setLang } from '../lib/i18n';

vi.mock('wxt/browser', () => ({ browser: fakeBrowser }));

beforeEach(() => {
  resetFakeBrowser();
  setLang('uk');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
