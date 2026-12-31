// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../entrypoints/options/App';
import PopupApp from '../entrypoints/popup/App';
import { loadSettings } from '../lib/storage';
import { redmineServer } from './fakeRedmine';
import { CONFIGURED, renderWithToast, withServer } from './dom';

describe('англійська локалізація інтерфейсу', () => {
  it('налаштування: вибір English зберігається сам і перекладає сторінку', async () => {
    await withServer(CONFIGURED, redmineServer().routes);
    const user = userEvent.setup();
    renderWithToast(<App />);
    window.location.hash = '';
    await screen.findByRole('heading', { name: 'Робочий день' });
    expect(document.documentElement.lang).toBe('uk');
    await user.click(screen.getByRole('link', { name: 'Вигляд і мова' }));
    await user.selectOptions(screen.getByLabelText('Мова'), 'en');
    expect(await screen.findByRole('heading', { name: 'Look and language' }, { timeout: 2000 })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Meetings and sprints' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');
    expect((await loadSettings()).view.language).toBe('en');
  });

  it('майстер: мову можна змінити на першому кроці, вона зберігається разом з кроком', async () => {
    await withServer({ ...CONFIGURED, setupDone: false }, redmineServer().routes);
    const user = userEvent.setup();
    renderWithToast(<App />);
    await screen.findByText('Підключи Redmine');
    await user.selectOptions(screen.getByLabelText('Мова'), 'en');
    expect(screen.getByText('Connect Redmine')).toBeTruthy();
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Check and continue/ }));
    await screen.findByText('Your work schedule');
    await waitFor(async () => expect((await loadSettings()).view.language).toBe('en'));
  });

  it('popup англійською, мова «як у браузері»', async () => {
    Object.defineProperty(navigator, 'language', { value: 'en-US', configurable: true });
    await withServer({ ...CONFIGURED, url: '', apiKey: '', view: { ...CONFIGURED.view, language: 'auto' } }, redmineServer().routes);
    renderWithToast(<PopupApp />);
    expect(await screen.findByText('Enter your Redmine URL and API key, and your stats will appear here.')).toBeTruthy();
  });
});
