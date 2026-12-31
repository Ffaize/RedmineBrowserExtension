<div align="center">

<img src="public/icon/128.png" width="96" height="96" alt="Redmine Time Stats">

# Redmine Time Stats

**Скільки залоговано в Redmine — одним поглядом. Залогувати — за кілька кліків.**

Розширення для Chrome і Firefox: бейдж з годинами за сьогодні, місяць по тижнях, нагадування, мітинги одним кліком, масове редагування записів, таски з екшенами і дашборд.

[![CI](https://github.com/Ffaize/RedmineBrowserExtension/actions/workflows/ci.yml/badge.svg)](https://github.com/Ffaize/RedmineBrowserExtension/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Ffaize/RedmineBrowserExtension?label=release)](https://github.com/Ffaize/RedmineBrowserExtension/releases/latest)
[![License: MIT](https://img.shields.io/github/license/Ffaize/RedmineBrowserExtension)](LICENSE)
![Chrome MV3](https://img.shields.io/badge/Chrome-MV3-4285F4?logo=googlechrome&logoColor=white)
![Firefox 140+](https://img.shields.io/badge/Firefox-140%2B-FF7139?logo=firefoxbrowser&logoColor=white)
![Coverage 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)

**Українська** · [English](README.en.md)

</div>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/overview.png">
    <img src="docs/screenshots/uk/light/overview.png" width="280" alt="Огляд: сьогодні і місяць по тижнях">
  </picture>
  &nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/day.png">
    <img src="docs/screenshots/uk/light/day.png" width="280" alt="Екран дня: галочки і масові дії">
  </picture>
  &nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/log-pick.png">
    <img src="docs/screenshots/uk/light/log-pick.png" width="280" alt="На що логуємо?">
  </picture>
</p>

> Скріншоти зняті в demo-режимі на вигаданих даних (`npm run screenshots`). Тема на картинках підлаштовується під тему GitHub.

## Зміст

- [Можливості](#можливості)
- [Скріншоти](#скріншоти)
- [Встановлення](#встановлення)
- [Перше налаштування](#перше-налаштування)
- [Гарячі клавіші](#гарячі-клавіші)
- [Приватність](#приватність)
- [Якщо щось не так](#якщо-щось-не-так)
- [Розробка](#розробка)
- [Реліз](#реліз)
- [Ліцензія](#ліцензія)

## Можливості

- ⏱️ **Огляд** — скільки залоговано сьогодні, місяць по тижнях (смуги із записами, підказки при наведенні), спринт і версія, стрік 🔥.
- 🏷️ **Бейдж** на іконці — години за сьогодні або залишок; колір від червоного до зеленого за часткою норми.
- ➕ **Логування за 2 кроки** — «На що логуємо?» (закріплені → логував у цей день → на мені → на команду → активність, пошук за назвою чи номером) і «Скільки і що робив?». Понад ліміт на запис — автоматичне розбиття (6 → 4 + 2). «Скасувати» в тості.
- 📅 **Екран дня** — клік по дню: записи з галочками; масово перенести на іншу дату, змінити активність чи коментар, видалити (з «Скасувати»).
- 🗓️ **Календар** — години по днях місяця; відпустки, лікарняні й відгули наперед, відсутність до / після обіду чи на конкретні години — норма дня зменшується одразу.
- 👥 **Мітинги** — шаблони з темою задачі `{sprint}`, `{sprint+1}`, `{sprint-1}`, `{version}`; є години й коментар — один клік.
- ✅ **Таски** — відкриті задачі на мені, згруповані за проєктом; екшени («Взяти в роботу», «На код-рев’ю», свої) з перевіркою воркфлоу Redmine.
- 🌳 **Дерево і граф задач** — трекер, батьки й дочірні, пов’язані задачі; граф у вкладці по проєктах з прогресом епіків, режимом «Що мене блокує» і експортом у PNG; «Взяти на себе» для чужих задач, фільтри, позначка залежаних.
- 🦊 **GitLab (опційно)** — задачі, над якими працював сьогодні, коментарі в MR, посилання на MR в екшенах.
- 📋 **AsyncDaily** — звіт за день у буфер (rich text + простий текст).
- 🔔 **Нагадування** — вранці (вчора не добрано), ввечері (сьогодні менше норми), перед закриттям місяця; «Це норм» для неповних днів.
- 📨 **Сповіщення про таски** — нова таска на тобі, хтось змінив статус чи написав коментар, блокер закрито; лише в робочий час, кожне вимикається.
- 📊 **Дашборд** — тиждень / спринт / версія / місяць / діапазон, KPI, графік з нормою, календар, проєкти й активності, топ задач, CSV.
- 🔗 **Кнопки на сторінці задачі в Redmine**: екшени тасок і «Залогувати» — іконками, не виходячи з Redmine.
- 🌗 Світла й темна тема, 🇺🇦 українська / 🇬🇧 англійська.

## Скріншоти

| Огляд | Екран дня | На що логуємо? |
|:---:|:---:|:---:|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/overview.png"><img src="docs/screenshots/uk/light/overview.png" width="260" alt="Огляд"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/day.png"><img src="docs/screenshots/uk/light/day.png" width="260" alt="Екран дня"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/log-pick.png"><img src="docs/screenshots/uk/light/log-pick.png" width="260" alt="На що логуємо?"></picture> |
| **Скільки і що робив?** | **Таски** | **Мітинги** |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/log-details.png"><img src="docs/screenshots/uk/light/log-details.png" width="260" alt="Скільки і що робив?"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/tasks.png"><img src="docs/screenshots/uk/light/tasks.png" width="260" alt="Таски"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/meetings.png"><img src="docs/screenshots/uk/light/meetings.png" width="260" alt="Мітинги"></picture> |
| **Календар** | | |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/calendar.png"><img src="docs/screenshots/uk/light/calendar.png" width="260" alt="Календар"></picture> | | |

**Дашборд**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/dashboard.png">
  <img src="docs/screenshots/uk/light/dashboard.png" alt="Дашборд">
</picture>

**Граф задач**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/graph.png">
  <img src="docs/screenshots/uk/light/graph.png" alt="Граф задач">
</picture>

**Налаштування**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/settings.png">
  <img src="docs/screenshots/uk/light/settings.png" width="720" alt="Налаштування">
</picture>

## Встановлення

### З GitHub Releases

На сторінці [останнього релізу](https://github.com/Ffaize/RedmineBrowserExtension/releases/latest) є три архіви:

| Файл | Для чого |
|---|---|
| `redmine-time-stats-X.Y.Z-chrome.zip` | Chrome, Edge, Brave та інші Chromium |
| `redmine-time-stats-X.Y.Z-firefox.zip` | Firefox 140+ |
| `redmine-time-stats-X.Y.Z-sources.zip` | Вихідний код (для рев’ю AMO) |

**Chrome / Edge**

1. Розпакуй `*-chrome.zip` у постійну папку (її не можна видаляти після встановлення).
2. Відкрий `chrome://extensions` (Edge — `edge://extensions`).
3. Увімкни **Режим розробника** (Developer mode).
4. **Завантажити розпаковане розширення** (Load unpacked) → обери розпаковану папку.

**Firefox**

- Тимчасово: `about:debugging#/runtime/this-firefox` → **Тимчасово завантажити додаток** → обери `*-firefox.zip` (або `manifest.json` з розпакованої папки). Додаток зникне після перезапуску Firefox.
- Постійно: архів треба підписати через [addons.mozilla.org](https://addons.mozilla.org/developers/) (можна як unlisted).

### Збірка з вихідників

Потрібен Node.js 24.

```powershell
npm ci
```

```powershell
npm run build
```

```powershell
npm run build:firefox
```

Результат — `.output/chrome-mv3` і `.output/firefox-mv3`; встановлюються так само, як папки з релізу.

## Перше налаштування

Після встановлення відкриється майстер:

1. **Адреса Redmine** і **API-ключ** → «Підключено як …». Браузер попросить дозвіл на доступ саме до сайту твого Redmine — без нього налаштування не збережуться.
2. **Робочий графік** — норма годин, робочі дні.
3. **Нагадування** — вранці і ввечері.

**Де взяти API-ключ:** Redmine → **My account** → праворуч **API access key** → **Show**. Якщо блоку з ключем немає — REST API вимкнено; адміністратор вмикає його в **Administration → Settings → API → Enable REST web service**.

**GitLab (опційно):** Налаштування → «Таски й екшени» → адреса GitLab і токен з правом `read_api`. Дозвіл на сайт GitLab браузер теж запитає.

Ліміти логування Redmine через API не повертає, тому вони задаються в «Розширені → Правила логування» (максимум на запис, скільки днів назад, закриття місяця).

## Гарячі клавіші

| Клавіші | Дія |
|---|---|
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>R</kbd> | Відкрити popup |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> | Залогувати час («На що логуємо?») |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>M</kbd> | Мітинги |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd> | AsyncDaily за попередній робочий день |

Змінити: `chrome://extensions/shortcuts` або у Firefox `about:addons` → ⚙️ → керування скороченнями.

## Приватність

- Усе зберігається лише в `browser.storage.local` цього браузера — без синхронізації і без серверів розробника.
- Запити йдуть тільки на адреси **твого** Redmine (заголовок `X-Redmine-API-Key`) і, якщо налаштовано, **твого** GitLab. Якщо ввімкнено розрахунок зарплати — ще й на `bank.gov.ua` по курс долара: у запиті лише дата.
- Доступ до сайтів — через `optional_host_permissions`: браузер питає дозвіл лише на ті адреси, які ти вказав.
- Жодної аналітики й телеметрії (`data_collection_permissions: none` для Firefox).
- Експорт налаштувань за замовчуванням без API-ключа і токена GitLab; ставка й оклад не експортуються ніколи.

## Якщо щось не так

| Повідомлення | Що робити |
|---|---|
| Невірний API-ключ (401) | Перевір ключ у налаштуваннях |
| Немає доступу або REST API вимкнено (403) | Попроси адміністратора увімкнути REST API |
| Не знайдено (404) | Перевір адресу Redmine |
| Немає з’єднання | Інтернет / VPN / адреса |
| Помилка від Redmine при збереженні (422) | Показується текст Redmine (закрита дата, обов’язкова активність тощо) |

Firefox: якщо відкликати дозвіл на сайт в `about:addons` → «Дозволи», підключи сайт у налаштуваннях ще раз.

## Розробка

Стек: [WXT](https://wxt.dev) · React 19 · TypeScript (strict) · Tailwind CSS 4 · Chart.js · Vitest.

| Команда | Що робить |
|---|---|
| `npm run dev` | Chrome з розширенням і hot reload |
| `npm run dev:firefox` | Те саме у Firefox |
| `npm run build` / `npm run build:firefox` | Збірка в `.output/chrome-mv3` / `.output/firefox-mv3` |
| `npm run zip` / `npm run zip:firefox` | Архіви для публікації (Firefox — ще й `*-sources.zip`) |
| `npm run compile` | Перевірка типів (`tsc --noEmit`) |
| `npm test` | Усі тести Vitest |
| `npm run test:coverage` | Покриття, звіт у `coverage/index.html` |
| `npm run demo` | Demo-режим: popup, налаштування й дашборд у звичайній вкладці на вигаданих даних — [localhost:5199/scripts/demo/popup.html](http://localhost:5199/scripts/demo/popup.html) |
| `npm run screenshots` | Перезняти скріншоти в `docs/screenshots/` (headless Chrome або Edge; свій шлях — `CHROME_PATH`) |
| `npm run icons` | Перегенерувати іконки в `public/icon` |

**Тести.** Покриття — 100% (statements, branches, functions, lines). Тести перевіряють поведінку: що бачить користувач і що йде в Redmine та `storage.local`. Реальних запитів немає — фейковий Redmine (`tests/fakeRedmine.ts`) і фейковий `browser` (`tests/fakeBrowser.ts`).

**CI** ([`ci.yml`](.github/workflows/ci.yml)) — на push у `main` і на pull request: типи → тести з покриттям → збірка для Chrome і Firefox → `web-ext lint`.

**Demo-режим** (`scripts/demo/`) підміняє `wxt/browser` на in-memory фейк і `fetch` — на вигаданий Redmine за адресою `https://redmine.example.com`. Параметри адреси: `lang=uk|en`, `theme=light|dark`, `intent=pick|meetings|details`, `tab=tasks`.

Структура:

```
entrypoints/
  background.ts       бейдж, alarms, сповіщення, гарячі клавіші
  popup/              огляд, екран дня, логування, мітинги, таски
  options/            майстер, налаштування, шаблони мітингів, екшени тасок
  dashboard/          дашборд (окрема вкладка)
  graph/              граф задач (окрема вкладка)
  redmine.content.ts  кнопки екшенів і «Залогувати» на сторінці задачі
components/           спільні UI-компоненти
lib/                  API-клієнти, кеш, чисті функції (дати, правила, статистика, спринти)
tests/                Vitest
scripts/demo/         demo-режим і скріншоти
```

Повна продуктова специфікація — [`SPEC.md`](SPEC.md), нотатки для розробки — [`CLAUDE.md`](CLAUDE.md).

## Реліз

```powershell
git tag v1.2.3
```

```powershell
git push origin v1.2.3
```

Тег `v*` запускає [`release.yml`](.github/workflows/release.yml): версія береться з тегу (лише `vX.Y.Z`), підставляється в маніфест під час збірки, проходять типи й тести, збираються архіви для Chrome і Firefox і створюється GitHub Release з автоматичними нотатками.

Публікація в Chrome Web Store (job `chrome-web-store`, [`scripts/cws-publish.sh`](scripts/cws-publish.sh)) вмикається секретами `CWS_PUBLISHER_ID`, `CWS_EXTENSION_ID`, `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN`; без них пропускається. Публікація в AMO поки ручна.

## Ліцензія

[MIT](LICENSE) © Ffaize
