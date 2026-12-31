<div align="center">

<img src="public/icon/128.png" width="96" height="96" alt="Redmine Time Stats">

# Redmine Time Stats

**See your logged Redmine time at a glance. Log more in a couple of clicks.**

A Chrome and Firefox extension: today's hours on the toolbar badge, a day ring, one-click meetings, a month calendar with absences, tasks with buttons, reminders and statistics.

[![CI](https://github.com/Ffaize/RedmineBrowserExtension/actions/workflows/ci.yml/badge.svg)](https://github.com/Ffaize/RedmineBrowserExtension/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Ffaize/RedmineBrowserExtension?label=release)](https://github.com/Ffaize/RedmineBrowserExtension/releases/latest)
[![License: MIT](https://img.shields.io/github/license/Ffaize/RedmineBrowserExtension)](LICENSE)
![Chrome MV3](https://img.shields.io/badge/Chrome-MV3-4285F4?logo=googlechrome&logoColor=white)
![Firefox 140+](https://img.shields.io/badge/Firefox-140%2B-FF7139?logo=firefoxbrowser&logoColor=white)
![Coverage 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)

[Українська](README.md) · **English**

</div>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/overview.png"><img src="docs/screenshots/en/light/overview.png" width="280" alt="Today: day ring, quick log and the week"></picture>
  &nbsp;
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/calendar.png"><img src="docs/screenshots/en/light/calendar.png" width="280" alt="Month: hours by day"></picture>
  &nbsp;
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/tasks.png"><img src="docs/screenshots/en/light/tasks.png" width="280" alt="Tasks: in progress, waiting for others, next"></picture>
</p>

> Screenshots are taken in demo mode with made-up data (`npm run screenshots`). They follow your GitHub light/dark theme.

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Installation](#installation)
- [First-time setup](#first-time-setup)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Privacy](#privacy)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [Releasing](#releasing)
- [License](#license)

## Features

The popup has three tabs: **Today**, **Tasks** and **Month**. Things you need less often live behind the bell, in the “⋯” menu and on the day screen.

### Today

- **Day ring** — each entry is its own segment, with the hours inside and “3 h left” next to it. Below: week and month, sprint, version, streak.
- **An honest week total**: the second number in “29 / 32” is the most you could have logged on that week's workdays within the month.
- **Quick log** — one-click meetings and your latest issue.
- **Days as bars** — tooltips on hover; click a segment to edit or delete the entry, click a day to open the day screen. Past weeks are folded into a single line.
- **Bell** — where hours are missing and until when you can still add them. Before the month closes there is also a banner on top.

### Logging

- **Step 1, “What are we logging to?”** — sprint meetings, recent issues (logged that day, worked on in GitLab, updated, earlier ones), pinned and mine, team issues, search by subject or number.
- **Step 2, “How long and what did you do?”** — ± buttons, your most common values, “To target”, recent comments on this issue, date and activity. You see what the day total becomes.
- Hours above the per-entry limit are split automatically (6 → 4 + 2). Made a mistake? Undo from the toast.
- Closed days and months are respected: only dates that still accept time are offered.

### Meetings

- Templates whose issue subject uses `{sprint}`, `{sprint+1}`, `{sprint-1}`, `{version}` — the right sprint issue is found for you.
- With hours and comment set it's a single click. If something is missing, only that is asked: hours, comment or a from–to interval.

### Day screen

- **Select** several entries to move them to another date, change activity or comment, or delete them; everything can be undone.
- **AsyncDaily** — a day report copied to the clipboard: status, blockers, plan (rich and plain text). The draft is kept.
- **Copy to another day**, **It's fine** for a partial day.

### Month

- Hours on every day and how many are missing; select several days or a range, browse ahead.
- **Absences** — vacation, sick leave, day off, holiday: a full day, before / after lunch or specific hours. The norm shrinks everywhere at once.
- **Logging ahead** — from a future day.
- **Salary (optional)** — a monthly estimate, forecast, advance and vacation pay at the National Bank of Ukraine rate. Amounts stay hidden until you press the eye.

### Tasks

- Grouped by who has the ball: **In progress**, **Waiting for others**, **Next**; pinned issues on top, team issues separately.
- **One main button** based on the status (start work, send to code review or your own), the rest behind “⋯”. Transitions are checked against the Redmine workflow.
- Parents above the title, subtasks and related issues, blockers in red, a “quiet for N days” badge, “Assign to me” for issues that aren't yours, filters by tracker, status and version.
- **Issue graph** in a tab — projects, epics with progress, a “What blocks me” mode, PNG export.
- **GitLab (optional)** — issues you worked on today, new and unresolved MR comments, MR links in buttons.

### Outside the popup

- **Toolbar badge** — today's hours or what's left, from red to green.
- **Reminders** — morning (yesterday was short), evening (today is below the norm), last day to log, month closing.
- **Task notifications** — a new issue on you, a status or comment by someone else, a blocker closed. Only in working hours, each can be turned off.
- **Redmine issue page** — task buttons and “Log time” right there.
- **Statistics** — week / sprint / version / month / custom period: ring, daily average, hours by day, projects, activities, top issues, entries table, project filter, CSV.

### Settings

- Eight sections, search across all settings, autosave and “Undo change”.
- You see the result right away: which days are open now, the current sprint, the issue a template will find.
- Light, dark or system theme; English and Ukrainian; JSON export and import.

## Screenshots

| Today | What are we logging to? | How long and what did you do? |
|:---:|:---:|:---:|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/overview.png"><img src="docs/screenshots/en/light/overview.png" width="260" alt="Today"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/log-pick.png"><img src="docs/screenshots/en/light/log-pick.png" width="260" alt="What are we logging to?"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/log-details.png"><img src="docs/screenshots/en/light/log-details.png" width="260" alt="How long and what did you do?"></picture> |
| **Meetings** | **Tasks** | **Month** |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/meetings.png"><img src="docs/screenshots/en/light/meetings.png" width="260" alt="Meetings"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/tasks.png"><img src="docs/screenshots/en/light/tasks.png" width="260" alt="Tasks"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/calendar.png"><img src="docs/screenshots/en/light/calendar.png" width="260" alt="Month"></picture> |

**Day screen**

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/day.png"><img src="docs/screenshots/en/light/day.png" width="280" alt="Day screen"></picture>

**Statistics**

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/dashboard.png"><img src="docs/screenshots/en/light/dashboard.png" alt="Statistics"></picture>

**Issue graph**

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/graph.png"><img src="docs/screenshots/en/light/graph.png" alt="Issue graph"></picture>

**Settings**

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/settings.png"><img src="docs/screenshots/en/light/settings.png" alt="Settings"></picture>

**Meetings and sprints**

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/settings-meetings.png"><img src="docs/screenshots/en/light/settings-meetings.png" alt="Meetings and sprints"></picture>

**Task buttons**

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/settings-tasks.png"><img src="docs/screenshots/en/light/settings-tasks.png" alt="Task buttons"></picture>

## Installation

### From GitHub Releases

The [latest release](https://github.com/Ffaize/RedmineBrowserExtension/releases/latest) has three archives:

| File | For |
|---|---|
| `redmine-time-stats-X.Y.Z-chrome.zip` | Chrome, Edge, Brave and other Chromium browsers |
| `redmine-time-stats-X.Y.Z-firefox.zip` | Firefox 140+ |
| `redmine-time-stats-X.Y.Z-sources.zip` | Source code (for AMO review) |

**Chrome / Edge**

1. Unzip `*-chrome.zip` into a permanent folder (don't delete it after installing).
2. Open `chrome://extensions` (Edge: `edge://extensions`).
3. Turn on **Developer mode**.
4. **Load unpacked** → pick the unzipped folder.

**Firefox**

- Temporarily: `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → pick `*-firefox.zip` (or `manifest.json` from the unzipped folder). It's removed when Firefox restarts.
- Permanently: the archive has to be signed via [addons.mozilla.org](https://addons.mozilla.org/developers/) (unlisted works).

### Build from source

Requires Node.js 24.

```powershell
npm ci
```

```powershell
npm run build
```

```powershell
npm run build:firefox
```

Output goes to `.output/chrome-mv3` and `.output/firefox-mv3`; install them the same way as the release folders.

## First-time setup

A setup wizard opens after installation:

1. **Redmine URL** and **API key** → "Connected as …". The browser asks for access to your Redmine site only — settings can't be saved without it.
2. **Work schedule** — daily norm, workdays.
3. **Reminders** — morning and evening.

**Where to find the API key:** Redmine → **My account** → **API access key** on the right → **Show**. No such block means the REST API is off; an admin turns it on in **Administration → Settings → API → Enable REST web service**.

**GitLab (optional):** Settings → "Redmine and GitLab" → GitLab URL and a token with the `read_api` scope. The browser asks for access to the GitLab site too.

Redmine doesn't expose logging limits via the API, so they're set in "Settings → Workday" (max hours per entry, how many days back, month closing).

Next, have a look at "Meetings and sprints" (sprint number and start date, templates) and "Task buttons". There is no Save button: everything saves itself.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>R</kbd> | Open the popup |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> | Log time ("What are we logging to?") |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>M</kbd> | Meetings |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd> | AsyncDaily for the previous workday |

Change them at `chrome://extensions/shortcuts`, or in Firefox via `about:addons` → ⚙️ → Manage Extension Shortcuts.

## Privacy

- Everything is stored only in this browser's `browser.storage.local` — no sync, no developer servers.
- Requests go only to **your** Redmine (with the `X-Redmine-API-Key` header) and, if configured, **your** GitLab. With the salary estimate on, also to `bank.gov.ua` for the dollar rate: the request holds only a date.
- Site access uses `optional_host_permissions`: the browser asks only for the addresses you enter.
- No analytics or telemetry (`data_collection_permissions: none` on Firefox).
- Settings export leaves out the API key and GitLab token by default; the hourly rate and base salary are never exported.

## Troubleshooting

| Message | What to do |
|---|---|
| Invalid API key (401) | Check the key in settings |
| No access or REST API disabled (403) | Ask an admin to enable the REST API |
| Not found (404) | Check the Redmine URL |
| No connection | Internet / VPN / URL |
| Redmine error on save (422) | Redmine's own message is shown (closed date, required activity, etc.) |

Firefox: if you revoke site access in `about:addons` → "Permissions", connect the site again in settings.

## Development

Stack: [WXT](https://wxt.dev) · React 19 · TypeScript (strict) · Tailwind CSS 4 · Vitest.

| Command | What it does |
|---|---|
| `npm run dev` | Chrome with the extension and hot reload |
| `npm run dev:firefox` | Same in Firefox |
| `npm run build` / `npm run build:firefox` | Build into `.output/chrome-mv3` / `.output/firefox-mv3` |
| `npm run zip` / `npm run zip:firefox` | Archives for publishing (Firefox also gets `*-sources.zip`) |
| `npm run compile` | Type check (`tsc --noEmit`) |
| `npm test` | All Vitest tests |
| `npm run test:coverage` | Coverage, report in `coverage/index.html` |
| `npm run demo` | Demo mode: popup, settings, statistics and graph in a regular tab with made-up data — [localhost:5199/scripts/demo/popup.html](http://localhost:5199/scripts/demo/popup.html) |
| `npm run screenshots` | Retake the screenshots in `docs/screenshots/` (headless Chrome or Edge; custom path via `CHROME_PATH`) |
| `npm run icons` | Regenerate icons in `public/icon` |

**Tests.** Coverage is 100% (statements, branches, functions, lines). Tests check behavior: what the user sees and what goes to Redmine and `storage.local`. No real requests — a fake Redmine (`tests/fakeRedmine.ts`) and a fake `browser` (`tests/fakeBrowser.ts`).

**CI** ([`ci.yml`](.github/workflows/ci.yml)) runs on pushes to `main` and on pull requests: types → tests with coverage → Chrome and Firefox builds → `web-ext lint`.

**Demo mode** (`scripts/demo/`) swaps `wxt/browser` for an in-memory fake and `fetch` for a made-up Redmine at `https://redmine.example.com`. URL parameters: `lang=uk|en`, `theme=light|dark`, `intent=pick|meetings|details`, `tab=tasks`. Other pages: `options.html`, `dashboard.html`, `graph.html`.

Layout:

```
entrypoints/
  background.ts       badge, alarms, notifications, shortcuts
  popup/              today, tasks, month, logging, meetings, day screen
  options/            wizard and settings: 8 sections, autosave, search
  dashboard/          statistics (separate tab)
  graph/              issue graph (separate tab)
  redmine.content.ts  task action and "Log time" buttons on the issue page
components/           shared UI components (ring, week card, badges)
lib/                  API clients, cache, pure functions (dates, rules, stats, sprints)
tests/                Vitest
scripts/demo/         demo mode and screenshots
```

The full product spec (in Ukrainian) is [`SPEC.md`](SPEC.md); development notes are in [`CLAUDE.md`](CLAUDE.md).

## Releasing

```powershell
git tag v1.2.3
```

```powershell
git push origin v1.2.3
```

A `v*` tag runs [`release.yml`](.github/workflows/release.yml): the version comes from the tag (only `vX.Y.Z`) and goes into the manifest at build time, types and tests run, Chrome and Firefox archives are built, and a GitHub Release with generated notes is created.

Publishing to the Chrome Web Store (job `chrome-web-store`, [`scripts/cws-publish.sh`](scripts/cws-publish.sh)) is enabled by the secrets `CWS_PUBLISHER_ID`, `CWS_EXTENSION_ID`, `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN`; without them it's skipped. Publishing to AMO is manual for now.

## License

[MIT](LICENSE) © Ffaize
