// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import background from '../entrypoints/background';
import content from '../entrypoints/redmine.content';
import { setLang } from '../lib/i18n';
import type { ActionReply } from '../lib/issueActions';
import { BAR_ID, LOG_ID, MESSAGE_MS, mountIssueBar, PANEL_ID } from '../lib/issueBar';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { saveSettings, togglePinned } from '../lib/storage';
import type { TaskAction } from '../lib/taskActions';
import type { Issue } from '../types/redmine';
import { fakeBrowser } from './fakeBrowser';
import { fakeFetch, type Handler } from './fakeRedmine';
import { CUSTOM, ME, myIssue, STATUSES, TEAM_ACTIONS, tasksServer } from './fakeTasks';

const OTHER = { id: 7, name: 'Vlad Gorshkov' };
const [START, REVIEW, TESTING] = TEAM_ACTIONS as [TaskAction, TaskAction, TaskAction];
const S: Settings = {
  ...DEFAULT_SETTINGS, url: 'https://r.test', apiKey: 'KEY', setupDone: true,
  gitlab: { url: 'https://gl.test', token: 'GLT', scope: 'created_by_me' },
  tasks: { ...DEFAULT_SETTINGS.tasks, actions: TEAM_ACTIONS },
};
const withActions = (...actions: TaskAction[]): Settings => ({ ...S, tasks: { ...S.tasks, actions } });

const page = (): void => {
  document.body.innerHTML = '<div id="content"><div class="contextual"><a class="icon icon-edit">Редагувати</a></div><h2>Feature #1</h2></div>';
};
const bar = (): HTMLElement => document.getElementById(BAR_ID) as HTMLElement;
const names = (): (string | null)[] => [...bar().querySelectorAll(':scope > a')].map((a) => a.getAttribute('aria-label'));
const btn = (name: string): HTMLElement => bar().querySelector(`a[aria-label^="${name}"]`) as HTMLElement;
const panel = (): HTMLElement | null => document.getElementById(PANEL_ID);
const fieldsOf = (): HTMLInputElement[] => [...(panel() as HTMLElement).querySelectorAll<HTMLInputElement>('input, textarea, select')];
const submit = (): boolean => (panel()?.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

/** Сторінка задачі + справжній background, з'єднані повідомленнями, і фейковий Redmine. */
async function open(issue: Issue, opts: { settings?: Settings; server?: Parameters<typeof tasksServer>[0]; routes?: Record<string, Handler> } = {}) {
  await saveSettings(opts.settings ?? S);
  const srv = tasksServer({ issues: [issue], ...opts.server });
  vi.stubGlobal('fetch', fakeFetch({ ...srv.routes, ...opts.routes }).fn);
  background.main();
  fakeBrowser.runtime.sendMessage.mockImplementation((msg: unknown) => new Promise((resolve) => {
    if (!fakeBrowser.runtime.onMessage.fire(msg, {}, resolve as (r: unknown) => void).includes(true)) resolve(undefined);
  }));
  page();
  const reload = vi.fn();
  await mountIssueBar(document, `/issues/${issue.id}`, (opts.settings ?? S).view.theme, reload);
  return { srv, reload };
}

beforeEach(() => sessionStorage.clear());

describe('рамка з кнопками на сторінці задачі', () => {
  it('стоїть перед кнопками Redmine: екшени за статусом іконками, «Залогувати» остання; повторно не додається', async () => {
    await open(myIssue(1, 'A', 2));
    expect(document.querySelector('.contextual')?.firstElementChild).toBe(bar());
    expect(names()).toEqual(['Взяти в роботу', 'Залогувати час (Time Stats)']);
    expect(bar().textContent).toBe('');
    const svg = btn('Взяти в роботу').querySelector('svg');
    expect(svg?.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(svg?.getAttribute('stroke-width')).toBe('2.2');
    expect(svg?.querySelector('path')?.getAttribute('d')).toBeTruthy();
    expect(await mountIssueBar(document, '/issues/1', 'system', vi.fn())).toBe(false);
    expect(document.querySelectorAll(`#${BAR_ID}`)).toHaveLength(1);
  });

  it('не сторінка задачі або немає панелі дій — нічого', async () => {
    page();
    expect(await mountIssueBar(document, '/projects/apm/issues', 'system', vi.fn())).toBe(false);
    document.body.innerHTML = '<div id="content"></div>';
    expect(await mountIssueBar(document, '/issues/1', 'system', vi.fn())).toBe(false);
  });

  it('«Залогувати» → openLog у background, без переходу за посиланням', async () => {
    await open(myIssue(1, 'A', 2));
    const ev = new MouseEvent('click', { cancelable: true });
    document.getElementById(LOG_ID)?.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'openLog', issueId: 1 });
  });

  it('чужа задача — лише «Взяти на себе»; закріплена — ще й екшени; чужа закрита — нічого', async () => {
    const foreign = (status: number): Issue => myIssue(1, 'A', status, undefined, undefined, OTHER);
    await open(foreign(2));
    expect(names()).toEqual(['Взяти на себе', 'Залогувати час (Time Stats)']);
    await togglePinned(1);
    await open(foreign(2));
    expect(names()).toEqual(['Взяти на себе', 'Взяти в роботу', 'Залогувати час (Time Stats)']);
    await togglePinned(1);
    await open(foreign(6));
    expect(names()).toEqual(['Залогувати час (Time Stats)']);
  });

  it('немає зв’язку, не налаштовано або background мовчить — лише «Залогувати»', async () => {
    await open(myIssue(1, 'A', 2), { routes: { 'GET /issues/*': () => new Response('', { status: 500 }) } });
    expect(names()).toEqual(['Залогувати час (Time Stats)']);
    await open(myIssue(1, 'A', 2), { settings: { ...S, apiKey: '' } });
    expect(names()).toEqual(['Залогувати час (Time Stats)']);
    page();
    fakeBrowser.runtime.sendMessage.mockRejectedValue(new Error('context invalidated'));
    await mountIssueBar(document, '/issues/1', 'system', vi.fn());
    expect(names()).toEqual(['Залогувати час (Time Stats)']);
  });

  it('перехід заборонений — кнопка бліда, клік пояснює чому й нічого не пише; повідомлення зникає', async () => {
    const { srv } = await open(myIssue(1, 'A', 2), { server: { allowed: { 1: [4] } } });
    const a = btn('Взяти в роботу');
    expect(a.getAttribute('aria-disabled')).toBe('true');
    expect(a.title).toBe('Взяти в роботу — Redmine не дозволяє перехід «To Do» → «In Progress»');
    vi.useFakeTimers();
    a.click();
    expect(panel()?.textContent).toBe('Взяти в роботу: Redmine не дозволяє перехід «To Do» → «In Progress»');
    vi.advanceTimersByTime(MESSAGE_MS);
    expect(panel()).toBeNull();
    expect(srv.puts).toEqual([]);
  });
});

describe('запуск екшену зі сторінки', () => {
  it('без питань: пише в Redmine, перезавантажує сторінку, результат видно вже на новій (один раз)', async () => {
    const { srv, reload } = await open(myIssue(1, 'A', 2));
    const a = btn('Взяти в роботу');
    a.click();
    expect(a.getAttribute('aria-busy')).toBe('true');
    a.click(); // поки виконується — ігнорується
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(srv.puts).toHaveLength(1);
    expect(srv.puts[0]?.body).toMatchObject({ issue: { assigned_to_id: ME.id, status_id: 3 } });
    page();
    await mountIssueBar(document, '/issues/1', 'system', vi.fn());
    expect(panel()?.textContent).toContain('#1 · Взяти в роботу: Призначено → Іван Петренко');
    (panel()?.querySelector('p') as HTMLElement).click();
    expect(panel()).toBeNull();
    page();
    await mountIssueBar(document, '/issues/1', 'system', vi.fn());
    expect(panel()).toBeNull();
  });

  it('«Взяти на себе» на чужій задачі', async () => {
    const { srv, reload } = await open(myIssue(1, 'A', 3, undefined, undefined, OTHER));
    btn('Взяти на себе').click();
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
    expect(srv.puts[0]?.body).toEqual({ issue: { assigned_to_id: 5, status_id: 2 } });
  });

  it('форма: поля вводу з початковими значеннями, запис відповідей; повторний клік, Esc і «Скасувати» закривають', async () => {
    const { srv, reload } = await open(myIssue(1, 'A', 4));
    const a = btn('Ready for testing');
    const show = async (): Promise<void> => {
      a.click();
      await vi.waitFor(() => expect(panel()).not.toBeNull());
    };
    await show();
    expect(a.getAttribute('aria-expanded')).toBe('true');
    expect(panel()?.textContent).toContain('Статус → Ready for testing');
    expect(panel()?.textContent).toContain('Server version');
    expect(document.activeElement).toBe(fieldsOf()[0]);
    a.click();
    expect(panel()).toBeNull();
    expect(a.hasAttribute('aria-expanded')).toBe(false);
    await show();
    fieldsOf()[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(panel()).not.toBeNull();
    fieldsOf()[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel()).toBeNull();
    await show();
    (panel()?.querySelector('button[type=button]') as HTMLElement).click();
    expect(panel()).toBeNull();
    expect(srv.puts).toEqual([]);

    await show();
    const [server, locker] = fieldsOf() as [HTMLInputElement, HTMLInputElement];
    server.value = '3.9.96.7';
    locker.value = '3.9.96.2';
    // Обробники Redmine на document нашої форми не бачать, а сама сторінка не надсилається
    const seen = vi.fn();
    document.addEventListener('submit', seen);
    expect(submit()).toBe(false);
    document.removeEventListener('submit', seen);
    expect(seen).not.toHaveBeenCalled();
    submit(); // подвійний Enter — другого запису немає
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
    expect(srv.puts).toHaveLength(1);
    expect(srv.puts[0]?.body).toEqual({ issue: { status_id: 5, custom_fields: [{ id: 14, value: '3.9.96.7' }, { id: 15, value: '3.9.96.2' }] } });
  });

  it('заповнене поле не питає; текст довкола поля вводу видно в підписі', async () => {
    const issue = myIssue(1, 'A', 4);
    issue.custom_fields = CUSTOM().map((f) => (f.id === 14 ? { ...f, value: '1.0' } : f));
    const changes = TESTING.changes.map((c, i) => (i === 2 ? { ...c, value: { kind: 'value' as const, value: 'Зібрано в {input;type:version}' } } : c));
    await open(issue, { settings: withActions({ ...TESTING, changes }) });
    btn('Ready for testing').click();
    await vi.waitFor(() => expect(fieldsOf()).toHaveLength(1));
    expect(panel()?.textContent).toContain('Server version → вже заповнено — не чіпаю');
    expect(panel()?.textContent).toContain('Parcel locker version · Зібрано в ‹версія›');
  });

  it('поле {input;type:mr} — підставлені MR з GitLab; збій GitLab — порожнє', async () => {
    const action: TaskAction = { ...REVIEW, changes: [{ field: { kind: 'custom', name: 'PR||MR' }, value: { kind: 'value', value: '{input;type:mr}' } }] };
    const url = 'https://gl.test/g/p/-/merge_requests/7';
    await open(myIssue(1, 'A', 3), { settings: withActions(action), server: { mrs: [{ iid: 7, title: 'Feature #1', source_branch: 'x', web_url: url }] } });
    btn('На код-рев’ю').click();
    await vi.waitFor(() => expect(fieldsOf()[0]?.value).toBe(url));
    expect(fieldsOf()[0]?.tagName).toBe('TEXTAREA');
    await open(myIssue(1, 'A', 3), { settings: { ...withActions(action), gitlab: DEFAULT_SETTINGS.gitlab } });
    btn('На код-рев’ю').click();
    await vi.waitFor(() => expect(fieldsOf()[0]?.value).toBe(''));
  });

  it('MR не знайдено — поле для посилань; помилка Redmine лишає введене у формі', async () => {
    let fail = true;
    const { srv, reload } = await open(myIssue(1, 'A', 3));
    const put = srv.routes['PUT /issues/*'] as Handler;
    vi.stubGlobal('fetch', fakeFetch({ ...srv.routes, 'PUT /issues/*': (c) => (fail ? new Response('', { status: 403 }) : put(c)) }).fn);
    btn('На код-рев’ю').click();
    await vi.waitFor(() => expect(panel()?.querySelector('[role=alert]')?.textContent).toBe('MR для #1 не знайдено — встав посилання вручну'));
    (fieldsOf()[0] as HTMLInputElement).value = 'https://gl.test/mr/1';
    submit();
    await vi.waitFor(() => expect(panel()?.querySelector('[role=alert]')?.textContent).not.toContain('MR для'));
    expect(fieldsOf()[0]?.value).toBe('https://gl.test/mr/1');
    expect(reload).not.toHaveBeenCalled();
    fail = false;
    submit();
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
    expect(srv.puts[0]?.body).toEqual({ issue: { status_id: 4, custom_fields: [{ id: 13, value: 'https://gl.test/mr/1' }] } });
  });

  it('кілька людей у полі — вибір зі списку', async () => {
    const issue = myIssue(1, 'A', 2);
    issue.custom_fields = [{ id: 20, name: 'QA', value: ['5', '7'], multiple: true }];
    const action: TaskAction = { ...START, changes: [{ field: { kind: 'std', field: 'assignee' }, value: { kind: 'field', name: 'QA' } }] };
    const { srv, reload } = await open(issue, { settings: withActions(action) });
    btn('Взяти в роботу').click();
    await vi.waitFor(() => expect(panel()?.querySelectorAll('option')).toHaveLength(2));
    (fieldsOf()[0] as HTMLInputElement).value = '7';
    submit();
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
    expect(srv.puts[0]?.body).toEqual({ issue: { assigned_to_id: 7 } });
  });

  it('записано лише проміжний статус — сторінка теж перезавантажується і пояснює', async () => {
    const { srv, reload } = await open(myIssue(1, 'A', 1), {
      settings: withActions({ ...START, via: 'To Do' }), server: { allowed: { 1: [2] } },
    });
    const put = srv.routes['PUT /issues/*'] as Handler;
    let n = 0;
    vi.stubGlobal('fetch', fakeFetch({ ...srv.routes, 'PUT /issues/*': (c) => (n++ ? new Response('', { status: 403 }) : put(c)) }).fn);
    btn('Взяти в роботу').click();
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
    expect(sessionStorage.getItem('rts-notice:1')).toContain(`#1 переведено в «${STATUSES[1]?.name}», але далі не вдалося`);
  });

  it('екшен прибрали з налаштувань або розширення оновилось — просить онови сторінку', async () => {
    const { reload } = await open(myIssue(1, 'A', 2));
    await saveSettings(withActions());
    btn('Взяти в роботу').click();
    await vi.waitFor(() => expect(panel()?.textContent).toBe('Такого екшену вже немає — онови сторінку'));
    fakeBrowser.runtime.sendMessage.mockRejectedValue(new Error('context invalidated'));
    btn('Взяти в роботу').click();
    await vi.waitFor(() => expect(panel()?.textContent).toBe('Розширення не відповідає — онови сторінку'));
    expect(reload).not.toHaveBeenCalled();
  });

  it('панель не влазить ліворуч (вузький екран) — відкривається праворуч від краю рамки', async () => {
    await open(myIssue(1, 'A', 2), { server: { allowed: { 1: [4] } } });
    btn('Взяти в роботу').click();
    expect(panel()?.style.left).toBe('');
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element) { return { left: this.id === PANEL_ID ? -200 : 10 } as DOMRect; });
    btn('Взяти в роботу').click();
    rect.mockRestore();
    expect(panel()?.style.left).toBe('0px');
    expect(panel()?.style.right).toBe('auto');
  });

  it('клік повз вікно закриває його, у вікні — ні; «Залогувати» теж закриває', async () => {
    await open(myIssue(1, 'A', 4));
    const a = btn('Ready for testing');
    const show = async (): Promise<void> => {
      a.click();
      await vi.waitFor(() => expect(panel()).not.toBeNull());
    };
    const press = (el: Element | undefined): boolean | undefined => el?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await show();
    press(fieldsOf()[0]);
    expect(panel()).not.toBeNull();
    press(document.querySelector('h2') as Element);
    expect(panel()).toBeNull();
    expect(a.hasAttribute('aria-expanded')).toBe(false);
    await show();
    document.getElementById(LOG_ID)?.click();
    expect(panel()).toBeNull();
  });

  it('вікно — у темі з налаштувань розширення', async () => {
    for (const theme of ['dark', 'system'] as const) {
      await open(myIssue(1, 'A', 2), { settings: { ...S, view: { ...S.view, theme } }, server: { allowed: { 1: [4] } } });
      btn('Взяти в роботу').click();
      expect(panel()?.dataset.theme).toBe(theme);
    }
  });
});

describe('content script', () => {
  it('main: кнопки мовою з налаштувань розширення; після екшену сторінка перезавантажується', async () => {
    await saveSettings({ ...DEFAULT_SETTINGS, view: { ...DEFAULT_SETTINGS.view, language: 'en' } });
    setLang('uk');
    page();
    window.history.pushState({}, '', '/issues/42');
    const done: ActionReply = { kind: 'done', text: 'ok' };
    fakeBrowser.runtime.sendMessage.mockImplementation((async (msg: { type: string }) =>
      (msg.type === 'issueActions' ? [{ id: 'x', name: 'X', icon: 'play', blocked: null }] : done)) as never);
    // jsdom не вміє перезавантажувати сторінку — лише пише про це в консоль
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await content.main({} as never);
    expect(names()).toEqual(['X', 'Log time (Time Stats)']);
    btn('X').click();
    await vi.waitFor(() => expect(sessionStorage.getItem('rts-notice:42')).toBe('ok'));
    log.mockRestore();
  });
});
