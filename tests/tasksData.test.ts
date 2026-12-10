import { describe, expect, it, vi } from 'vitest';
import { findMergeRequests, getAllowedStatuses, getMyTasks, getProjectCustomFields, getProjectMembers, getStatuses, runAction } from '../lib/data';
import { GitLabClient, GitLabError, isGitLabConfigured, mrMatchesIssue } from '../lib/gitlab';
import { DEFAULT_SETTINGS, migrateSettings, type Settings } from '../lib/settings';
import { exportAll, importAll, loadPopupTab, loadSettings, saveSettings, savePopupTab } from '../lib/storage';
import { DEFAULT_ACTIONS, type TaskAction } from '../lib/taskActions';
import { fakeFetch, json, type Handler } from './fakeRedmine';
import { TEAM_ACTIONS, myIssue, tasksServer } from './fakeTasks';

const S: Settings = {
  ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'KEY',
  gitlab: { url: 'https://gl.test', token: 'GLT', scope: 'created_by_me' },
};
const [START, REVIEW, TESTING] = TEAM_ACTIONS as [TaskAction, TaskAction, TaskAction];

function setup(routes: Record<string, Handler>) {
  const f = fakeFetch(routes);
  vi.stubGlobal('fetch', f.fn);
  return f;
}

const MR = (iid: number, title: string, branch: string) => ({ iid, title, source_branch: branch, web_url: `https://gl.test/g/p/-/merge_requests/${iid}` });

describe('mrMatchesIssue', () => {
  it('номер окремим числом у гілці або заголовку', () => {
    expect(mrMatchesIssue({ title: '[3.9.96] Feature #58666 - Transactions', source_branch: 'x' }, 58666)).toBe(true);
    expect(mrMatchesIssue({ title: 'x', source_branch: 'feature/58666-transactions' }, 58666)).toBe(true);
    expect(mrMatchesIssue({ title: '58666', source_branch: '' }, 58666)).toBe(true);
    expect(mrMatchesIssue({ title: 'Feature #586661', source_branch: 'feature/158666' }, 58666)).toBe(false);
  });
});

describe('GitLabClient', () => {
  it('без адреси/токена — помилка «не налаштовано»', () => {
    expect(() => new GitLabClient('', 'x')).toThrow('GitLab не налаштовано');
    expect(isGitLabConfigured(S.gitlab)).toBe(true);
    expect(isGitLabConfigured(DEFAULT_SETTINGS.gitlab)).toBe(false);
  });

  it('шукає мої відкриті й змерджені MR (закриті — ні): заголовок + гілка, без дублів; заголовок PRIVATE-TOKEN', async () => {
    const f = setup(tasksServer({
      mrs: [
        MR(1, '[3.9.96] Feature #58666 - A', 'f/a'), MR(2, 'Інше', 'feature/58666-b'), MR(3, 'Bug #1', 'f/c'),
        { ...MR(4, 'Feature #58666 - merged', 'f/d'), state: 'merged' }, { ...MR(5, 'Feature #58666 - closed', 'f/e'), state: 'closed' },
      ],
    }).routes);
    const list = await new GitLabClient('https://gl.test/', 'GLT').issueMergeRequests('created_by_me', 58666);
    expect(list.map((m) => m.iid)).toEqual([1, 4, 2]);
    const call = f.calls[0];
    expect(call?.url.origin).toBe('https://gl.test');
    expect(call?.headers['PRIVATE-TOKEN']).toBe('GLT');
    expect(call?.credentials).toBe('omit');
    expect(f.calls.map((c) => c.url.searchParams.get('scope'))).toEqual(['created_by_me', 'created_by_me']);
    expect(f.calls.map((c) => c.url.searchParams.get('state'))).toEqual(['all', 'all']);
  });

  it('помилки: мережа, 401, 403, 500, не JSON', async () => {
    const gl = (): GitLabClient => new GitLabClient('https://gl.test', 'T');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    await expect(gl().currentUser()).rejects.toThrow("Немає з'єднання з GitLab: offline");
    vi.stubGlobal('fetch', vi.fn(async () => { throw 'boom'; }));
    await expect(gl().currentUser()).rejects.toThrow(/^Немає з'єднання з GitLab$/);
    for (const [status, text] of [[401, 'невірний токен'], [403, 'read_api'], [500, 'HTTP 500']] as const) {
      setup({ 'GET /api/v4/user': () => new Response('', { status }) });
      await expect(gl().currentUser()).rejects.toThrow(text);
    }
    setup({ 'GET /api/v4/user': () => new Response('<html>', { status: 200 }) });
    const e = await gl().currentUser().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(GitLabError);
    expect((e as Error).message).toContain('не JSON');
  });
});

describe('data: таски', () => {
  it('мої відкриті задачі з пагінацією; кеш; force', async () => {
    const srv = tasksServer({ issues: [myIssue(1, 'A', 2), myIssue(2, 'B', 3), myIssue(3, 'C', 6)], pageLimit: 1 });
    const f = setup(srv.routes);
    expect((await getMyTasks(S)).map((i) => i.id)).toEqual([1, 2]);
    const q = f.calls[0]?.url.searchParams;
    expect(q?.get('assigned_to_id')).toBe('me');
    expect(q?.get('status_id')).toBe('open');
    const n = f.calls.length;
    await getMyTasks(S);
    expect(f.calls.length).toBe(n);
    await getMyTasks(S, true);
    expect(f.calls.length).toBeGreaterThan(n);
  });

  it('порожня сторінка зупиняє пагінацію', async () => {
    setup({ 'GET /issues.json': () => json({ issues: [], total_count: 5, offset: 0, limit: 100 }) });
    expect(await getMyTasks(S)).toEqual([]);
  });

  it('статуси і учасники (без груп, з пагінацією)', async () => {
    setup(tasksServer({ pageLimit: 2 }).routes);
    expect((await getStatuses(S)).map((s) => s.name)).toContain('Code Review');
    expect(await getProjectMembers(S, 1)).toEqual([{ id: 5, name: 'Іван Петренко' }, { id: 7, name: 'Vlad Gorshkov' }]);
  });

  it('учасники: порожня сторінка зупиняє пагінацію', async () => {
    setup({ 'GET /projects/*': () => json({ memberships: [], total_count: 3, offset: 0, limit: 100 }) });
    expect(await getProjectMembers(S, 2)).toEqual([]);
  });
});

describe('runAction', () => {
  it('«Взяти в роботу»: PUT з асайні, рев’юером, девелопером і статусом; кеш тасок скинуто', async () => {
    const srv = tasksServer({ issues: [myIssue(58666, 'Transactions', 2)] });
    const f = setup(srv.routes);
    await getMyTasks(S);
    const plan = await runAction(S, 58666, START, {}, null);
    expect(srv.puts).toEqual([{
      id: 58666,
      body: { issue: { assigned_to_id: 5, status_id: 3, custom_fields: [{ id: 11, value: '7' }, { id: 12, value: '5' }] } },
    }]);
    expect(plan.changes).toHaveLength(4);
    expect(f.calls.some((c) => c.url.origin === 'https://gl.test')).toBe(false);
    const before = f.calls.length;
    await getMyTasks(S);
    expect(f.calls.length).toBe(before + 1);
  });

  it('«На код-рев’ю»: знаходить MR у GitLab і дописує в PR||MR', async () => {
    const issue = myIssue(58666, 'Transactions', 3);
    (issue.custom_fields ?? [])[2] = { id: 13, name: 'PR||MR', value: 'https://gl.test/old' };
    const srv = tasksServer({ issues: [issue], mrs: [MR(7, '[3.9.96] Feature #58666 - Transactions', 'f/x')] });
    setup(srv.routes);
    const plan = await runAction(S, 58666, REVIEW, {}, null);
    expect(srv.puts[0]?.body).toEqual({
      issue: { status_id: 4, custom_fields: [{ id: 13, value: 'https://gl.test/old\nhttps://gl.test/g/p/-/merge_requests/7' }] },
    });
    expect(plan.warnings).toEqual([]);
  });

  it('GitLab не налаштовано — помилка, нічого не змінено', async () => {
    const srv = tasksServer({ issues: [myIssue(1, 'A', 3)] });
    setup(srv.routes);
    await expect(runAction({ ...S, gitlab: DEFAULT_SETTINGS.gitlab }, 1, REVIEW, {}, null)).rejects.toThrow('GitLab не налаштовано');
    expect(srv.puts).toEqual([]);
  });

  it('«Ready for testing»: відповіді з форми', async () => {
    const srv = tasksServer({ issues: [myIssue(9, 'A', 4)] });
    setup(srv.routes);
    await runAction(S, 9, TESTING, { '1:0': '3.9.96.7', '2:0': '3.9.96.2' }, { sprint: 103, version: '3.9.96' });
    expect(srv.puts[0]?.body).toEqual({
      issue: { status_id: 5, custom_fields: [{ id: 14, value: '3.9.96.7' }, { id: 15, value: '3.9.96.2' }] },
    });
  });

  it('версія і пріоритет тягнуться з Redmine лише коли потрібні', async () => {
    const srv = tasksServer({ issues: [myIssue(9, 'A', 4)] });
    const f = setup(srv.routes);
    const a: TaskAction = {
      ...TESTING, changes: [
        { field: { kind: 'std', field: 'fixedVersion' }, value: { kind: 'value', value: '3.9.96' } },
        { field: { kind: 'std', field: 'priority' }, value: { kind: 'value', value: 'High' } },
      ],
    };
    await runAction(S, 9, a, {}, null);
    expect(srv.puts[0]?.body).toEqual({ issue: { fixed_version_id: 30, priority_id: 3 } });
    expect(f.calls.some((c) => c.url.pathname === '/issue_statuses.json')).toBe(false);
  });

  it('нічого не змінюється — PUT не шлемо', async () => {
    const srv = tasksServer({ issues: [myIssue(9, 'A', 4)] });
    setup(srv.routes);
    const a: TaskAction = { ...TESTING, changes: [{ field: { kind: 'std', field: 'notes' }, value: { kind: 'value', value: '' } }] };
    const plan = await runAction(S, 9, a, {}, null);
    expect(plan.changes).toEqual([]);
    expect(srv.puts).toEqual([]);
  });

  it('ім’я «я» без імені/прізвища — логін', async () => {
    const srv = tasksServer({ issues: [myIssue(9, 'A', 2)] });
    setup({ ...srv.routes, 'GET /users/current.json': () => json({ user: { id: 5, login: 'ivan', firstname: '', lastname: '' } }) });
    const plan = await runAction(S, 9, START, {}, null);
    expect(plan.changes[0]).toEqual({ key: 'assignee', label: 'Призначено', to: 'ivan' });
  });

  it('воркфлоу не дозволяє перехід — помилка до запису', async () => {
    const srv = tasksServer({ issues: [myIssue(9, 'A', 2)], allowed: { 9: [2, 6] } });
    setup(srv.routes);
    await expect(runAction(S, 9, START, {}, null)).rejects.toThrow('Redmine не дозволяє перехід «To Do» → «In Progress»');
    expect(srv.puts).toEqual([]);
  });

  it('Redmine мовчки не змінив поле — попередження після перечитування', async () => {
    const srv = tasksServer({ issues: [myIssue(9, 'A', 2)], allowed: { 9: [2, 3] }, ignore: [11] });
    setup(srv.routes);
    const plan = await runAction(S, 9, START, {}, null);
    expect(plan.warnings).toEqual(['Redmine не змінив: Reviewer — перевір права чи воркфлоу']);
  });

  it('поля немає в задачі — пропущено, решта записана', async () => {
    const issue = { ...myIssue(9, 'A', 4), custom_fields: [] };
    const srv = tasksServer({ issues: [issue] });
    setup(srv.routes);
    const plan = await runAction(S, 9, TESTING, {}, { sprint: 103, version: '3.9.96' });
    expect(srv.puts[0]?.body).toEqual({ issue: { status_id: 5 } });
    expect(plan.warnings).toEqual([
      'Поле «Server version» пропущено — його немає в задачі #9', 'Поле «Parcel locker version» пропущено — його немає в задачі #9',
    ]);
  });

  it('getAllowedStatuses: переходи з Redmine, старий Redmine чи збій — null; кеш', async () => {
    const srv = tasksServer({ issues: [myIssue(1, 'A', 2), myIssue(2, 'B', 3)], allowed: { 1: [2, 3] } });
    const f = setup(srv.routes);
    const out = await getAllowedStatuses(S, [1, 2, 404]);
    expect(out[1]?.map((x) => x.id)).toEqual([2, 3]);
    expect(out[2]).toBeNull();
    expect(out[404]).toBeNull();
    const before = f.calls.length;
    await getAllowedStatuses(S, [1, 2]);
    expect(f.calls.length).toBe(before);
  });

  it('getProjectCustomFields: поля проєкту; Redmine без поля — порожньо', async () => {
    setup(tasksServer().routes);
    expect((await getProjectCustomFields(S, 1)).map((x) => x.name)).toContain('Server version');
    setup({ 'GET /projects/*': () => json({ project: { id: 2, name: 'X' } }) });
    expect(await getProjectCustomFields(S, 2)).toEqual([]);
  });

  it('findMergeRequests повертає посилання', async () => {
    setup(tasksServer({ mrs: [MR(1, 'Feature #5', 'x')] }).routes);
    expect(await findMergeRequests(S, 5)).toEqual(['https://gl.test/g/p/-/merge_requests/1']);
  });
});

describe('налаштування і сховище', () => {
  it('міграція: дефолтні екшени, нормалізація GitLab', () => {
    const m = migrateSettings({ gitlab: { url: 'https://gl.test/ ', scope: 'weird' }, tasks: { actions: [{ id: 'a', changes: [] }] } });
    expect(m.gitlab).toEqual({ url: 'https://gl.test', token: '', scope: 'created_by_me' });
    expect(m.tasks.actions[0]?.icon).toBe('play');
    expect(migrateSettings(undefined).tasks.actions).toEqual(DEFAULT_ACTIONS);
  });

  it('експорт без ключа прибирає і токен GitLab; імпорт без токена зберігає поточний', async () => {
    await saveSettings(S);
    const out = await exportAll(false);
    expect(out.settings.gitlab.token).toBe('');
    expect((await exportAll(true)).settings.gitlab.token).toBe('GLT');
    await importAll({ settings: { ...out.settings, gitlab: { url: '', token: '', scope: 'all' } } });
    expect((await loadSettings()).gitlab).toEqual({ url: 'https://gl.test', token: 'GLT', scope: 'all' });
  });

  it('остання вкладка popup', async () => {
    expect(await loadPopupTab()).toBe('time');
    await savePopupTab('tasks');
    expect(await loadPopupTab()).toBe('tasks');
  });
});
