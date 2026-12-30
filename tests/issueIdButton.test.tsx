// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LogDetails } from '../entrypoints/popup/LogFlow';
import Tasks from '../entrypoints/popup/Tasks';
import { fakeBrowser } from './fakeBrowser';
import { issue, redmineServer } from './fakeRedmine';
import { myIssue, tasksServer } from './fakeTasks';
import { CONFIGURED, renderWithToast, withServer } from './dom';
import { makeCtx } from './popupCtx';

function setup(writeText = vi.fn().mockResolvedValue(undefined)) {
  const user = userEvent.setup();
  // після userEvent.setup(): він ставить власний clipboard
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  return { user, writeText };
}

async function openTasks(): Promise<void> {
  await withServer(CONFIGURED, tasksServer({ issues: [myIssue(58666, 'Офлайн-режим', 2)] }).routes);
  renderWithToast(<Tasks ctx={makeCtx()} />);
}

describe('номер задачі — копіювання', () => {
  it('«Таски»: клік копіює лише цифри й не відкриває задачу', async () => {
    const { user, writeText } = setup();
    await openTasks();
    await user.click(await screen.findByRole('button', { name: 'Скопіювати номер #58666' }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith('58666');
    expect(await screen.findByText('Номер 58666 скопійовано')).toBeTruthy();
    expect(fakeBrowser.tabs.create).not.toHaveBeenCalled();
  });

  it('«Таски»: назва відкриває задачу — мишкою і з клавіатури, по одній вкладці', async () => {
    const { user, writeText } = setup();
    await openTasks();
    const subject = await screen.findByRole('button', { name: 'Офлайн-режим' });
    await user.click(subject);
    expect(fakeBrowser.tabs.create).toHaveBeenCalledTimes(1);
    subject.focus();
    await user.keyboard('{Enter}');
    expect(fakeBrowser.tabs.create).toHaveBeenCalledTimes(2);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('буфер недоступний — тост з помилкою', async () => {
    const { user } = setup(vi.fn().mockRejectedValue(new Error('denied')));
    await openTasks();
    await user.click(await screen.findByRole('button', { name: 'Скопіювати номер #58666' }));
    expect(await screen.findByText(/Не вдалося скопіювати: /)).toBeTruthy();
  });

  it('крок 2 логування: номер копіюється, вибір задачі не відкривається; назва — відкриває', async () => {
    const { user, writeText } = setup();
    await withServer(CONFIGURED, redmineServer({}).routes);
    const ctx = makeCtx();
    renderWithToast(<LogDetails ctx={ctx} issue={issue(100, 'Сторінка звітів', [1, 'Bug'])} />);
    await user.click(screen.getByRole('button', { name: 'Скопіювати номер #100' }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith('100');
    expect(ctx.go.pick).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Сторінка звітів' }));
    expect(ctx.go.pick).toHaveBeenCalledTimes(1);
  });
});
