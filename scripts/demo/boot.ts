/**
 * Demo: налаштування + вигаданий Redmine до рендеру сторінки.
 * Параметри адреси: `lang=uk|en`, `theme=light|dark`, `intent=pick|meetings|daily|details`, `issue=<id>`,
 * `tab=tasks`, `static=1` (без анімацій — для скріншотів).
 */
import { addDays, todayISO } from '../../lib/dates';
import { DEFAULT_SETTINGS, type Settings } from '../../lib/settings';
import { seedStorage } from './fakeBrowser';
import { DEMO_URL, createRedmine, installFetch } from './fakeRedmine';

const params = new URLSearchParams(location.search);
const lang = params.get('lang') === 'en' ? 'en' : 'uk';
const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
const name = lang === 'en' ? { first: 'Olena', last: 'Koval' } : { first: 'Олена', last: 'Коваль' };

const db = createRedmine(name);
installFetch(db);

const settings: Settings = {
  ...DEFAULT_SETTINGS,
  url: DEMO_URL,
  apiKey: 'demo',
  userName: db.me.name,
  setupDone: true,
  view: { ...DEFAULT_SETTINGS.view, theme, language: lang },
  sprints: { ...DEFAULT_SETTINGS.sprints, versionRule: { name: '2.4.0', firstSprint: DEFAULT_SETTINGS.sprints.schedule.anchorSprint, sprintsPerVersion: 3 } },
};

// Назви шаблонів мітингів — дані користувача (за замовчуванням українські); для англійського demo — англійською
if (lang === 'en') {
  const en: Record<string, [string, string]> = {
    daily: ['Daily', 'Daily'], demo: ['Demo', 'Sprint demo'], planning: ['Planning', 'Sprint planning'],
    intro: ['Next sprint intro', ''], retro: ['Previous sprint retro', 'Retrospective'], alert: ['Air raid alert', 'Air raid alert'],
  };
  settings.quickTasks = settings.quickTasks.map((t) => {
    const [taskName, comment] = en[t.id] ?? [t.name, t.comment];
    return { ...t, name: taskName, comment };
  });
  // Стандартні кнопки тасок — теж дані користувача
  const actions: Record<string, string> = {
    'Взяти в роботу': 'Start work', 'На код-рев’ю': 'To code review', 'Залогувати час': 'Log time',
  };
  settings.tasks.actions = settings.tasks.actions.map((x) => ({ ...x, name: actions[x.name] ?? x.name }));
}

const pinned =db.issues.filter((i) => /Export invoices|Login form/.test(i.subject)).map((i) => i.id);
const tomorrow = addDays(todayISO(), 1);
const absence = { start: '', end: '', note: '' };
const intent = params.get('intent');
const issue = Number(params.get('issue') ?? db.issues[0]?.id);

seedStorage({
  settings,
  pinned,
  // Лише майбутнє — щоб норма вже показаних днів не змінилась
  absences: [
    { ...absence, id: 'a', kind: 'vacation', part: 'day', from: tomorrow, to: addDays(tomorrow, 1) },
    { ...absence, id: 'b', kind: 'sick', part: 'morning', from: addDays(tomorrow, 2), to: addDays(tomorrow, 2) },
  ],
  meta: { lastActivityId: 9, bestStreak: 14 },
  ...(params.get('tab') === 'tasks' ? { popupTab: 'tasks' } : {}),
  ...(intent ? { popupIntent: { screen: intent, issueId: issue, at: Date.now() } } : {}),
});

if (params.get('static') === '1') {
  const style = document.createElement('style');
  style.textContent = '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}';
  document.head.append(style);
}
