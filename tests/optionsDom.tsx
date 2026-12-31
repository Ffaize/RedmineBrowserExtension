/** Спільне для тестів налаштувань: відкрити розділ, дочекатися автозбереження. */
import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import App from '../entrypoints/options/App';
import type { SectionId } from '../entrypoints/options/search';
import type { Settings } from '../lib/settings';
import { loadSettings } from '../lib/storage';
import { redmineServer, type Handler } from './fakeRedmine';
import { CONFIGURED, renderWithToast, withServer } from './dom';

export async function openSection(section: SectionId | '', settings: Settings = CONFIGURED, routes: Record<string, Handler> = redmineServer().routes) {
  const f = await withServer(settings, routes);
  window.location.hash = section;
  const user = userEvent.setup();
  const ui = renderWithToast(<App />);
  await screen.findByRole('navigation', { name: 'Розділи налаштувань' });
  return { f, user, ui };
}

/** Чекає, поки автозбереження (пауза 0.5 с) запише очікуване. */
export async function expectSaved(check: (s: Settings) => void): Promise<void> {
  await waitFor(async () => check(await loadSettings()), { timeout: 3000 });
}

export const status = (): string => screen.getAllByRole('status').map((e) => e.textContent).find((t) => /збереж|зберіг/i.test(t ?? '')) ?? '';

export async function fill(user: UserEvent, label: string, value: string): Promise<HTMLInputElement> {
  const el = screen.getByLabelText<HTMLInputElement>(label);
  await user.clear(el);
  if (value) await user.type(el, value);
  return el;
}

/** Рядок списку шаблонів чи кнопок. */
export const item = (name: string): HTMLElement => screen.getByRole('listitem', { name });
export const itemNames = (): string[] => screen.getAllByRole('listitem').flatMap((e) => e.getAttribute('aria-label') ?? []);
export const expand = (user: UserEvent, name: string): Promise<void> => user.click(item(name).querySelector('button[aria-expanded]') as HTMLElement);
export const grip = (name: string): HTMLElement => within(item(name)).getByRole('button', { name: /^Порядок/ });
