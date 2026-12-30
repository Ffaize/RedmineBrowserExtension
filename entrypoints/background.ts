import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { isActiveDay, normFor } from '../lib/absences';
import { computeAlerts, hasDeadlineToday } from '../lib/alerts';
import { computeBadge } from '../lib/badge';
import { getRecentEntries, invalidateEntries, recentEntriesStorageKey } from '../lib/data';
import { issueButtons, runIssueAction } from '../lib/issueActions';
import { redmineScriptMatches } from '../lib/redminePage';
import { todayISO } from '../lib/dates';
import { COMMAND_INTENTS, saveIntent, type PopupIntent } from '../lib/intent';
import { isMessage } from '../lib/messages';
import { dueNotifications, statsConfig, type DueNotification } from '../lib/notifications';
import { isConfigured, type Settings } from '../lib/settings';
import { hoursByDay, streak } from '../lib/stats';
import { loadAbsences, loadMeta, loadOkMarks, loadSettings, markNotified, savePopupTab, updateMeta, wasNotified } from '../lib/storage';
import { checkTasks, notifiedIssue } from '../lib/taskWatch';
import { tr } from '../lib/i18n';

const ALARM_REFRESH = 'refresh';
const ALARM_CHECK = 'check';

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener((details) => {
    void setup();
    if (details.reason === 'install') void browser.runtime.openOptionsPage();
  });
  browser.runtime.onStartup.addListener(() => void setup());

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_REFRESH) void refresh(false);
    if (alarm.name === ALARM_CHECK) void refresh(false);
    void watchTasks();
  });

  browser.runtime.onMessage.addListener((msg: unknown, _sender: unknown, sendResponse: (reply: unknown) => void) => {
    if (!isMessage(msg)) return undefined;
    // Відповідь асинхронна: true тримає канал відкритим (так працює і в Chrome, і у Firefox)
    if (msg.type === 'issueActions') {
      void issueButtons(msg.issueId).then(sendResponse);
      return true;
    }
    if (msg.type === 'runIssueAction') {
      void runIssueAction(msg.issueId, msg.actionId, msg.answers).then(sendResponse);
      return true;
    }
    if (msg.type === 'settingsSaved') void setup(true);
    else if (msg.type === 'openLog') void openPopup({ screen: 'details', issueId: msg.issueId });
    // Записи змінились (у popup або у вебі Redmine) — увесь кеш записів застарів
    else if (msg.type === 'entriesChanged') void invalidateEntries().then(() => refresh(true));
    else void refresh(false);
    return undefined;
  });

  // Popup / дашборд підтягнули свіжі записи — бейдж бере їх одразу, не чекаючи alarm
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const change = changes[recentEntriesStorageKey(todayISO())];
    if (change?.newValue !== undefined) void refresh(false);
  });

  // Гарячі клавіші (крім _execute_action — його popup відкриває сам браузер)
  browser.commands.onCommand.addListener((command) => {
    const intent = COMMAND_INTENTS[command];
    if (intent) void openPopup(intent);
  });

  browser.notifications.onClicked.addListener((id) => {
    void browser.notifications.clear(id);
    const issueId = notifiedIssue(id);
    if (issueId !== null) void loadSettings().then((s) => browser.tabs.create({ url: `${s.url}/issues/${issueId}` }));
    else if (id.startsWith('tasks:')) void savePopupTab('tasks').then(() => openPopup());
    else void browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') });
  });

  void setup();
});

/** Popup на потрібному екрані; браузер без action.openPopup (або без активного вікна) — окреме вікно. */
async function openPopup(intent?: PopupIntent): Promise<void> {
  if (intent) await saveIntent(intent);
  try {
    await browser.action.openPopup();
  } catch {
    await browser.windows.create({ url: browser.runtime.getURL('/popup.html'), type: 'popup', width: 420, height: 600 });
  }
}

const REDMINE_SCRIPT_ID = 'redmine-issue';

/** Кнопки на сторінках задач — лише на сайті Redmine з налаштувань (дозвіл на нього вже є). */
async function registerRedmineScript(s: Settings): Promise<void> {
  try {
    const existing = await browser.scripting.getRegisteredContentScripts({ ids: [REDMINE_SCRIPT_ID] });
    if (existing.length) await browser.scripting.unregisterContentScripts({ ids: [REDMINE_SCRIPT_ID] });
    if (!isConfigured(s)) return;
    await browser.scripting.registerContentScripts([{
      id: REDMINE_SCRIPT_ID, matches: redmineScriptMatches(s.url), js: ['content-scripts/redmine.js'],
      css: ['content-scripts/redmine.css'], runAt: 'document_idle',
    }]);
  } catch {
    /* без дозволу на сайт кнопок просто не буде */
  }
}

async function setup(force = false): Promise<void> {
  const s = await loadSettings();
  await registerRedmineScript(s);
  await browser.alarms.clearAll();
  if (isConfigured(s)) {
    await browser.alarms.create(ALARM_REFRESH, { periodInMinutes: Math.max(1, s.view.refreshMinutes), delayInMinutes: Math.max(1, s.view.refreshMinutes) });
    // Перевірка часу нагадувань (без запиту до Redmine, якщо кеш свіжий)
    await browser.alarms.create(ALARM_CHECK, { periodInMinutes: 5, delayInMinutes: 1 });
  }
  await Promise.all([refresh(force, s), watchTasks()]);
}

let watching = false;

/** Сповіщення про таски; коли саме перевіряти — вирішує checkTasks. */
async function watchTasks(): Promise<void> {
  if (watching) return;
  watching = true;
  try {
    const s = await loadSettings();
    if (isConfigured(s)) for (const n of await checkTasks(s, new Date())) await notify(n);
  } catch {
    /* немає зв'язку тощо — знімок не змінився, наступний alarm спробує ще раз */
  } finally {
    watching = false;
  }
}

async function notify(n: DueNotification): Promise<void> {
  await browser.notifications.create(n.key, {
    type: 'basic', iconUrl: browser.runtime.getURL('/icon/128.png'), title: n.title, message: n.message,
  });
}

let running: Promise<void> | null = null;

async function refresh(force: boolean, settings?: Settings): Promise<void> {
  if (running) await running;
  running = doRefresh(force, settings).finally(() => {
    running = null;
  });
  return running;
}

async function clearBadge(title = 'Redmine Time Stats'): Promise<void> {
  await browser.action.setBadgeText({ text: '' });
  await browser.action.setTitle({ title });
}

async function doRefresh(force: boolean, settings?: Settings): Promise<void> {
  const s = await (settings ? Promise.resolve(settings) : loadSettings());
  if (!isConfigured(s)) return clearBadge(tr('Redmine Time Stats — потрібне налаштування'));
  try {
    const now = new Date();
    const today = todayISO(now);
    const [entries, ok, meta, absences] = await Promise.all([getRecentEntries(s, force), loadOkMarks(), loadMeta(), loadAbsences()]);
    const byDay = hoursByDay(entries);
    const cfg = statsConfig(s, absences);
    const alerts = computeAlerts(now, byDay, cfg, ok, s.alerts);

    const badge = computeBadge({
      mode: s.view.badge,
      todayHours: byDay.get(today) ?? 0,
      norm: normFor(today, cfg),
      workday: isActiveDay(today, cfg),
      deadlineToday: hasDeadlineToday(alerts, now),
    });
    if (badge) {
      await browser.action.setBadgeText({ text: badge.text });
      await browser.action.setBadgeBackgroundColor({ color: badge.color });
      await browser.action.setTitle({ title: badge.title });
    } else await clearBadge();

    for (const n of dueNotifications(now, byDay, s, ok, meta.bestStreak, absences)) {
      if (await wasNotified(n.key)) continue;
      await markNotified(n.key);
      await notify(n);
    }

    const st = streak(byDay, today, cfg, ok);
    if (st > meta.bestStreak) await updateMeta({ bestStreak: st });
  } catch (e) {
    await clearBadge(`Redmine Time Stats — ${e instanceof Error ? e.message : tr('помилка')}`);
  }
}
