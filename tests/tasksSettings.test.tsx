// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import OptionsApp from '../entrypoints/options/App';
import TasksSettings from '../entrypoints/options/TasksSettings';
import type { Settings } from '../lib/settings';
import { loadSettings } from '../lib/storage';
import { DEFAULT_ACTIONS, type TaskAction } from '../lib/taskActions';
import { fakeBrowser } from './fakeBrowser';
import type { Handler } from './fakeRedmine';
import { myIssue, tasksServer } from './fakeTasks';
import { CONFIGURED, renderWithToast, withServer } from './dom';

async function open(settings: Settings = CONFIGURED, extra: Record<string, Handler> = {}) {
  const f = await withServer(settings, { ...tasksServer({ issues: [myIssue(1, 'A', 2)] }).routes, ...extra });
  const user = userEvent.setup();
  const onBack = vi.fn();
  renderWithToast(<TasksSettings settings={settings} onBack={onBack} />);
  await screen.findByText('Таски й екшени');
  return { f, user, onBack };
}

const actionRow = (name: string): HTMLElement => screen.getByText(name, { selector: 'div.font-semibold' }).closest('button') as HTMLElement;
const saved = async (): Promise<Settings> => loadSettings();

describe('опції — екшени', () => {
  it('список стандартних екшенів з описом; редактор першого', async () => {
    await open();
    expect(actionRow('Взяти в роботу').textContent).toContain('з New, To Do · Призначено → я · Reviewer → Vlad Gorshkov');
    expect(actionRow('На код-рев’ю').textContent).toContain('PR||MR → посилання на MR');
    expect((screen.getByLabelText('Назва екшену') as HTMLInputElement).value).toBe('Взяти в роботу');
  });

  it('статуси з Redmine — чипи-перемикачі; зберігається', async () => {
    const { user } = await open();
    const inProgress = await screen.findByRole('button', { name: 'In Progress', pressed: false });
    await user.click(inProgress);
    await user.click(screen.getByRole('button', { name: 'New', pressed: true }));
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await screen.findByText('Збережено');
    expect((await saved()).tasks.actions[0]?.fromStatuses).toEqual(['To Do', 'In Progress']);
  });

  it('статус з екшену, якого немає в Redmine, підсвічено і можна прибрати', async () => {
    const odd: TaskAction = { ...(DEFAULT_ACTIONS[0] as TaskAction), fromStatuses: ['Backlog'] };
    const { user } = await open({ ...CONFIGURED, tasks: { actions: [odd] } });
    const chip = await screen.findByRole('button', { name: 'Backlog' });
    expect(chip.className).toContain('text-warn');
    await user.click(chip);
    expect(screen.queryByRole('button', { name: 'Backlog' })).toBeNull();
    expect(screen.getByText(/зараз з будь-якого/)).toBeTruthy();
  });

  it('без статусів з Redmine — додаю статус вручну', async () => {
    const { user } = await open(CONFIGURED, { 'GET /issue_statuses.json': () => new Response('', { status: 403 }) });
    const input = await screen.findByLabelText('Додати статус');
    await user.type(input, 'QA{Enter}');
    expect(screen.getByRole('button', { name: 'QA', pressed: true })).toBeTruthy();
    await user.type(input, '   {Enter}');
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(3);
  });

  it('назва, іконка, увімкнення, підтвердження', async () => {
    const { user } = await open();
    const name = screen.getByLabelText('Назва екшену');
    await user.clear(name);
    await user.type(name, 'Старт');
    await user.click(screen.getByRole('radio', { name: 'Пауза' }));
    await user.click(screen.getByRole('switch', { name: 'Увімкнено' }));
    await user.click(screen.getByRole('switch', { name: 'Підтвердження' }));
    expect(actionRow('Старт').textContent).toContain('вимкнено');
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await screen.findByText('Збережено');
    const a = (await saved()).tasks.actions[0];
    expect(a).toMatchObject({ name: 'Старт', icon: 'pause', enabled: false, confirm: true });
  });

  it('поля: зміна поля, режиму і значення; нове поле; видалення', async () => {
    const { user } = await open();
    const rows = (): HTMLElement[] => screen.getAllByLabelText('Поле').map((s) => s.parentElement as HTMLElement);
    // 4-те поле — Статус → In Progress; міняю на % виконання
    const status = rows()[3] as HTMLElement;
    await user.selectOptions(within(status).getByLabelText('Поле'), 'std:doneRatio');
    const val = within(status).getByLabelText('Значення: % виконання') as HTMLInputElement;
    expect(val.value).toBe('In Progress');
    await user.clear(val);
    await user.type(val, '50');
    // Reviewer: користувач → спитати
    const reviewer = rows()[1] as HTMLElement;
    await user.selectOptions(within(reviewer).getByLabelText('Режим'), 'ask');
    expect((within(reviewer).getByLabelText('Значення: Reviewer') as HTMLInputElement).value).toBe('Vlad Gorshkov');
    // Developer: я → посилання на MR (без поля значення)
    const dev = rows()[2] as HTMLElement;
    await user.selectOptions(within(dev).getByLabelText('Режим'), 'mrLinks');
    expect(within(dev).queryByLabelText(/Значення/)).toBeNull();
    // Призначено: я → значення (порожнє) → очистити
    const asg = rows()[0] as HTMLElement;
    await user.selectOptions(within(asg).getByLabelText('Режим'), 'value');
    expect((within(asg).getByLabelText('Значення: Призначено') as HTMLInputElement).value).toBe('');
    await user.selectOptions(within(asg).getByLabelText('Режим'), 'clear');
    // нове поле і видалення
    await user.click(screen.getByRole('button', { name: 'Поле' }));
    expect(rows()).toHaveLength(5);
    await user.click(within(rows()[4] as HTMLElement).getByRole('button', { name: 'Прибрати поле' }));
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await screen.findByText('Збережено');
    expect((await saved()).tasks.actions[0]?.changes).toEqual([
      { field: { kind: 'std', field: 'assignee' }, value: { kind: 'clear' } },
      { field: { kind: 'custom', name: 'Reviewer' }, value: { kind: 'ask', default: 'Vlad Gorshkov' } },
      { field: { kind: 'custom', name: 'Developer' }, value: { kind: 'mrLinks' } },
      { field: { kind: 'std', field: 'doneRatio' }, value: { kind: 'value', value: '50' } },
    ]);
  });

  it('кастомне поле: з виявлених у тасках, а також «інше поле…» за назвою', async () => {
    const { user } = await open();
    const first = screen.getAllByLabelText('Поле')[0] as HTMLSelectElement;
    await waitFor(() => expect(within(first).getByRole('option', { name: 'Server version' })).toBeTruthy());
    // стандартне → кастомне, режим «я» лишається (є серед режимів кастомного)
    await user.selectOptions(first, 'cf:Server version');
    expect((within(first.parentElement as HTMLElement).getByLabelText('Режим') as HTMLSelectElement).value).toBe('me');
    // кастомне з режимом mrLinks → стандартне Статус: режим скидається на «значення»
    const dev = screen.getAllByLabelText('Поле')[2] as HTMLSelectElement;
    await user.selectOptions(within(dev.parentElement as HTMLElement).getByLabelText('Режим'), 'mrLinks');
    await user.selectOptions(dev, 'std:status');
    expect((within(dev.parentElement as HTMLElement).getByLabelText('Режим') as HTMLSelectElement).value).toBe('value');
    expect(within(dev.parentElement as HTMLElement).getByLabelText('Значення: Статус').getAttribute('list')).toBe('dl-std:status');
    // інше поле
    await user.selectOptions(first, '__other');
    expect(within(first.parentElement as HTMLElement).queryByLabelText('Значення: поле')).toBeNull();
    await user.selectOptions(within(first.parentElement as HTMLElement).getByLabelText('Режим'), 'value');
    expect(within(first.parentElement as HTMLElement).getByLabelText('Значення: поле')).toBeTruthy();
    const nameInput = within(first.parentElement as HTMLElement).getByLabelText('Назва поля');
    await user.type(nameInput, 'QA engineer');
    expect(first.value).toBe('__other');
    await user.selectOptions(first, 'std:notes');
    expect(within(first.parentElement as HTMLElement).queryByLabelText('Назва поля')).toBeNull();
    expect(within(first.parentElement as HTMLElement).queryByRole('option', { name: 'QA engineer' })).toBeNull();
  });

  it('кастомне поле, якого немає в тасках, показується в списку', async () => {
    const a: TaskAction = { ...(DEFAULT_ACTIONS[0] as TaskAction), changes: [{ field: { kind: 'custom', name: 'Tester' }, value: { kind: 'user', name: 'X' } }] };
    await open({ ...CONFIGURED, tasks: { actions: [a] } });
    const sel = screen.getByLabelText('Поле') as HTMLSelectElement;
    expect(sel.value).toBe('cf:Tester');
    expect((screen.getByLabelText('Значення: Tester') as HTMLInputElement).placeholder).toBe('Ім’я Прізвище');
  });

  it('додати, перемістити, видалити, стандартні; «Скасувати»', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Екшен' }));
    expect(actionRow('Новий екшен')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Вище' }));
    await user.click(screen.getByRole('button', { name: 'Нижче' }));
    await user.click(screen.getByRole('button', { name: 'Нижче' }));
    const names = (): string[] => Array.from(document.querySelectorAll('button div.font-semibold')).map((e) => e.textContent ?? '');
    expect(names()).toEqual(['Взяти в роботу', 'На код-рев’ю', 'Ready for testing', 'Залогувати час', 'Новий екшен']);
    await user.click(screen.getByRole('button', { name: 'Видалити' }));
    expect(names()).not.toContain('Новий екшен');
    await user.click(actionRow('Взяти в роботу'));
    await user.click(screen.getByRole('button', { name: 'Вище' }));
    expect(names()[0]).toBe('Взяти в роботу');
    await user.click(screen.getByRole('button', { name: 'Видалити' }));
    expect(screen.getByText('Є незбережені зміни')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    expect(screen.getByText('Усі зміни збережено')).toBeTruthy();
    for (const n of names()) {
      await user.click(actionRow(n));
      await user.click(screen.getByRole('button', { name: 'Видалити' }));
    }
    expect(screen.getByText('Екшенів немає')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Стандартні' }));
    expect(names()).toHaveLength(4);
    expect((screen.getByLabelText('Назва екшену') as HTMLInputElement).value).toBe('Взяти в роботу');
  });

  it('тип «Залогувати час» ховає поля й підтвердження; назад — повертає', async () => {
    const { user } = await open();
    await user.click(actionRow('Залогувати час'));
    expect((screen.getByRole('radio', { name: 'Залогувати час' })).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByText('Що змінити')).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Підтвердження' })).toBeNull();
    expect(screen.getByText(/Відкриває форму логування часу/)).toBeTruthy();
    expect(actionRow('Залогувати час').textContent).toContain('з будь-якого статусу · відкриває форму логування часу');
    await user.click(actionRow('Взяти в роботу'));
    await user.click(screen.getByRole('radio', { name: 'Залогувати час' }));
    await user.click(screen.getByRole('radio', { name: 'Змінює поля' }));
    expect(screen.getByText('Що змінити')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'Залогувати час' }));
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await screen.findByText('Збережено');
    expect((await saved()).tasks.actions[0]?.type).toBe('log');
  });

  it('новий екшен без назви і змін', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Екшен' }));
    await user.clear(screen.getByLabelText('Назва екшену'));
    await user.click(screen.getByRole('button', { name: 'Прибрати поле' }));
    expect(screen.getAllByText('Без назви').length).toBe(2);
    expect(screen.getByText(/з будь-якого статусу · нічого не змінює/)).toBeTruthy();
  });

  it('помилка збереження — тост', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('radio', { name: 'Пауза' }));
    fakeBrowser.storage.local.set.mockRejectedValueOnce(new Error('quota'));
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('quota')).toBeTruthy();
  });

  it('«Назад» і маршрут #tasks з головної сторінки налаштувань', async () => {
    const { user, onBack } = await open();
    await user.click(screen.getByRole('button', { name: 'Назад до налаштувань' }));
    expect(onBack).toHaveBeenCalled();
  });
});

describe('опції — GitLab', () => {
  it('перевірка: дозвіл на origin, «Підключено як …», адреса нормалізується; зберігається', async () => {
    const { user } = await open();
    await user.type(screen.getByLabelText('Адреса GitLab'), 'https://gl.test/');
    await user.type(screen.getByLabelText('Токен GitLab'), ' GLT ');
    await user.selectOptions(screen.getByLabelText('Чиї MR шукати'), 'all');
    await user.click(screen.getByRole('button', { name: 'Перевірити підключення' }));
    expect(await screen.findByText('Підключено як Ivan P')).toBeTruthy();
    expect(fakeBrowser.permissions.request).toHaveBeenCalledWith({ origins: ['https://gl.test/*'] });
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    await screen.findByText('Збережено');
    expect((await saved()).gitlab).toEqual({ url: 'https://gl.test', token: 'GLT', scope: 'all' });
  });

  it('помилки перевірки: адреса, токен, дозвіл, 401; ім’я користувача як запасне', async () => {
    const { user } = await open(CONFIGURED, { 'GET /api/v4/user': () => new Response('', { status: 401 }) });
    const check = (): Promise<void> => user.click(screen.getByRole('button', { name: 'Перевірити підключення' }));
    await check();
    expect(await screen.findByText(/Невірна адреса. Приклад: https:\/\/gitlab.example.com/)).toBeTruthy();
    await user.type(screen.getByLabelText('Адреса GitLab'), 'ftp://gl.test');
    await check();
    expect(await screen.findByText(/Невірна адреса/)).toBeTruthy();
    await user.clear(screen.getByLabelText('Адреса GitLab'));
    await user.type(screen.getByLabelText('Адреса GitLab'), 'https://gl.test');
    await check();
    expect(await screen.findByText('Вкажіть токен GitLab (scope read_api)')).toBeTruthy();
    await user.type(screen.getByLabelText('Токен GitLab'), 'T');
    fakeBrowser.permissions.request.mockResolvedValueOnce(false);
    await check();
    expect(await screen.findByText(/Без дозволу на доступ до сайту/)).toBeTruthy();
    await check();
    expect(await screen.findByText('GitLab: невірний токен')).toBeTruthy();
  });

  it('ім’я з GitLab порожнє — показую username', async () => {
    const { user } = await open({ ...CONFIGURED, gitlab: { url: 'https://gl.test', token: 'T', scope: 'created_by_me' } },
      { 'GET /api/v4/user': () => new Response(JSON.stringify({ username: 'ivan', name: '' })) });
    await user.click(screen.getByRole('button', { name: 'Перевірити підключення' }));
    expect(await screen.findByText('Підключено як ivan')).toBeTruthy();
  });
});

describe('опції — навігація', () => {
  it('з головної «Таски й екшени» → #tasks → назад', async () => {
    await withServer({ ...CONFIGURED, gitlab: { url: 'https://gl.test', token: 'T', scope: 'created_by_me' } }, tasksServer().routes);
    window.location.hash = '';
    const user = userEvent.setup();
    renderWithToast(<OptionsApp />);
    const link = await screen.findByText('Таски й екшени');
    expect(screen.getByText(/4 екшенів · GitLab підключено/)).toBeTruthy();
    await user.click(link);
    expect(await screen.findByRole('heading', { name: 'Таски й екшени' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Назад до налаштувань' }));
    expect(await screen.findByText('Налаштування')).toBeTruthy();
    window.location.hash = '';
  });

  it('GitLab не підключено — так і пишу', async () => {
    await withServer(CONFIGURED, tasksServer().routes);
    window.location.hash = '';
    renderWithToast(<OptionsApp />);
    expect(await screen.findByText(/GitLab не підключено/)).toBeTruthy();
  });
});

describe('опції — дрібниці редактора полів', () => {
  it('без екшенів — редактор не показується', async () => {
    await open({ ...CONFIGURED, tasks: { actions: [] } });
    expect(screen.getByText('Екшенів немає')).toBeTruthy();
    expect(screen.queryByLabelText('Назва екшену')).toBeNull();
  });

  it('режими: версія має «очистити», кастомне — «користувач»; текст переноситься між режимами', async () => {
    const a: TaskAction = { ...(DEFAULT_ACTIONS[0] as TaskAction), changes: [{ field: { kind: 'custom', name: 'Tester' }, value: { kind: 'user', name: 'Vlad' } }] };
    const { user } = await open({ ...CONFIGURED, tasks: { actions: [a] } }, {
      'GET /issues.json': () => new Response('', { status: 500 }),
    });
    const row = (screen.getByLabelText('Поле') as HTMLSelectElement).parentElement as HTMLElement;
    const mode = within(row).getByLabelText('Режим') as HTMLSelectElement;
    await user.selectOptions(mode, 'value');
    expect((within(row).getByLabelText('Значення: Tester') as HTMLInputElement).value).toBe('Vlad');
    await user.selectOptions(mode, 'user');
    expect((within(row).getByLabelText('Значення: Tester') as HTMLInputElement).value).toBe('Vlad');
    await user.selectOptions(mode, 'ask');
    await user.selectOptions(mode, 'user');
    expect((within(row).getByLabelText('Значення: Tester') as HTMLInputElement).value).toBe('Vlad');
    await user.selectOptions(mode, 'me');
    expect(within(row).queryByLabelText('Значення: Tester')).toBeNull();
    await user.selectOptions(within(row).getByLabelText('Поле'), 'std:fixedVersion');
    expect(Array.from(mode.options).map((o) => o.value)).toEqual(['value', 'ask', 'clear']);
  });

  it('задачі без кастомних полів — у списку лише «інше поле…»', async () => {
    const plain = { ...myIssue(1, 'A', 2), custom_fields: undefined };
    await withServer(CONFIGURED, tasksServer({ issues: [plain] }).routes);
    renderWithToast(<TasksSettings settings={CONFIGURED} onBack={vi.fn()} />);
    await screen.findByRole('button', { name: 'In Progress', pressed: false });
    const sel = screen.getAllByLabelText('Поле')[0] as HTMLSelectElement;
    expect(within(sel).getAllByRole('option').map((o) => o.textContent)).toContain('інше поле…');
  });
});
