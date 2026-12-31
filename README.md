<div align="center">

<img src="public/icon/128.png" width="96" height="96" alt="Redmine Time Stats">

# Redmine Time Stats

**Скільки залоговано в Redmine — одним поглядом. Залогувати — за кілька кліків.**

Розширення для Chrome і Firefox: бейдж з годинами за сьогодні, кільце дня, мітинги одним кліком, календар місяця з відпустками, таски з кнопками, нагадування і статистика.

[![CI](https://github.com/Ffaize/RedmineBrowserExtension/actions/workflows/ci.yml/badge.svg)](https://github.com/Ffaize/RedmineBrowserExtension/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Ffaize/RedmineBrowserExtension?label=release)](https://github.com/Ffaize/RedmineBrowserExtension/releases/latest)
[![License: MIT](https://img.shields.io/github/license/Ffaize/RedmineBrowserExtension)](LICENSE)
![Chrome MV3](https://img.shields.io/badge/Chrome-MV3-4285F4?logo=googlechrome&logoColor=white)
![Firefox 140+](https://img.shields.io/badge/Firefox-140%2B-FF7139?logo=firefoxbrowser&logoColor=white)
![Coverage 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)

**Українська** · [English](README.en.md)

</div>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/overview.png"><img src="docs/screenshots/uk/light/overview.png" width="280" alt="Сьогодні: кільце дня, швидке логування і тиждень"></picture>
  &nbsp;
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/calendar.png"><img src="docs/screenshots/uk/light/calendar.png" width="280" alt="Місяць: години по днях"></picture>
  &nbsp;
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/tasks.png"><img src="docs/screenshots/uk/light/tasks.png" width="280" alt="Таски: в роботі, чекає на інших, далі"></picture>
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

Popup має три вкладки: **Сьогодні**, **Таски**, **Місяць**. Рідше потрібне — за дзвіночком, меню «⋯» і на екрані дня.

### Сьогодні

- **Кільце дня** — кожен запис окремим сегментом, усередині години, поруч «Ще 3 год». Нижче — тиждень і місяць, спринт, версія, стрік.
- **Тиждень рахується чесно**: друге число в «29 / 32» — максимум, який можна було залогувати за робочі дні цього тижня в межах місяця.
- **Швидко залогувати** — мітинги одним кліком і остання задача.
- **Дні смугами** — підказка при наведенні, клік по сегменту — змінити чи видалити запис, клік по дню — екран дня. Минулі тижні згорнуті в рядок.
- **Дзвіночок** — де бракує годин і до коли ще можна дологувати. Перед закриттям місяця — банер угорі.

### Логування

- **Крок 1, «На що логуємо?»** — мітинги спринту, «Останні» (логував того дня, працював у GitLab, оновлені, нещодавні), «Закріплені й мої», «На команду», пошук за назвою чи номером.
- **Крок 2, «Скільки і що робив?»** — кнопки ±, найчастіші значення, «До норми», недавні коментарі до цієї задачі, дата й активність. Видно, скільки стане за день.
- Понад ліміт на запис — розбиває сам (6 → 4 + 2). Помилився — «Скасувати» в тості.
- Закриті дні й місяці враховано: пропонує лише дати, на які ще можна логувати.

### Мітинги

- Шаблони з темою задачі `{sprint}`, `{sprint+1}`, `{sprint-1}`, `{version}` — потрібну задачу спринту знаходить сам.
- Є години й коментар — один клік. Чогось бракує — питає лише це: години, коментар або інтервал з–до.

### Екран дня

- **Вибрати** кілька записів — перенести на іншу дату, змінити активність чи коментар, видалити; усе можна скасувати.
- **AsyncDaily** — звіт за день у буфер: статус, блокери, план (rich text і простий текст). Чернетка не губиться.
- **Скопіювати в інший день**, **Це норм** для неповного дня.

### Місяць

- Години на кожному дні й скільки бракує; можна вибрати кілька днів або діапазон, гортати наперед.
- **Відсутності** — відпустка, лікарняний, відгул, свято: цілий день, до / після обіду чи години. Норма зменшується одразу всюди.
- **Логування наперед** — з майбутнього дня.
- **Зарплата (опційно)** — оцінка за місяць, прогноз, аванс і відпускні за курсом НБУ. Суми сховані, поки не натиснеш «око».

### Таски

- Групи за тим, на кому м’яч: **В роботі**, **Чекає на інших**, **Далі**; закріплені — вгорі, задачі на команду — окремо.
- **Одна головна кнопка** за статусом («Взяти в роботу», «На код-рев’ю» або своя), решта — за «⋯». Перехід звіряється з воркфлоу Redmine.
- Батьки над назвою, дочірні й пов’язані задачі, блокери червоним, позначка «N днів тихо», «Взяти на себе» для чужих, фільтри за трекером, статусом і версією.
- **Граф задач** у вкладці — проєкти, епіки з прогресом, режим «Що мене блокує», експорт у PNG.
- **GitLab (опційно)** — задачі, над якими працював сьогодні, нові й невирішені коментарі в MR, посилання на MR у кнопках.

### Поза popup

- **Бейдж на іконці** — години за сьогодні або залишок, колір від червоного до зеленого.
- **Нагадування** — вранці (вчора не добрано), ввечері (сьогодні менше норми), останній день, закриття місяця.
- **Сповіщення про таски** — нова на тобі, хтось змінив статус чи написав коментар, блокер закрито. Лише в робочий час, кожне вимикається.
- **Сторінка задачі в Redmine** — кнопки тасок і «Залогувати час» прямо там.
- **Статистика** — тиждень / спринт / версія / місяць / свій період: кільце, середнє за день, графік по днях, проєкти, активності, топ задач, таблиця записів, фільтр проєктів, CSV.

### Налаштування

- Вісім розділів, пошук по всіх налаштуваннях, автозбереження і «Скасувати зміну».
- Поруч одразу видно результат: які дні зараз відкриті, який спринт, яку задачу знайде шаблон.
- Світла, темна або системна тема; українська й англійська; експорт та імпорт у JSON.

## Скріншоти

| Сьогодні | На що логуємо? | Скільки і що робив? |
|:---:|:---:|:---:|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/overview.png"><img src="docs/screenshots/uk/light/overview.png" width="260" alt="Сьогодні"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/log-pick.png"><img src="docs/screenshots/uk/light/log-pick.png" width="260" alt="На що логуємо?"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/log-details.png"><img src="docs/screenshots/uk/light/log-details.png" width="260" alt="Скільки і що робив?"></picture> |
| **Мітинги** | **Таски** | **Місяць** |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/meetings.png"><img src="docs/screenshots/uk/light/meetings.png" width="260" alt="Мітинги"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/tasks.png"><img src="docs/screenshots/uk/light/tasks.png" width="260" alt="Таски"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/calendar.png"><img src="docs/screenshots/uk/light/calendar.png" width="260" alt="Місяць"></picture> |

**Екран дня**

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/day.png"><img src="docs/screenshots/uk/light/day.png" width="280" alt="Екран дня"></picture>

**Статистика**

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/dashboard.png"><img src="docs/screenshots/uk/light/dashboard.png" alt="Статистика"></picture>

**Граф задач**

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/graph.png"><img src="docs/screenshots/uk/light/graph.png" alt="Граф задач"></picture>

**Налаштування**

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/settings.png"><img src="docs/screenshots/uk/light/settings.png" alt="Налаштування"></picture>

**Мітинги і спринти**

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/settings-meetings.png"><img src="docs/screenshots/uk/light/settings-meetings.png" alt="Мітинги і спринти"></picture>

**Кнопки тасок**

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uk/dark/settings-tasks.png"><img src="docs/screenshots/uk/light/settings-tasks.png" alt="Кнопки тасок"></picture>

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

**GitLab (опційно):** Налаштування → «Redmine і GitLab» → адреса GitLab і токен з правом `read_api`. Дозвіл на сайт GitLab браузер теж запитає.

Ліміти логування Redmine через API не повертає, тому вони задаються в «Налаштування → Робочий день» (максимум на запис, скільки днів назад, закриття місяця).

Далі варто заглянути в «Мітинги і спринти» (номер і дата початку спринту, шаблони) та «Кнопки тасок». Кнопки «Зберегти» немає — усе зберігається саме.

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

Стек: [WXT](https://wxt.dev) · React 19 · TypeScript (strict) · Tailwind CSS 4 · Vitest.

| Команда | Що робить |
|---|---|
| `npm run dev` | Chrome з розширенням і hot reload |
| `npm run dev:firefox` | Те саме у Firefox |
| `npm run build` / `npm run build:firefox` | Збірка в `.output/chrome-mv3` / `.output/firefox-mv3` |
| `npm run zip` / `npm run zip:firefox` | Архіви для публікації (Firefox — ще й `*-sources.zip`) |
| `npm run compile` | Перевірка типів (`tsc --noEmit`) |
| `npm test` | Усі тести Vitest |
| `npm run test:coverage` | Покриття, звіт у `coverage/index.html` |
| `npm run demo` | Demo-режим: popup, налаштування, статистика й граф у звичайній вкладці на вигаданих даних — [localhost:5199/scripts/demo/popup.html](http://localhost:5199/scripts/demo/popup.html) |
| `npm run screenshots` | Перезняти скріншоти в `docs/screenshots/` (headless Chrome або Edge; свій шлях — `CHROME_PATH`) |
| `npm run icons` | Перегенерувати іконки в `public/icon` |

**Тести.** Покриття — 100% (statements, branches, functions, lines). Тести перевіряють поведінку: що бачить користувач і що йде в Redmine та `storage.local`. Реальних запитів немає — фейковий Redmine (`tests/fakeRedmine.ts`) і фейковий `browser` (`tests/fakeBrowser.ts`).

**CI** ([`ci.yml`](.github/workflows/ci.yml)) — на push у `main` і на pull request: типи → тести з покриттям → збірка для Chrome і Firefox → `web-ext lint`.

**Demo-режим** (`scripts/demo/`) підміняє `wxt/browser` на in-memory фейк і `fetch` — на вигаданий Redmine за адресою `https://redmine.example.com`. Параметри адреси: `lang=uk|en`, `theme=light|dark`, `intent=pick|meetings|details`, `tab=tasks`. Інші сторінки — `options.html`, `dashboard.html`, `graph.html`.

Структура:

```
entrypoints/
  background.ts       бейдж, alarms, сповіщення, гарячі клавіші
  popup/              сьогодні, таски, місяць, логування, мітинги, екран дня
  options/            майстер і налаштування: 8 розділів, автозбереження, пошук
  dashboard/          статистика (окрема вкладка)
  graph/              граф задач (окрема вкладка)
  redmine.content.ts  кнопки екшенів і «Залогувати» на сторінці задачі
components/           спільні UI-компоненти (кільце, картка тижня, бейджі)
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
