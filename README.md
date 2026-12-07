# Redmine Time Stats

Розширення для Chrome і Firefox: скільки часу залоговано в Redmine, нагадування і швидке логування (зокрема мітингів одним кліком).

## Можливості

| Де | Що |
|---|---|
| Popup | Скільки залоговано сьогодні, місяць по тижнях (смуги з підказками), один головний алерт, кнопки «Мітинги» і «Залогувати» |
| Логування | 2 кроки: задача (пошук / вже логував сьогодні / оновлені сьогодні / нещодавні) → години, коментар, дата, активність. Понад ліміт — автоматичне розбиття (6 → 4 + 2). «Скасувати» 5 с |
| Мітинги | Шаблони з темою задачі `{sprint}`, `{sprint+1}`, `{sprint-1}`, `{version}`. Є години й коментар — 1 клік |
| Меню `⋯` | Оновити дані, скопіювати вчорашній день, налаштування |
| Дашборд | Тиждень / спринт / версія / місяць / діапазон, KPI, графік з нормою, календар, проєкти й активності, топ задач, таблиця, CSV, фільтр проєктів |
| Фон | Бейдж з годинами за сьогодні (оновлення кожні 15 хв), нагадування, попередження про закриття місяця, досягнення |
| Правила | Максимум на запис, скільки днів назад можна логувати, закриття місяця (1-го о 12:00) — усе налаштовується |

## Встановлення

```powershell
npm i
```

Режим розробки (відкриє Chrome з розширенням і перезавантажуватиме його при змінах):

```powershell
npm run dev
```

Або зібрати й встановити вручну:

```powershell
npm run build
```

1. Відкрий `chrome://extensions`.
2. Увімкни «Режим розробника».
3. «Завантажити розпаковане розширення» → обери папку `.output/chrome-mv3`.

### Firefox

Потрібен Firefox 140 або новіший.

```powershell
npm run dev:firefox      # розробка з hot reload у Firefox
npm run build:firefox    # збірка в .output/firefox-mv3
```

Тимчасове встановлення: `about:debugging#/runtime/this-firefox` → «Тимчасово завантажити додаток» → обери `.output/firefox-mv3/manifest.json` (додаток зникне після перезапуску Firefox). Для постійного встановлення архів треба підписати через [addons.mozilla.org](https://addons.mozilla.org/developers/) (можна як unlisted).

Дозвіл на сайт Redmine/GitLab Firefox теж запитує під час підключення в налаштуваннях. Якщо його відкликати в `about:addons` → «Дозволи», підключи сайт ще раз.

Після встановлення відкриється майстер: адреса Redmine → API-ключ → графік → нагадування. Браузер попросить дозвіл на доступ саме до сайту твого Redmine. Без цього дозволу налаштування не збережуться.

## Де взяти API-ключ

Redmine → **My account** (Мій обліковий запис) → праворуч **API access key** (Ключ доступу до API) → **Show** (Показати).

Якщо блоку з ключем немає, REST API вимкнено. Адміністратор має увімкнути його: **Administration → Settings → API → Enable REST web service**.

## Помилки

| Повідомлення | Що робити |
|---|---|
| Невірний API-ключ (401) | Перевір ключ у налаштуваннях |
| Немає доступу або REST API вимкнено (403) | Попроси адміністратора увімкнути REST API |
| Не знайдено (404) | Перевір адресу Redmine (без `/` у кінці — розширення прибирає його саме) |
| Немає з'єднання | Інтернет / VPN / адреса |
| Помилка від Redmine при збереженні (422) | Показується текст Redmine (наприклад, закрита дата або обов'язкова активність) |

Ліміти логування Redmine через API не повертає, тому вони задаються в налаштуваннях розширення: «Розширені → Правила логування».

## Команди

| Команда | Що робить |
|---|---|
| `npm run dev` | Розробка з hot reload |
| `npm run build` | Збірка в `.output/chrome-mv3` |
| `npm run zip` | Архів для публікації |
| `npm run dev:firefox` | Розробка в Firefox |
| `npm run build:firefox` | Збірка в `.output/firefox-mv3` |
| `npm run zip:firefox` | Архів для AMO + архів вихідного коду (`*-sources.zip`) |
| `npm test` | Усі тести Vitest |
| `npm run test:watch` | Тести в режимі спостереження |
| `npm run test:coverage` | Тести з покриттям (звіт у `coverage/index.html`) |
| `npx tsc --noEmit` | Перевірка типів |
| `npm run icons` | Перегенерувати іконки в `public/icon` |

## Тести

Vitest, 440 тестів. Покриття 100% за statements, branches, functions і lines (`lib/`, `components/`, `entrypoints/`; без `main.tsx`).

Тести пишуться від очікуваної поведінки, а не від коду: кожен перевіряє те, що бачить користувач або що потрапляє в Redmine і `storage.local`.

### Як влаштовано

| Файл | Що робить |
|---|---|
| `tests/setup.ts` | Підміняє `wxt/browser` фейком; перед тестом скидає його, після — повертає реальні таймери й глобали (`fetch`) |
| `tests/fakeBrowser.ts` | Фейк `browser.*`: `storage.local`, `alarms`, `action`, `notifications`, `permissions`, `runtime`, `tabs` (з `vi.fn`) |
| `tests/fakeRedmine.ts` | Фейковий Redmine: `redmineServer({ entries, issues })` і маршрути `'METHOD /path'` з `*`; записує всі запити |
| `tests/dom.tsx` | `withServer`, `renderWithToast`, `freezeNow`, готові налаштування `CONFIGURED` |
| `tests/helpers.ts`, `tests/popupCtx.ts` | Фабрики записів (`entry`), дат і контексту popup |

UI-тести вмикають jsdom коментарем `// @vitest-environment jsdom` і працюють через Testing Library та `user-event`. Chart.js у jsdom замокано: мок викликає колбеки підказок, щоб перевірити їхній текст.

### Що покрито

| Область | Файли |
|---|---|
| Чисті функції `lib/` | `stats`, `dates`, `rules`, `alerts`, `sprints`, `quickTasks`, `badge`, `notifications`, `format`, `csv`, `settings` (+ `*.spec.test.ts` — сценарії за специфікацією) |
| API і дані | `redmine.test.ts` (помилки 401/403/404/422, мережа, розбиття записів, відкат), `data.test.ts` (кеш, TTL), `storage.test.ts` |
| Фон | `background.test.ts` — бейдж і кольори, alarms, сповіщення один раз, повідомлення, збої |
| Popup | `popup`, `logflow`, `popupScreens` — огляд, логування, мітинги, копіювання дня, undo |
| Налаштування | `options`, `optionsEdges`, `settingsPage`, `meetingsSettings` — майстер, усі поля, підключення, імпорт/експорт, шаблони |
| Дашборд | `dashboard`, `dashboardEdges`, `period` — періоди, KPI, фільтри, CSV, графіки |
| Компоненти | `components`, `componentsEdges` — Toast, стани, WeekCard |
| Крайові випадки | `libEdges.test.ts` — зокрема інваріант «сьогодні завжди відкрите для логування» для кожного дня року |

### Правила

- Тест має падати, якщо поведінка зламана. Знайдений баг виправляється в коді, а не підганяється в тесті.
- Ніяких реальних запитів: лише `fakeRedmine`.
- Час фіксується через `freezeNow` — тести не залежать від сьогоднішньої дати.
- Перед здачею: `npx tsc --noEmit`, `npm test`, `npm run build`.

### CI

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) запускається на push у `main`, на pull request і вручну. Кроки: `npm ci` → перевірка типів → тести з покриттям → збірка для Chrome і Firefox → `web-ext lint` для Firefox-збірки. Звіт покриття (`coverage`) і зібрані розширення (`chrome-mv3`, `firefox-mv3`) зберігаються як артефакти запуску на 14 днів.

### Реліз

```bash
git tag v1.2.3
git push origin v1.2.3
```

Workflow [`.github/workflows/release.yml`](.github/workflows/release.yml) бере версію з тегу (лише формат `vX.Y.Z`, бо Chrome приймає тільки цифри з крапками), підставляє її в `package.json` → `manifest.json` під час збірки (у репозиторій не комітиться), проганяє тип-чек і тести, збирає `npm run zip` і `npm run zip:firefox` і створює GitHub Release з трьома архівами (Chrome, Firefox, вихідний код для рев'ю AMO) та автоматичними нотатками. Публікація в AMO поки ручна: завантаж `*-firefox.zip` і `*-sources.zip` у Developer Hub. ID додатка (`redmine-time-stats@ffaize.github.io` у `wxt.config.ts`) після першої публікації змінювати не можна.

Публікація в Chrome Web Store (job `chrome-web-store`, API v2 через [`scripts/cws-publish.sh`](scripts/cws-publish.sh)) необов'язкова: вона пропускається, доки не задано секрети `CWS_PUBLISHER_ID`, `CWS_EXTENSION_ID`, `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN` (у середовищі `chrome-web-store` або в репозиторії). Першу версію треба завантажити в Developer Dashboard вручну — API не створює нові елементи. Змінна репозиторію `CWS_UPLOAD_ONLY=true` лише завантажує чернетку без подання на рев'ю; ручне підтвердження можна увімкнути в Settings → Environments → `chrome-web-store`.

## Структура

```
entrypoints/
  background.ts      бейдж, alarms, сповіщення
  popup/             огляд, логування, мітинги, копіювання дня
  options/           майстер, налаштування, спринти і шаблони
  dashboard/         дашборд (окрема вкладка)
components/          WeekCard, Toast, стани, базові елементи
lib/
  redmine.ts         API-клієнт і типізовані помилки
  data.ts            кеш (TTL) поверх storage.local
  stats.ts dates.ts rules.ts alerts.ts sprints.ts quickTasks.ts badge.ts notifications.ts   чисті функції
  storage.ts settings.ts csv.ts format.ts messages.ts
types/redmine.ts     DTO
tests/               Vitest
```

## Дані і приватність

- Усе зберігається лише в `storage.local` цього браузера (не синхронізується).
- Запити йдуть тільки на адресу твого Redmine із заголовком `X-Redmine-API-Key`.
- Експорт налаштувань за замовчуванням не містить API-ключа.
