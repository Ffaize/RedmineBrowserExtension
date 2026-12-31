# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Розширення «Redmine Time Stats» для Chrome і Firefox (MV3 в обох): статистика залогованого часу в Redmine, нагадування, швидке логування. Повна продуктова специфікація — `SPEC.md` (UI-тексти, правила, алерти, рішення); при змінах поведінки звіряйся з нею.

## Команди

| Команда | Що робить |
|---|---|
| `npm run dev` | WXT dev: відкриває Chrome з розширенням, hot reload |
| `npm run build` | Збірка в `.output/chrome-mv3` |
| `npm run build:firefox` | Збірка в `.output/firefox-mv3` (також `dev:firefox`, `zip:firefox`) |
| `npm run compile` | `tsc --noEmit` (тип-чек) |
| `npm test` | Усі тести Vitest |
| `npx vitest run tests/logflow.test.tsx` | Один файл |
| `npx vitest run -t "назва тесту"` | Тести за назвою (назви українською) |
| `npm run test:coverage` | Покриття v8, звіт у `coverage/` |
| `npm run demo` | Demo-режим (`scripts/demo/`): сторінки розширення у вкладці з фейковим `browser` і вигаданим Redmine, `localhost:5199/scripts/demo/popup.html` |
| `npm run screenshots` | Перезняти `docs/screenshots/{uk,en}/{light,dark}/*.png` для README (headless Chrome/Edge через CDP) — після змін UI |

Перевірка перед здачею: `npm run compile`, `npm test`, `npm run build`, `npm run build:firefox`. CI (`.github/workflows/ci.yml`) робить те саме (плюс `web-ext lint`) на push у `main` і PR.

`postinstall` запускає `wxt prepare` — генерує `.wxt/tsconfig.json`, від якого наслідується `tsconfig.json`. Якщо tsc не бачить типів WXT — `npx wxt prepare`.

## Обмеження проєкту

- TypeScript strict, без `any`; `noUnusedLocals/Parameters` увімкнено.
- `imports: false` у `wxt.config.ts` — автоімпортів WXT немає, `browser` імпортується явно з `wxt/browser`.
- Сховище лише `browser.storage.local` (не sync). Без хардкоду URL/ключів: адреса Redmine — з налаштувань, доступ — через `optional_host_permissions`, які запитуються під конкретний origin у `entrypoints/options/connect.ts`.
- UI і тексти помилок пишуться українською й обгортаються в `tr('…')` (`lib/i18n.ts`) або `trx('…')` у JSX з вузлами-підстановками (`components/trx.tsx`); ключ — сам український текст, підстановки `{0}`. Англійський переклад — `lib/i18n.en.ts`, повноту перевіряє `tests/i18n.test.ts`. Мова — `settings.view.language` (`uk` за замовчуванням / `en` / `auto`), застосовується в `loadSettings()`. Години десяткові (`5.5`), тиждень з понеділка.
- Firefox: `manifestVersion: 3` у `wxt.config.ts` (WXT інакше збирає MV2), `browser_specific_settings.gecko` лише для Firefox (ID, `strict_min_version` 140, `data_collection_permissions`). Використовуй лише API, спільні для обох браузерів; `permissions.request` викликай синхронно з обробника кліку (до першого `await`), бо Firefox інакше втрачає user gesture.
- Експорт налаштувань за замовчуванням без API-ключа.
- Покриття тримається на 100% (statements/branches/functions/lines). Недосяжні гілки (`?? x` на гарантовано непорожньому масиві тощо) прибираються через `as T` з коментарем-обґрунтуванням, мертвий код видаляється — не пишіть тести заради штучних гілок.

## Архітектура

Шість точок входу (`entrypoints/`) поверх спільного `lib/`:

- **background.ts** — бейдж (години за сьогодні / залишок / «!»), `alarms` (`refresh` за налаштуванням, `check` кожні 5 хв для нагадувань), системні сповіщення (один раз на ключ через `markNotified`). `refresh()` серіалізує конкурентні оновлення через спільний `running`. Гарячі клавіші (`commands`) і повідомлення `openLog` відкривають popup на екрані через `lib/intent.ts`; реєструє content script для сайту Redmine з налаштувань. Стежить за `storage.onChanged` ключа нещодавніх записів (`recentEntriesStorageKey`): хтось записав свіжі — бейдж перераховується з кешу; `entriesChanged` скидає весь кеш `entries:`.
- **popup/** — шапка вкладок «Сьогодні / Таски / Місяць» спільна — `Header.tsx` (`PopupHeader`, «Перезавантажити всі дані» = `cacheClear()` + reload); `App.tsx` тримає `PopupCtx` (`popup/types.ts`: settings, recent/month entries, sprint, навігація `go.*`) і перемикає екрани: Overview («Сьогодні»: кільце, швидке логування, тижні), DayEntries (екран дня: масові дії за «Вибрати», AsyncDaily, копія), CalendarScreen («Місяць»: години по днях, відсутності, зарплата), LogFlow (2 кроки), EntryEdit, AsyncDaily, Meetings, CopyDay, Tasks (остання вкладка запам’ятовується; намір із `takeIntent()` важливіший). Логіка мітингів на день — `useMeetings.ts` (спільна для Overview, LogPick, Meetings), алертів — `useAlerts.ts`.
- **redmine.content.ts** — `registration: 'runtime'` (у маніфесті немає, host-дозволів не додає); кнопки екшенів тасок і «Залогувати» на сторінці задачі (`lib/issueBar.ts`, без React; самі екшени виконує background — `lib/issueActions.ts`) і `entriesChanged` після збереження у вебі Redmine (`#flash_notice`) (`lib/redminePage.ts`).
- **options/** — роутинг через `location.hash`: `wizard` (або `!setupDone`), інакше SettingsPage з розділом із хеша (`SectionId` у `search.ts`). Popup/статистика відкривають конкретний розділ через `openOptions('meetings')`. Кнопки «Зберегти» немає: `useAutosave.ts` тримає чернетку, пише через 0.5 с, вміє «Скасувати зміну», перевіряє значення й скидає лише потрібний кеш; розділи отримують `SectionProps` (`draft`, `set`, `rev`). Нове налаштування = рядок `Row`/`data-setting` у розділі + рядок у `searchIndex()` (відповідність перевіряє `tests/settingsPage.test.tsx`).
- **dashboard/** — «Статистика», окрема вкладка; `period.ts` рахує період (тиждень/спринт/версія/місяць/свій), графіки — звичайний HTML/CSS і `components/DayRing.tsx`, без бібліотек.
- **graph/** — граф задач у вкладці: дані `getIssueNet()` (`data.ts`), розкладка й лінії — `lib/issueGraph.ts`, камера — `view.ts`. Без бібліотек: картки — HTML, лінії — SVG.

Шари `lib/`:

- `redmine.ts` — `RedmineClient` (REST, заголовок `X-Redmine-API-Key`) і типізовані помилки (`AuthError` 401, `ForbiddenError` 403, `NotFoundError`, `NetworkError`, `ValidationError` 422, `NotConfiguredError`); `errorMessage()` дає український текст для UI.
- `data.ts` — єдина точка доступу до Redmine для UI/background: кеш з TTL у `storage.local` (ключі `cache:*`, `entries:{from}:{to}` тощо), `force` обходить кеш. `createEntries` розбиває години за `rules.maxPerEntry` (6 → 4 + 2) і **відкочує** вже створені частини при збої; будь-який запис/видалення інвалідує `entries:`.
- `storage.ts` + `settings.ts` — `loadSettings()` завжди проходить через `migrateSettings` (злиття з `DEFAULT_SETTINGS`, `SETTINGS_VERSION`); нові поля налаштувань додавай у дефолти й міграцію. Окремо зберігаються `okMarks` («Це норм» для днів), `notified`, `meta` (bestStreak, lastActivityId).
- Чисті функції без I/O: `dates` (ISO-рядки `YYYY-MM-DD`, локальний час), `rules` (які дні відкриті для логування, закриття місяця), `stats`, `alerts`, `badge`, `notifications`, `sprints` (розклад спринтів, версії за правилом або з Redmine), `quickTasks` (шаблони мітингів з `{sprint}`, `{sprint±1}`, `{version}` у темі задачі).
- `absences.ts` — відсутності й норма дня: скрізь, де потрібна норма, бери `normFor(date, cfg)` / `isActiveDay`, а не `settings.normHours`; `cfg` — зі `statsConfig(settings, absences)`.
- `taskActions.ts` (екшени тасок: пресети, `buildUpdate` — назви → id, нормалізація) і `gitlab.ts` (пошук відкритих MR за номером задачі); запуск — `runAction` у `data.ts`.
- `taskWatch.ts` — сповіщення про таски: `checkTasks()` викликає background на кожному alarm, а вона сама вирішує, чи час; знімок у `storage` (`taskWatch`), автор зміни — з journals.
- `messages.ts` — типізовані повідомлення до background: після збереження налаштувань шли `settingsSaved` (перепланування alarms), після змін записів — `entriesChanged` (оновлення бейджа повз кеш).

Інваріант, на який спираються popup-екрани: сьогодні завжди відкрите для логування (`openDates(now)[0] === today`; перевіряється в `tests/libEdges.test.ts`).

## Тести

- Глобальне середовище — `node`; UI-тести вмикають jsdom коментарем `// @vitest-environment jsdom` першим рядком.
- `tests/setup.ts` мокає `wxt/browser` фейком із `tests/fakeBrowser.ts` (усі API — `vi.fn`, скидаються перед кожним тестом), після тесту повертає реальні таймери й знімає `stubGlobal`.
- `tests/fakeRedmine.ts` — фейковий сервер: `redmineServer({ entries, issues })`, маршрути `'METHOD /path'` з `*`, `fakeFetch` записує виклики. Реальних запитів немає.
- `tests/dom.tsx` — `withServer(settings, routes)` (зберігає налаштування + підміняє `fetch`), `renderWithToast`, `freezeNow` (фейкує лише `Date`, щоб не ламати `user-event`), `CONFIGURED`.
- `tests/optionsDom.tsx` — для налаштувань: `openSection(розділ)`, `expectSaved(перевірка)` (чекає автозбереження), `expand(назва)` (редактор у списку).
- Тести перевіряють поведінку (що бачить користувач, що пішло в Redmine/storage), а не підганяються під код: знайдений баг виправляється в коді.
