// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Settings } from '../lib/settings';
import { DEFAULT_ACTIONS, type TaskAction } from '../lib/taskActions';
import { fakeBrowser } from './fakeBrowser';
import type { Handler } from './fakeRedmine';
import { TEAM_ACTIONS, myIssue, tasksServer } from './fakeTasks';
import { CONFIGURED } from './dom';
import { expand, expectSaved, fill, grip, item as actionRow, itemNames as names, openSection } from './optionsDom';

/** Розділ «Кнопки тасок» з відкритим редактором першої кнопки. */
async function open(settings: Settings = CONFIGURED, extra: Record<string, Handler> = {}) {
  const r = await openSection('tasks', settings, { ...tasksServer({ issues: [myIssue(1, 'A', 2)] }).routes, ...extra });
  const first = settings.tasks.actions[0];
  if (first) await expand(r.user, first.name);
  return r;
}

const TEAM: Settings = { ...CONFIGURED, tasks: { actions: TEAM_ACTIONS } };
/** Рядок зміни (поле → значення) разом із кнопками вставки й попередженням */
const changeRow = (i: number): HTMLElement => (screen.getAllByLabelText('Поле')[i] as HTMLElement).closest('.rounded-xl') as HTMLElement;

describe('опції — екшени', () => {
  it('список стандартних екшенів з описом; редактор першого', async () => {
    await open();
    expect(actionRow('Взяти в роботу').textContent).toContain('з New, To Do · Призначено → я · Статус → In Progress');
    expect(actionRow('На код-рев’ю').textContent).toContain('з In Progress · Статус → Code Review');
    expect((screen.getByLabelText('Назва кнопки') as HTMLInputElement).value).toBe('Взяти в роботу');
  });

  it('екшени команди: опис з полями, людьми й ‹версією›', async () => {
    await open(TEAM);
    expect(actionRow('Взяти в роботу').textContent).toContain('Reviewer → Vlad Gorshkov');
    expect(actionRow('Ready for testing').textContent).toContain('Server version → ‹версія›');
  });
  it('статуси з Redmine — чипи-перемикачі; зберігається', async () => {
    const { user } = await open();
    const inProgress = await screen.findByRole('button', { name: 'In Progress', pressed: false });
    await user.click(inProgress);
    await user.click(screen.getByRole('button', { name: 'New', pressed: true }));
    await expectSaved((s) => expect(s.tasks.actions[0]?.fromStatuses).toEqual(['To Do', 'In Progress']));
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

  it('проміжний статус вибирається зі списку й зберігається', async () => {
    const { user } = await open();
    await user.selectOptions(await screen.findByLabelText('Проміжний статус'), 'To Do');
    await expectSaved((s) => expect(s.tasks.actions[0]?.via).toBe('To Do'));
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
    const name = screen.getByLabelText('Назва кнопки');
    await user.clear(name);
    await user.type(name, 'Старт');
    await user.click(screen.getByRole('radio', { name: 'Пауза' }));
    await user.click(screen.getByRole('switch', { name: 'Показувати «Старт»' }));
    await user.click(screen.getByRole('switch', { name: 'Підтвердження' }));
    await expectSaved((s) => expect(s.tasks.actions[0]).toMatchObject({ name: 'Старт', icon: 'pause', enabled: false, confirm: true }));
  });

  it('поля: зміна поля, режиму і значення; люди зі списку Redmine; вставка {input}; нове поле; видалення', async () => {
    const { user } = await open(TEAM);
    // 4-те поле — Статус → In Progress; міняю на % виконання
    await user.selectOptions(within(changeRow(3)).getByLabelText('Поле'), 'std:doneRatio');
    const val = within(changeRow(3)).getByLabelText('Значення: % виконання') as HTMLInputElement;
    expect(val.value).toBe('In Progress');
    await user.clear(val);
    await user.type(val, '50');
    // Reviewer: людина зі списку учасників проєктів (з id)
    const who = within(changeRow(1)).getByLabelText('Значення: Reviewer') as HTMLSelectElement;
    await waitFor(() => expect(who.tagName).toBe('SELECT'));
    expect(who.value).toBe('7');
    await user.selectOptions(who, '5');
    // Developer: я → значення з полем вводу версії
    await user.selectOptions(within(changeRow(2)).getByLabelText('Режим'), 'value');
    await user.type(within(changeRow(2)).getByLabelText('Значення: Developer'), 'Збірка ');
    await user.click(within(changeRow(2)).getByRole('button', { name: '+ версія' }));
    expect((within(changeRow(2)).getByLabelText('Значення: Developer') as HTMLInputElement).value).toBe('Збірка {input;type:version}');
    // Призначено: я → користувач (ще не вибраний) → очистити
    await user.selectOptions(within(changeRow(0)).getByLabelText('Режим'), 'user');
    expect((within(changeRow(0)).getByLabelText('Значення: Призначено') as HTMLSelectElement).value).toBe('');
    expect(within(changeRow(0)).getByRole('option', { name: '— вибери людину —' })).toBeTruthy();
    await user.selectOptions(within(changeRow(0)).getByLabelText('Режим'), 'clear');
    // нове поле і видалення
    await user.click(screen.getByRole('button', { name: 'Поле' }));
    expect(screen.getAllByLabelText('Поле')).toHaveLength(5);
    await user.click(within(changeRow(4)).getByRole('button', { name: 'Прибрати поле' }));
    await expectSaved((s) => expect(s.tasks.actions[0]?.changes).toEqual([
      { field: { kind: 'std', field: 'assignee' }, value: { kind: 'clear' } },
      { field: { kind: 'custom', name: 'Reviewer' }, value: { kind: 'user', name: 'Іван Петренко', id: 5 } },
      { field: { kind: 'custom', name: 'Developer' }, value: { kind: 'value', value: 'Збірка {input;type:version}' } },
      { field: { kind: 'std', field: 'doneRatio' }, value: { kind: 'value', value: '50' } },
    ]));
  });
  it('кастомне поле: зі списку полів Redmine (з id), а також «інше поле…» за назвою; статус — зі списку', async () => {
    const { user } = await open(TEAM);
    const first = screen.getAllByLabelText('Поле')[0] as HTMLSelectElement;
    await waitFor(() => expect(within(first).getByRole('option', { name: 'Server version' })).toBeTruthy());
    // стандартне → кастомне, режим «я» лишається (є серед режимів кастомного)
    await user.selectOptions(first, 'cf:Server version');
    expect((within(changeRow(0)).getByLabelText('Режим') as HTMLSelectElement).value).toBe('me');
    // кастомне з режимом mrLinks → стандартне Статус: лише «значення», вибір зі статусів Redmine
    await user.selectOptions(within(changeRow(2)).getByLabelText('Режим'), 'mrLinks');
    await user.selectOptions(within(changeRow(2)).getByLabelText('Поле'), 'std:status');
    expect(within(changeRow(2)).queryByLabelText('Режим')).toBeNull();
    const st = within(changeRow(2)).getByLabelText('Значення: Статус') as HTMLSelectElement;
    expect(st.value).toBe('');
    expect(within(st).getByRole('option', { name: '— вибери статус —' })).toBeTruthy();
    await user.selectOptions(st, 'Code Review');
    expect(within(st).queryByRole('option', { name: '— вибери статус —' })).toBeNull();
    // інше поле
    await user.selectOptions(first, '__other');
    expect(within(changeRow(0)).queryByLabelText('Значення: поле')).toBeNull();
    await user.selectOptions(within(changeRow(0)).getByLabelText('Режим'), 'value');
    expect(within(changeRow(0)).getByLabelText('Значення: поле')).toBeTruthy();
    await user.type(within(changeRow(0)).getByLabelText('Назва поля'), 'QA engineer');
    expect(first.value).toBe('__other');
    await user.selectOptions(first, 'std:notes');
    expect(within(changeRow(0)).queryByLabelText('Назва поля')).toBeNull();
    expect(within(first).queryByRole('option', { name: 'QA engineer' })).toBeNull();
    await expectSaved((s) => expect(s.tasks.actions[0]?.changes[2]).toEqual({ field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'Code Review' } }));
    await user.selectOptions(first, 'cf:Server version');
    await expectSaved((s) => expect(s.tasks.actions[0]?.changes[0]?.field).toEqual({ kind: 'custom', name: 'Server version', id: 14 }));
  });
  it('чого немає в Redmine — у списку і з попередженням: поле, статус, людина', async () => {
    const a: TaskAction = {
      ...(TEAM_ACTIONS[0] as TaskAction), changes: [
        { field: { kind: 'custom', name: 'Tester' }, value: { kind: 'user', name: 'X' } },
        { field: { kind: 'std', field: 'status' }, value: { kind: 'value', value: 'Done' } },
        { field: { kind: 'std', field: 'assignee' }, value: { kind: 'user', name: 'Хтось' } },
        { field: { kind: 'custom', name: 'Reviewer' }, value: { kind: 'user', name: 'gorshkov vlad' } },
      ],
    };
    await open({ ...CONFIGURED, tasks: { actions: [a] } });
    expect((screen.getAllByLabelText('Поле')[0] as HTMLSelectElement).value).toBe('cf:Tester');
    expect(await within(changeRow(0)).findByText('Такого поля немає в проєктах твоїх тасок — кнопка його пропустить')).toBeTruthy();
    expect(within(changeRow(1)).getByText('Такого статусу в Redmine немає')).toBeTruthy();
    expect((within(changeRow(1)).getByLabelText('Значення: Статус') as HTMLSelectElement).value).toBe('Done');
    expect(within(changeRow(2)).getByText('Цього користувача немає в проєктах твоїх тасок')).toBeTruthy();
    expect(within(changeRow(2)).getByRole('option', { name: 'Хтось' })).toBeTruthy();
    // ім'я в іншому порядку — та сама людина, без попередження
    expect((within(changeRow(3)).getByLabelText('Значення: Reviewer') as HTMLSelectElement).value).toBe('7');
    expect(within(changeRow(3)).queryByText(/немає/)).toBeNull();
  });

  it('«інше поле…» з людиною зі списку; вибір введеної назви — без id', async () => {
    const { user } = await open(TEAM);
    await waitFor(() => expect(within(changeRow(1)).getByLabelText('Значення: Reviewer').tagName).toBe('SELECT'));
    await user.selectOptions(within(changeRow(1)).getByLabelText('Поле'), '__other');
    expect(within(changeRow(1)).getByLabelText('Значення: поле').tagName).toBe('SELECT');
    await user.type(within(changeRow(1)).getByLabelText('Назва поля'), 'QA');
    await user.selectOptions(within(changeRow(1)).getByLabelText('Поле'), 'cf:QA');
    await expectSaved((s) => expect(s.tasks.actions[0]?.changes[1]?.field).toEqual({ kind: 'custom', name: 'QA' }));
  });

  it('Redmine не віддав списків — ручне введення без попереджень', async () => {
    const a: TaskAction = { ...(TEAM_ACTIONS[0] as TaskAction), changes: [{ field: { kind: 'custom', name: 'Tester' }, value: { kind: 'user', name: 'X' } }] };
    await open({ ...CONFIGURED, tasks: { actions: [a] } }, { 'GET /issues.json': () => new Response('', { status: 500 }) });
    expect((screen.getByLabelText('Поле') as HTMLSelectElement).value).toBe('cf:Tester');
    expect((screen.getByLabelText('Значення: Tester') as HTMLInputElement).placeholder).toBe('Ім’я Прізвище');
    expect(screen.queryByText(/немає в проєктах/)).toBeNull();
  });

  it('проєкт не віддав поля чи учасників — береться, що є', async () => {
    await open(TEAM, { 'GET /projects/*': () => new Response('', { status: 403 }) });
    const first = screen.getAllByLabelText('Поле')[0] as HTMLSelectElement;
    // поля — з самих задач
    await waitFor(() => expect(within(first).getByRole('option', { name: 'Server version' })).toBeTruthy());
    expect((within(changeRow(1)).getByLabelText('Значення: Reviewer') as HTMLInputElement).tagName).toBe('INPUT');
  });
  it('тип «Залогувати час» ховає поля й підтвердження; назад — повертає', async () => {
    const { user } = await open();
    await expand(user, 'Залогувати час');
    expect((screen.getByRole('radio', { name: 'Залогувати час' })).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByText('Що змінити')).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Підтвердження' })).toBeNull();
    expect(screen.getByText(/Відкриває форму логування часу/)).toBeTruthy();
    expect(actionRow('Залогувати час').textContent).toContain('з будь-якого статусу · відкриває форму логування часу');
    await expand(user, 'Взяти в роботу');
    await user.click(screen.getByRole('radio', { name: 'Залогувати час' }));
    await user.click(screen.getByRole('radio', { name: 'Змінює поля' }));
    expect(screen.getByText('Що змінити')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'Залогувати час' }));
    await expectSaved((s) => expect(s.tasks.actions[0]?.type).toBe('log'));
  });

  it('новий екшен без назви і змін', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Кнопка' }));
    await user.clear(screen.getByLabelText('Назва кнопки'));
    await user.click(screen.getByRole('button', { name: 'Прибрати поле' }));
    expect(screen.getByText('Без назви')).toBeTruthy();
    expect(screen.getByText(/з будь-якого статусу · нічого не змінює/)).toBeTruthy();
  });

});

describe('опції — порядок і набори', () => {
  it('нова відкривається одразу; порядок стрілками; видалення; «Повернути стандартні»', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Кнопка' }));
    fireEvent.keyDown(grip('Нова кнопка'), { key: 'ArrowUp' });
    expect(names()).toEqual(['Взяти в роботу', 'На код-рев’ю', 'Ready for testing', 'Нова кнопка', 'Залогувати час']);
    await user.click(screen.getByRole('button', { name: 'Видалити кнопку' }));
    expect(names()).not.toContain('Нова кнопка');
    for (const n of names()) {
      await expand(user, n);
      await user.click(screen.getByRole('button', { name: 'Видалити кнопку' }));
    }
    expect(screen.getByText('Кнопок немає')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Повернути стандартні' }));
    expect(names()).toHaveLength(4);
  });
});

describe('опції — GitLab', () => {
  const connection = (settings: Settings = CONFIGURED, extra: Record<string, Handler> = {}) => openSection('connection', settings, { ...tasksServer().routes, ...extra });

  it('перевірка: дозвіл на origin, «Підключено як …», адреса нормалізується; зберігається', async () => {
    const { user } = await connection();
    await fill(user, 'Адреса GitLab', 'https://gl.test/');
    await fill(user, 'Токен GitLab', ' GLT ');
    await user.selectOptions(screen.getByLabelText('Чиї MR шукати'), 'all');
    await user.click(screen.getByRole('button', { name: 'Перевірити підключення' }));
    expect(await screen.findByText('Підключено як Ivan P')).toBeTruthy();
    expect(fakeBrowser.permissions.request).toHaveBeenCalledWith({ origins: ['https://gl.test/*'] });
    await expectSaved((s) => expect(s.gitlab).toEqual({ url: 'https://gl.test', token: 'GLT', scope: 'all' }));
  });

  it('помилки перевірки: адреса, токен, дозвіл, 401', async () => {
    const { user } = await connection(CONFIGURED, { 'GET /api/v4/user': () => new Response('', { status: 401 }) });
    const check = (): Promise<void> => user.click(screen.getByRole('button', { name: 'Перевірити підключення' }));
    await check();
    expect(await screen.findByText(/Невірна адреса. Приклад: https:\/\/gitlab.example.com/)).toBeTruthy();
    await fill(user, 'Адреса GitLab', 'ftp://gl.test');
    await check();
    expect(await screen.findByText(/Невірна адреса/)).toBeTruthy();
    await fill(user, 'Адреса GitLab', 'https://gl.test');
    await check();
    expect(await screen.findByText('Вкажіть токен GitLab (scope read_api)')).toBeTruthy();
    await fill(user, 'Токен GitLab', 'T');
    fakeBrowser.permissions.request.mockResolvedValueOnce(false);
    await check();
    expect(await screen.findByText(/Без дозволу на доступ до сайту/)).toBeTruthy();
    await check();
    expect(await screen.findByText('GitLab: невірний токен')).toBeTruthy();
  });

  it('ім’я з GitLab порожнє — показую username', async () => {
    const { user } = await connection({ ...CONFIGURED, gitlab: { url: 'https://gl.test', token: 'T', scope: 'created_by_me' } },
      { 'GET /api/v4/user': () => new Response(JSON.stringify({ username: 'ivan', name: '' })) });
    await user.click(screen.getByRole('button', { name: 'Перевірити підключення' }));
    expect(await screen.findByText('Підключено як ivan')).toBeTruthy();
  });
});

describe('опції — дрібниці редактора полів', () => {
  it('без екшенів — редактор не показується', async () => {
    await open({ ...CONFIGURED, tasks: { actions: [] } });
    expect(screen.getByText('Кнопок немає')).toBeTruthy();
    expect(screen.queryByLabelText('Назва кнопки')).toBeNull();
  });

  it('режими: версія має «очистити», кастомне — «користувач»; текст переноситься між режимами', async () => {
    const a: TaskAction = { ...(TEAM_ACTIONS[0] as TaskAction), changes: [{ field: { kind: 'custom', name: 'Tester' }, value: { kind: 'user', name: 'Vlad' } }] };
    const { user } = await open({ ...CONFIGURED, tasks: { actions: [a] } }, {
      'GET /issues.json': () => new Response('', { status: 500 }),
    });
    const mode = (): HTMLSelectElement => within(changeRow(0)).getByLabelText('Режим') as HTMLSelectElement;
    await user.selectOptions(mode(), 'value');
    expect((within(changeRow(0)).getByLabelText('Значення: Tester') as HTMLInputElement).value).toBe('Vlad');
    await user.selectOptions(mode(), 'user');
    expect((within(changeRow(0)).getByLabelText('Значення: Tester') as HTMLInputElement).value).toBe('Vlad');
    await user.selectOptions(mode(), 'mrLinks');
    await user.selectOptions(mode(), 'user');
    expect((within(changeRow(0)).getByLabelText('Значення: Tester') as HTMLInputElement).value).toBe('');
    await user.selectOptions(mode(), 'me');
    expect(within(changeRow(0)).queryByLabelText('Значення: Tester')).toBeNull();
    await user.selectOptions(within(changeRow(0)).getByLabelText('Поле'), 'std:fixedVersion');
    expect(Array.from(mode().options).map((o) => o.value)).toEqual(['value', 'clear']);
    // для стандартних, крім коментаря, кнопок вставки {input} немає
    expect(within(changeRow(0)).queryByRole('button', { name: '+ версія' })).toBeNull();
  });
  it('задачі без кастомних полів — у списку лише «інше поле…»', async () => {
    const plain = { ...myIssue(1, 'A', 2), custom_fields: undefined };
    const { user } = await openSection('tasks', CONFIGURED, tasksServer({ issues: [plain] }).routes);
    await expand(user, 'Взяти в роботу');
    await screen.findByRole('button', { name: 'In Progress', pressed: false });
    const sel = screen.getAllByLabelText('Поле')[0] as HTMLSelectElement;
    expect(within(sel).getAllByRole('option').map((o) => o.textContent)).toContain('інше поле…');
  });
});

describe('опції — виконавець з поля задачі', () => {
  it('режим «з поля задачі»: вибір поля зі списку Redmine зберігається з id', async () => {
    const { user } = await open(TEAM);
    const first = screen.getAllByLabelText('Поле')[0] as HTMLSelectElement;
    await waitFor(() => expect(within(first).getByRole('option', { name: 'Server version' })).toBeTruthy());
    await user.selectOptions(within(changeRow(0)).getByLabelText('Режим'), 'field');
    const value = within(changeRow(0)).getByLabelText('Значення: Призначено') as HTMLSelectElement;
    expect(within(value).getByRole('option', { name: '— вибери поле —' })).toBeTruthy();
    await user.selectOptions(value, 'Server version');
    await expectSaved((s) => expect(s.tasks.actions[0]?.changes[0]?.value).toEqual({ kind: 'field', name: 'Server version', id: 14 }));
  });

  it('збережене поле, якого немає в Redmine, — видно з попередженням', async () => {
    const a: TaskAction = { ...(TEAM_ACTIONS[0] as TaskAction), changes: [{ field: { kind: 'std', field: 'assignee' }, value: { kind: 'field', name: 'Нема' } }] };
    await open({ ...CONFIGURED, tasks: { actions: [a] } });
    await screen.findByText('Такого поля немає в проєктах твоїх тасок — виконавець не зміниться');
    expect((within(changeRow(0)).getByLabelText('Значення: Призначено') as HTMLSelectElement).value).toBe('Нема');
  });
});

describe('опції — набір «Команда»', () => {
  it('кнопка замінює список і зберігається без втрат', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Набір команди' }));
    expect(actionRow('Ready for testing').textContent).toContain('з поля «QA»');
    await expectSaved((s) => expect(s.tasks.actions.map((a) => a.id)).toContain('team-hold'));
    await expectSaved((s) => expect(s.tasks.actions[4]?.changes[1]?.value).toEqual({ kind: 'field', name: 'QA' }));
  });
});
