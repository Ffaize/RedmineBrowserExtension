// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { LogPick } from '../entrypoints/popup/LogFlow';
import { getGitLabTodayIds } from '../lib/data';
import { issueIdsInBranch, issueIdsInText, workedIssueIds, type GitLabEvent } from '../lib/gitlab';
import type { Settings } from '../lib/settings';
import { entry } from './helpers';
import { issue, json, redmineServer, type Handler } from './fakeRedmine';
import { CONFIGURED, freezeNow, renderWithToast, withServer } from './dom';
import { makeCtx } from './popupCtx';

const S: Settings = { ...CONFIGURED, gitlab: { url: 'https://gl.test', token: 'GLT', scope: 'created_by_me' } };

const ev = (over: Partial<GitLabEvent>): GitLabEvent => ({
  action_name: 'pushed to', created_at: '2026-12-02T09:00:00+02:00', target_type: null, target_title: null, push_data: null, ...over,
});

describe('GitLab: номери задач', () => {
  it('з тексту — лише #число від 3 цифр', () => {
    expect(issueIdsInText('[3.9.96] Feature #58666 - x, див. #12 і #58700')).toEqual([58666, 58700]);
    expect(issueIdsInText(null)).toEqual([]);
  });

  it('з гілки — окремим сегментом; версії не плутаються', () => {
    expect(issueIdsInBranch('feature/58666-offline')).toEqual([58666]);
    expect(issueIdsInBranch('58700_fix')).toEqual([58700]);
    expect(issueIdsInBranch('release/3.9.96')).toEqual([]);
    expect(issueIdsInBranch('feature/abc58666')).toEqual([]);
    expect(issueIdsInBranch(undefined)).toEqual([]);
  });

  it('push (гілка + коміт), дії в MR, мої MR — без дублів у порядку появи', () => {
    const events = [
      ev({ push_data: { ref: 'feature/58666-x', commit_title: 'Fix #58701' } }),
      ev({ action_name: 'commented on', target_type: 'DiffNote', target_title: 'Feature #58800 - review' }),
      ev({ action_name: 'approved', target_type: 'MergeRequest', target_title: 'Bug #58666 - again' }),
      ev({ push_data: { ref: null, commit_title: null } }),
    ];
    const mrs = [{ title: 'Something', source_branch: 'bug/58900-y' }];
    expect(workedIssueIds(events, mrs)).toEqual([58666, 58701, 58800, 58900]);
  });
});

describe('data: getGitLabTodayIds', () => {
  it('GitLab не налаштовано — порожньо без запитів', async () => {
    const f = await withServer(CONFIGURED, {});
    expect(await getGitLabTodayIds(CONFIGURED)).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });

  it('події після вчора + мої MR з півночі; вчорашні за локальним часом відкидаються; кеш', async () => {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    const f = await withServer(S, {
      'GET /api/v4/events': () => json([
        ev({ created_at: new Date(2026, 11, 2, 9).toISOString(), push_data: { ref: 'feature/58666-x', commit_title: '' } }),
        ev({ created_at: new Date(2026, 11, 1, 23).toISOString(), push_data: { ref: 'feature/11111-old', commit_title: '' } }),
      ]),
      'GET /api/v4/merge_requests': () => json([{ title: 'Feature #58700', source_branch: 'x' }]),
    });
    expect(await getGitLabTodayIds(S)).toEqual([58666, 58700]);
    const evCall = f.calls.find((c) => c.url.pathname === '/api/v4/events');
    expect(evCall?.url.searchParams.get('after')).toBe('2026-12-01');
    expect(evCall?.headers['PRIVATE-TOKEN']).toBe('GLT');
    const mrCall = f.calls.find((c) => c.url.pathname === '/api/v4/merge_requests');
    expect(Object.fromEntries(mrCall?.url.searchParams ?? [])).toMatchObject({
      scope: 'created_by_me', state: 'all', updated_after: new Date(2026, 11, 2).toISOString(),
    });
    await getGitLabTodayIds(S);
    expect(f.calls).toHaveLength(2);
  });
});

describe('LogPick — над чим працював у GitLab', () => {
  const A = issue(58666, 'Офлайн-режим', [1, 'Bug']);
  const B = issue(58700, 'Звіт по комірках', [1, 'Bug']);
  const C = issue(58701, 'Вже залоговано', [1, 'Bug']);

  async function open(gl: Record<string, Handler>, settings: Settings = S) {
    freezeNow(new Date(2026, 11, 2, 11, 0));
    const srv = redmineServer({ issues: [A, B, C] });
    const base = srv.routes['GET /issues.json'] as Handler;
    await withServer(settings, {
      ...srv.routes,
      'GET /issues.json': (c) => (c.url.searchParams.has('assigned_to_id') || c.url.searchParams.has('author_id') ? json({ issues: [], total_count: 0 }) : base(c)),
      ...gl,
    });
    renderWithToast(<LogPick ctx={makeCtx({ settings, recent: [entry('2026-12-02', 1, { issue: 58701 })] })} />);
  }

  it('задачі з GitLab у порядку появи, без уже залогованих сьогодні і без неіснуючих у Redmine', async () => {
    await open({
      'GET /api/v4/events': () => json([ev({ created_at: new Date(2026, 11, 2, 9).toISOString(), push_data: { ref: 'f/58700-a', commit_title: '#58701 #99999' } })]),
      'GET /api/v4/merge_requests': () => json([{ title: 'Feature #58666', source_branch: 'x' }]),
    });
    const last = await screen.findByRole('region', { name: 'Останні' });
    await waitFor(() => expect(within(last).getAllByText('GitLab').map((e) => /#\d+/.exec(e.closest('button')?.textContent ?? '')?.[0])).toEqual(['#58700', '#58666']));
    expect(within(last).getAllByText('Вже залоговано')).toHaveLength(1);
  });

  it('збій GitLab або GitLab не налаштовано — позначок немає', async () => {
    await open({ 'GET /api/v4/events': () => new Response('', { status: 401 }), 'GET /api/v4/merge_requests': () => json([]) });
    await screen.findByText('сьогодні 1 год');
    expect(screen.queryByText('GitLab')).toBeNull();
  });
});
