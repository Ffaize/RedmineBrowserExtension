// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DayEntries from '../entrypoints/popup/DayEntries';
import type { OkMarks, Settings } from '../lib/settings';
import { loadOkMarks } from '../lib/storage';
import type { TimeEntry } from '../types/redmine';
import { makeCtx } from './popupCtx';
import { fakeBrowser } from './fakeBrowser';
import { entry } from './helpers';
import { issue, redmineServer, type Handler } from './fakeRedmine';
import { CONFIGURED, freezeNow, posts, renderWithToast, withServer } from './dom';

const REPORTS = { ...issue(100, 'Сторінка звітів', [1, 'Bug']), status: { id: 2, name: 'In Progress' } };
const CSV = issue(101, 'Імпорт CSV', [1, 'Bug']);

const puts = (calls: { method: string; url: URL; body: unknown }[]) => calls
  .filter((c) => c.method === 'PUT')
  .map((c) => ({ id: Number(/(\d+)\.json/.exec(c.url.pathname)?.[1]), ...(c.body as { time_entry: Record<string, unknown> }).time_entry }));

function dayEntries(): TimeEntry[] {
  return [
    entry('2026-12-01', 2, { issue: 100, comments: 'звіт' }),
    entry('2026-12-01', 1.5, { issue: 101, comments: 'імпорт' }),
    entry('2026-12-01', 1, { project: [3, 'Internal'], comments: 'звіт' }),
  ];
}

/** ср 02.12.2026: відкриті 01.12 і 02.12; екран дня — вт 01.12. Режим вибору вмикається одразу, `select: false` — ні. */
async function open(opts: { extra?: Record<string, Handler>; entries?: TimeEntry[]; date?: string; settings?: Settings; select?: boolean; okMarks?: OkMarks } = {}) {
  freezeNow(new Date(2026, 11, 2, 11, 0));
  const list = opts.entries ?? dayEntries();
  const other = entry('2026-12-02', 3, { issue: 100 });
  const srv = redmineServer({ entries: [...list, other], issues: [REPORTS, CSV] });
  const settings = opts.settings ?? CONFIGURED;
  const f = await withServer(settings, { ...srv.routes, ...opts.extra });
  const ctx = makeCtx({ settings, okMarks: opts.okMarks ?? {}, recent: [...list, other], monthEntries: [...list, other] });
  const { unmount } = renderWithToast(<DayEntries ctx={ctx} date={opts.date ?? '2026-12-01'} onBack={ctx.go.overview} />);
  const user = userEvent.setup();
  if (opts.select !== false) await user.click(screen.getByRole('button', { name: 'Вибрати' }));
  return { srv, f, ctx, list, user, unmount };
}

const box = (name: string): HTMLElement => screen.getByRole('checkbox', { name });
const rowBoxes = (): HTMLElement[] => screen.getAllByRole('checkbox', { name: 'Вибрати запис' });

describe('DayEntries — екран дня', () => {
  it('записи лише цього дня: задача зі статусом, активність, коментар, години; підсумок у шапці', async () => {
    await open();
    expect(screen.getByText('Вчора, вт 01.12')).toBeTruthy();
    expect(screen.getByText('4.5 / 8 год · записів: 3')).toBeTruthy();
    expect(await screen.findByText('Сторінка звітів')).toBeTruthy();
    expect(screen.getByText('In Progress')).toBeTruthy();
    expect(screen.getByText('#100 · Development · звіт')).toBeTruthy();
    expect(screen.getByText('Без задачі')).toBeTruthy();
    expect(screen.getByText('Internal · Development · звіт')).toBeTruthy();
    expect(rowBoxes()).toHaveLength(3);
    expect(screen.getByText('Познач записи, щоб змінити кілька одразу')).toBeTruthy();
  });

  it('клік по запису — «Змінити запис» з поверненням сюди; «Залогувати» — вибір задачі на цей день; «Назад» — огляд', async () => {
    const { ctx, list, user } = await open({ select: false });
    await user.click(await screen.findByText('Сторінка звітів'));
    expect(ctx.go.edit).toHaveBeenCalledWith(list[0], true);
    await user.click(screen.getByRole('button', { name: 'Залогувати на цей день' }));
    expect(ctx.go.pick).toHaveBeenCalledWith('2026-12-01', true);
    await user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(ctx.go.overview).toHaveBeenCalled();
  });

  it('галочки: по одній, «Вибрати всі», зняти; лічильник з годинами; дії лише з вибраними', async () => {
    const { user } = await open();
    expect(screen.queryByRole('button', { name: 'Дата' })).toBeNull();
    await user.click(rowBoxes()[0] as HTMLElement);
    expect(screen.getByText('Вибрано 1 з 3 · 2 год')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Дата/ })).toBeTruthy();
    await user.click(box('Вибрати всі'));
    expect(screen.getByText('Вибрано 3 з 3 · 4.5 год')).toBeTruthy();
    expect(box('Вибрати всі').getAttribute('aria-checked')).toBe('true');
    await user.click(rowBoxes()[1] as HTMLElement);
    expect(screen.getByText('Вибрано 2 з 3 · 3 год')).toBeTruthy();
    await user.click(box('Вибрати всі'));
    await user.click(box('Вибрати всі'));
    expect(screen.queryByText(/^Вибрано/)).toBeNull();
    // клік по рядку в режимі вибору — теж галочка
    await user.click(await screen.findByText('Без задачі'));
    expect(screen.getByText('Вибрано 1 з 3 · 1 год')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Зняти вибір' }));
    expect(screen.queryByText(/^Вибрано/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Готово' }));
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Залогувати на цей день' })).toBeTruthy();
  });

  it('перенести на інший відкритий день: PUT лише дати, тост; «Скасувати» повертає старі значення', async () => {
    const { f, ctx, list, user } = await open();
    await user.click(rowBoxes()[0] as HTMLElement);
    await user.click(rowBoxes()[2] as HTMLElement);
    await user.click(screen.getByRole('button', { name: /Дата/ }));
    const panel = screen.getByText('Перенести на:').parentElement as HTMLElement;
    expect(within(panel).getAllByRole('button').map((b) => b.textContent)).toEqual(['Сьогодні']);
    await user.click(within(panel).getByRole('button', { name: 'Сьогодні' }));
    await screen.findByText('Перенесено 2 зап. на Сьогодні');
    expect(puts(f.calls)).toEqual([{ id: list[0]?.id, spent_on: '2026-12-02' }, { id: list[2]?.id, spent_on: '2026-12-02' }]);
    expect(fakeBrowser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'entriesChanged' });
    expect(ctx.reload).toHaveBeenCalledWith(false);
    // вибір і панель скинуто
    expect(screen.queryByText(/^Вибрано/)).toBeNull();
    expect(screen.queryByText('Перенести на:')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    await waitFor(() => expect(puts(f.calls)).toHaveLength(4));
    expect(puts(f.calls).slice(2)).toEqual([
      { id: list[0]?.id, hours: 2, spent_on: '2026-12-01', activity_id: 9, comments: 'звіт' },
      { id: list[2]?.id, hours: 1, spent_on: '2026-12-01', activity_id: 9, comments: 'звіт' },
    ]);
  });

  it('немає інших відкритих днів — «Дата» неактивна', async () => {
    const s = { ...CONFIGURED, rules: { ...CONFIGURED.rules, backDays: 0 } };
    const today = [entry('2026-12-02', 1, { issue: 100 })];
    const { user } = await open({ settings: s, entries: today, date: '2026-12-02' });
    expect(screen.getByText('Сьогодні, ср 02.12')).toBeTruthy();
    await user.click(box('Вибрати всі'));
    expect((screen.getByRole('button', { name: /Дата/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('активність: спільна — позначена й неактивна; вибір іншої — PUT activity_id усім', async () => {
    const { f, list, user } = await open();
    await user.click(box('Вибрати всі'));
    await user.click(screen.getByRole('button', { name: /Активність/ }));
    const dev = await screen.findByRole('button', { name: 'Development' });
    expect(dev.getAttribute('aria-pressed')).toBe('true');
    expect((dev as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Testing' }));
    await screen.findByText('Активність «Testing» · 3 зап.');
    expect(puts(f.calls)).toEqual(list.map((e) => ({ id: e.id, activity_id: 10 })));
  });

  it('активність: у вибраних різні — нічого не позначено; повторний клік по кнопці ховає панель', async () => {
    const list = [entry('2026-12-01', 1, { issue: 100 }), entry('2026-12-01', 1, { issue: 101, activity: [10, 'Testing'] })];
    const { user } = await open({ entries: list });
    await user.click(box('Вибрати всі'));
    const btn = screen.getByRole('button', { name: /Активність/ });
    await user.click(btn);
    expect((await screen.findByRole('button', { name: 'Development' })).getAttribute('aria-pressed')).toBe('false');
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    await user.click(btn);
    expect(screen.queryByText('Активність для вибраних:')).toBeNull();
  });

  it('активності не завантажились — у панелі спінер', async () => {
    const { user } = await open({ extra: { 'GET /enumerations/time_entry_activities.json': () => new Response('', { status: 500 }) } });
    await user.click(rowBoxes()[0] as HTMLElement);
    await user.click(screen.getByRole('button', { name: /Активність/ }));
    const panel = screen.getByText('Активність для вибраних:').parentElement as HTMLElement;
    expect(within(panel).getByRole('status')).toBeTruthy();
  });

  it('коментар: однаковий підставляється; «Застосувати» — PUT обрізаного коментаря', async () => {
    const { f, list, user } = await open();
    await user.click(rowBoxes()[0] as HTMLElement);
    await user.click(rowBoxes()[2] as HTMLElement);
    await user.click(screen.getByRole('button', { name: /Коментар/ }));
    const ta = screen.getByLabelText('Коментар для вибраних') as HTMLTextAreaElement;
    expect(ta.value).toBe('звіт');
    await user.clear(ta);
    await user.type(ta, ' звіт і рев’ю ');
    await user.click(screen.getByRole('button', { name: 'Застосувати' }));
    await screen.findByText('Коментар змінено · 2 зап.');
    expect(puts(f.calls)).toEqual([{ id: list[0]?.id, comments: 'звіт і рев’ю' }, { id: list[2]?.id, comments: 'звіт і рев’ю' }]);
  });

  it('коментар: різні — поле порожнє; Ctrl+Enter застосовує, просто Enter — ні', async () => {
    const { f, user } = await open();
    await user.click(box('Вибрати всі'));
    await user.click(screen.getByRole('button', { name: /Коментар/ }));
    const ta = screen.getByLabelText('Коментар для вибраних') as HTMLTextAreaElement;
    expect(ta.value).toBe('');
    await user.type(ta, 'daily{Enter}');
    expect(puts(f.calls)).toHaveLength(0);
    await user.keyboard('{Control>}{Enter}{/Control}');
    await screen.findByText('Коментар змінено · 3 зап.');
    expect(puts(f.calls)).toHaveLength(3);
  });

  it('видалити вибрані — DELETE кожного, тост; «Скасувати» створює їх знову (без задачі — на проєкт)', async () => {
    const { f, srv, list, user } = await open();
    await user.click(rowBoxes()[1] as HTMLElement);
    await user.click(rowBoxes()[2] as HTMLElement);
    await user.click(screen.getByRole('button', { name: 'Видалити вибрані' }));
    await screen.findByText('Видалено 2 зап. · 2.5 год');
    expect(f.calls.filter((c) => c.method === 'DELETE').map((c) => c.url.pathname)).toEqual([
      `/time_entries/${list[1]?.id}.json`, `/time_entries/${list[2]?.id}.json`,
    ]);
    expect(srv.entries).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    await waitFor(() => expect(srv.entries).toHaveLength(4));
    expect(posts(f.calls)).toEqual([
      { issue_id: 101, spent_on: '2026-12-01', hours: 1.5, activity_id: 9, comments: 'імпорт' },
      { project_id: 3, spent_on: '2026-12-01', hours: 1, activity_id: 9, comments: 'звіт' },
    ]);
  });

  it('збій посередині: вже змінені повертаються назад, помилка в формі, вибір лишається', async () => {
    const { srv, list } = await open();
    const failId = list[1]?.id as number;
    const base = srv.routes['PUT /time_entries/*'] as Handler;
    const seen: Record<string, unknown>[] = [];
    const extra: Record<string, Handler> = {
      'PUT /time_entries/*': (c) => {
        seen.push((c.body as { time_entry: Record<string, unknown> }).time_entry);
        return c.url.pathname.includes(`/${failId}.json`) ? new Response('', { status: 403 }) : base(c);
      },
    };
    await withServer(CONFIGURED, { ...srv.routes, ...extra });
    const user = userEvent.setup();
    await user.click(box('Вибрати всі'));
    await user.click(screen.getByRole('button', { name: /Дата/ }));
    await user.click(screen.getByRole('button', { name: 'Сьогодні' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(seen).toEqual([
      { spent_on: '2026-12-02' },
      { spent_on: '2026-12-02' },
      { hours: 2, spent_on: '2026-12-01', activity_id: 9, comments: 'звіт' },
    ]);
    expect(srv.entries.find((e) => e.id === list[0]?.id)?.spent_on).toBe('2026-12-01');
    expect(screen.getByText('Вибрано 3 з 3 · 4.5 год')).toBeTruthy();
    expect(screen.queryByText(/^Перенесено/)).toBeNull();
  });

  it('під час дії — спінер і кнопки неактивні', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { user } = await open({ extra: { 'DELETE /time_entries/*': async () => { await gate; return new Response(null, { status: 204 }); } } });
    await user.click(rowBoxes()[0] as HTMLElement);
    await user.click(screen.getByRole('button', { name: 'Видалити вибрані' }));
    expect((screen.getByRole('button', { name: 'Видалити вибрані' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /Коментар/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
    release();
    await screen.findByText('Видалено 1 зап. · 2 год');
  });

  it('порожній день — підказка, без галочок', async () => {
    await open({ entries: [], select: false });
    expect(screen.queryByRole('button', { name: 'Вибрати' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^AsyncDaily/ })).toBeNull();
    expect(screen.getByText('За цей день записів немає')).toBeTruthy();
    expect(screen.queryByText('Познач записи, щоб змінити кілька одразу')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('назви задач не завантажились — номер замість назви', async () => {
    await open({ extra: { 'GET /issues.json': () => new Response('', { status: 500 }) } });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByText('#100')).toBeTruthy();
    expect(screen.queryByText('In Progress')).toBeNull();
  });

  it('«Що ще з цим днем»: звіт, копія, відсутність, «Це норм»', async () => {
    const { ctx, user } = await open({ select: false });
    await user.click(screen.getByRole('button', { name: /^AsyncDaily/ }));
    expect(ctx.go.daily).toHaveBeenCalledWith('2026-12-01', true);
    await user.click(screen.getByRole('button', { name: /^Скопіювати в інший день/ }));
    expect(ctx.go.copy).toHaveBeenCalledWith('2026-12-01');
    await user.click(screen.getByRole('button', { name: /^Мене не було/ }));
    expect(ctx.go.calendar).toHaveBeenCalledWith('2026-12-01');
    expect(screen.getByText('Не нагадувати про нестачу 3.5 год')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Годин досить/ }));
    await waitFor(async () => expect(Object.keys(await loadOkMarks())).toEqual(['2026-12-01']));
  });

  it('позначений день — «Зняти позначку»; порожній закритий — «День закрито»', async () => {
    const okMarks = { '2026-12-01': { date: '2026-12-01', reason: 'Відгул' } };
    const { unmount } = await open({ select: false, okMarks });
    expect(screen.getByRole('button', { name: /^Зняти позначку «Це норм»/ })).toBeTruthy();
    expect(screen.getByText('Знову нагадувати про нестачу')).toBeTruthy();
    unmount();
    await open({ entries: [], date: '2026-11-20', select: false });
    expect(screen.getAllByText('День закрито для логування')).toHaveLength(2);
  });

  it('повний день — без «Це норм»; закритий — лише перегляд; майбутній — «Мене не буде», не нестача', async () => {
    const full = await open({ entries: [entry('2026-12-01', 8, { issue: 100 })], select: false });
    expect(screen.queryByText(/Це норм/)).toBeNull();
    full.unmount();
    const closed = await open({ entries: [entry('2026-11-20', 3, { issue: 100 })], date: '2026-11-20', select: false });
    expect(screen.getByText('пт 20.11')).toBeTruthy();
    expect(screen.getByText('День закрито для логування')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Вибрати' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Залогувати на цей день' })).toBeNull();
    closed.unmount();
    await open({ entries: [entry('2026-12-03', 2, { issue: 100 })], date: '2026-12-03', select: false });
    expect(screen.getByRole('button', { name: /^Мене не буде/ })).toBeTruthy();
    expect(screen.queryByText(/Це норм/)).toBeNull();
  });
});
