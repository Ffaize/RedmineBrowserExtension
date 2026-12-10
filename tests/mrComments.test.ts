import { describe, expect, it, vi } from 'vitest';
import { getMrComments } from '../lib/data';
import { GitLabClient, type MergeRequest } from '../lib/gitlab';
import { isReviewStatus, newCount, summarize, type MrComments } from '../lib/mrComments';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { loadMrSeen, markMrSeen } from '../lib/storage';
import { fakeBrowser } from './fakeBrowser';
import { fakeFetch, type Handler } from './fakeRedmine';
import { note, tasksServer } from './fakeTasks';

const S: Settings = {
  ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'KEY',
  gitlab: { url: 'https://gl.test', token: 'GLT', scope: 'created_by_me' },
};

const MR = (iid: number, title: string, notes = 1): MergeRequest => ({
  iid, title, source_branch: 'f/x', web_url: `https://gl.test/g/p/-/merge_requests/${iid}`, state: 'opened', project_id: 9, user_notes_count: notes,
});

function setup(routes: Record<string, Handler>) {
  const f = fakeFetch(routes);
  vi.stubGlobal('fetch', f.fn);
  return f;
}

describe('mrComments — чисті функції', () => {
  it('рев’ю-статуси: Code Review, Feedback; решта — ні', () => {
    expect(isReviewStatus('Code Review')).toBe(true);
    expect(isReviewStatus('Code review feedback')).toBe(true);
    expect(isReviewStatus('Feedback')).toBe(true);
    expect(isReviewStatus('In Progress')).toBe(false);
  });

  it('summarize: усього, невирішені, час коментарів інших', () => {
    const c = summarize(MR(1, 'x'), [
      note(1, 'ivan', '2026-12-01T10:00:00Z'),
      note(2, 'vlad', '2026-12-01T11:00:00Z', { resolvable: true, resolved: false }),
      note(3, 'vlad', '2026-12-01T12:00:00Z', { resolvable: true, resolved: true }),
      note(4, 'olga', '2026-12-01T13:00:00Z', { resolvable: true }),
    ], 'ivan');
    expect(c).toEqual({
      url: 'https://gl.test/g/p/-/merge_requests/1', iid: 1, total: 4, unresolved: 2,
      othersAt: ['2026-12-01T11:00:00Z', '2026-12-01T12:00:00Z', '2026-12-01T13:00:00Z'],
    });
  });

  it('newCount: не відкривали — усі від інших нові; відкривали — лише пізніші', () => {
    const c: MrComments = { url: 'u', iid: 1, total: 3, unresolved: 0, othersAt: ['2026-12-01T10:00:00Z', '2026-12-02T10:00:00Z'] };
    expect(newCount(c, {})).toBe(2);
    expect(newCount(c, { u: '2026-12-01T12:00:00Z' })).toBe(1);
    expect(newCount(c, { u: '2026-12-03T00:00:00Z' })).toBe(0);
  });
});

describe('getMrComments', () => {
  const NOTES = { 1: [note(1, 'vlad', '2026-12-01T10:00:00Z'), note(2, 'gitlab', '2026-12-01T10:01:00Z', { system: true })] };

  it('GitLab не налаштовано або задач немає — порожньо, без запитів', async () => {
    const f = setup(tasksServer().routes);
    expect(await getMrComments({ ...S, gitlab: DEFAULT_SETTINGS.gitlab }, [1])).toEqual({});
    expect(await getMrComments(S, [])).toEqual({});
    expect(f.calls).toEqual([]);
  });

  it('MR за номером задачі; без коментарів — без запиту нотаток; системні відкидаються; кеш і force', async () => {
    const f = setup(tasksServer({
      mrs: [MR(1, 'Feature #58701 - A'), MR(2, 'Feature #58701 - B', 0), MR(3, 'Bug #100')],
      notes: NOTES,
    }).routes);
    const res = await getMrComments(S, [58701, 58800]);
    expect(res).toEqual({ 58701: [{ url: 'https://gl.test/g/p/-/merge_requests/1', iid: 1, total: 1, unresolved: 0, othersAt: ['2026-12-01T10:00:00Z'] }] });
    const notesCalls = f.calls.filter((c) => c.url.pathname.includes('/notes'));
    expect(notesCalls.map((c) => c.url.pathname)).toEqual(['/api/v4/projects/9/merge_requests/1/notes']);
    expect(notesCalls[0]?.url.searchParams.get('sort')).toBe('desc');

    const n = f.calls.length;
    expect(await getMrComments(S, [58800, 58701])).toEqual(res);
    expect(f.calls.length).toBe(n);
    await getMrComments(S, [58701], true);
    expect(f.calls.length).toBeGreaterThan(n);
  });

  it('allOpenMergeRequests і mergeRequestNotes ходять у правильні шляхи', async () => {
    const f = setup(tasksServer({ mrs: [MR(5, 'x')], notes: { 5: [note(1, 'a', '2026-12-01T00:00:00Z')] } }).routes);
    const gl = new GitLabClient('https://gl.test', 'T');
    expect((await gl.allOpenMergeRequests('all')).map((m) => m.iid)).toEqual([5]);
    expect(await gl.mergeRequestNotes(9, 5)).toHaveLength(1);
    expect(f.calls[0]?.url.searchParams.get('scope')).toBe('all');
  });
});

describe('mrSeen у storage', () => {
  it('порожньо за замовчуванням; позначка ставить «зараз» і прибирає старі', async () => {
    expect(await loadMrSeen()).toEqual({});
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
    await fakeBrowser.storage.local.set({ mrSeen: { old: '2026-09-01T00:00:00Z', fresh: '2026-11-30T00:00:00Z' } });
    const map = await markMrSeen(['u1']);
    expect(map).toEqual({ fresh: '2026-11-30T00:00:00Z', u1: '2026-12-02T10:00:00.000Z' });
    expect(await loadMrSeen()).toEqual(map);
  });
});
