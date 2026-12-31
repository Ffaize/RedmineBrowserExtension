<div align="center">

<img src="public/icon/128.png" width="96" height="96" alt="Redmine Time Stats">

# Redmine Time Stats

**See your logged Redmine time at a glance. Log more in a couple of clicks.**

A Chrome and Firefox extension: today's hours on the toolbar badge, the month by weeks, reminders, one-click meetings, bulk editing of time entries, tasks with actions, and a dashboard.

[![CI](https://github.com/Ffaize/RedmineBrowserExtension/actions/workflows/ci.yml/badge.svg)](https://github.com/Ffaize/RedmineBrowserExtension/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Ffaize/RedmineBrowserExtension?label=release)](https://github.com/Ffaize/RedmineBrowserExtension/releases/latest)
[![License: MIT](https://img.shields.io/github/license/Ffaize/RedmineBrowserExtension)](LICENSE)
![Chrome MV3](https://img.shields.io/badge/Chrome-MV3-4285F4?logo=googlechrome&logoColor=white)
![Firefox 140+](https://img.shields.io/badge/Firefox-140%2B-FF7139?logo=firefoxbrowser&logoColor=white)
![Coverage 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)

[Українська](README.md) · **English**

</div>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/overview.png">
    <img src="docs/screenshots/en/light/overview.png" width="280" alt="Overview: today and the month by weeks">
  </picture>
  &nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/day.png">
    <img src="docs/screenshots/en/light/day.png" width="280" alt="Day screen: checkboxes and bulk actions">
  </picture>
  &nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/log-pick.png">
    <img src="docs/screenshots/en/light/log-pick.png" width="280" alt="What are we logging to?">
  </picture>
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

- ⏱️ **Overview** — hours logged today, the month by weeks (bars made of entries, tooltips on hover), current sprint and version, streak 🔥.
- 🏷️ **Toolbar badge** — today's hours or what's left; the color goes from red to green as you approach the daily norm.
- ➕ **Two-step logging** — "What are we logging to?" (pinned → logged that day → assigned to me → team → activity; search by subject or number) and "How long and what did you do?". Hours above the per-entry limit are split automatically (6 → 4 + 2). Undo from the toast.
- 📅 **Day screen** — click a day: entries with checkboxes; move several to another date, change activity or comment, delete (with Undo).
- 🗓️ **Calendar** — hours for every day of the month; vacations, sick leave and days off in advance, absences before / after lunch or for specific hours — the day norm shrinks right away.
- 👥 **Meetings** — templates whose issue subject uses `{sprint}`, `{sprint+1}`, `{sprint-1}`, `{version}`; with hours and comment set it's a single click.
- ✅ **Tasks** — open issues assigned to me, grouped by project; actions (take into work, send to code review, your own) checked against the Redmine workflow.
- 🌳 **Issue tree and graph** — tracker, parents and subtasks, related issues; a graph by project in a tab with epic progress, a “What blocks me” mode and PNG export; “Assign to me” for issues that are not yours, filters, a badge on stale issues.
- 🦊 **GitLab (optional)** — issues you worked on today, MR comments, MR links in actions.
- 📋 **AsyncDaily** — a day report copied to the clipboard (rich text + plain text).
- 🔔 **Reminders** — morning (yesterday was short), evening (today is below the norm), before the month closes; "It's fine" for partial days.
- 📨 **Task notifications** — a new issue assigned to you, a status changed or a comment added by someone else, a blocker closed; only in working hours, each can be turned off.
- 📊 **Dashboard** — week / sprint / version / month / range, KPIs, hours chart with the norm, calendar, projects and activities, top issues, CSV.
- 🔗 **Buttons on the Redmine issue page**: task actions and "Log time" as icons, without leaving Redmine.
- 🌗 Light and dark theme, 🇬🇧 English / 🇺🇦 Ukrainian.

## Screenshots

| Overview | Day screen | What are we logging to? |
|:---:|:---:|:---:|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/overview.png"><img src="docs/screenshots/en/light/overview.png" width="260" alt="Overview"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/day.png"><img src="docs/screenshots/en/light/day.png" width="260" alt="Day screen"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/log-pick.png"><img src="docs/screenshots/en/light/log-pick.png" width="260" alt="What are we logging to?"></picture> |
| **How long and what did you do?** | **Tasks** | **Meetings** |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/log-details.png"><img src="docs/screenshots/en/light/log-details.png" width="260" alt="How long and what did you do?"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/tasks.png"><img src="docs/screenshots/en/light/tasks.png" width="260" alt="Tasks"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/meetings.png"><img src="docs/screenshots/en/light/meetings.png" width="260" alt="Meetings"></picture> |
| **Calendar** | | |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/calendar.png"><img src="docs/screenshots/en/light/calendar.png" width="260" alt="Calendar"></picture> | | |

**Dashboard**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/dashboard.png">
  <img src="docs/screenshots/en/light/dashboard.png" alt="Dashboard">
</picture>

**Issue graph**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/graph.png">
  <img src="docs/screenshots/en/light/graph.png" alt="Issue graph">
</picture>

**Settings**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/en/dark/settings.png">
  <img src="docs/screenshots/en/light/settings.png" width="720" alt="Settings">
</picture>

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

**GitLab (optional):** Settings → "Tasks and actions" → GitLab URL and a token with the `read_api` scope. The browser asks for access to the GitLab site too.

Redmine doesn't expose logging limits via the API, so they're set in "Advanced → Logging rules" (max hours per entry, how many days back, month closing).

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

Stack: [WXT](https://wxt.dev) · React 19 · TypeScript (strict) · Tailwind CSS 4 · Chart.js · Vitest.

| Command | What it does |
|---|---|
| `npm run dev` | Chrome with the extension and hot reload |
| `npm run dev:firefox` | Same in Firefox |
| `npm run build` / `npm run build:firefox` | Build into `.output/chrome-mv3` / `.output/firefox-mv3` |
| `npm run zip` / `npm run zip:firefox` | Archives for publishing (Firefox also gets `*-sources.zip`) |
| `npm run compile` | Type check (`tsc --noEmit`) |
| `npm test` | All Vitest tests |
| `npm run test:coverage` | Coverage, report in `coverage/index.html` |
| `npm run demo` | Demo mode: popup, settings and dashboard in a regular tab with made-up data — [localhost:5199/scripts/demo/popup.html](http://localhost:5199/scripts/demo/popup.html) |
| `npm run screenshots` | Retake the screenshots in `docs/screenshots/` (headless Chrome or Edge; custom path via `CHROME_PATH`) |
| `npm run icons` | Regenerate icons in `public/icon` |

**Tests.** Coverage is 100% (statements, branches, functions, lines). Tests check behavior: what the user sees and what goes to Redmine and `storage.local`. No real requests — a fake Redmine (`tests/fakeRedmine.ts`) and a fake `browser` (`tests/fakeBrowser.ts`).

**CI** ([`ci.yml`](.github/workflows/ci.yml)) runs on pushes to `main` and on pull requests: types → tests with coverage → Chrome and Firefox builds → `web-ext lint`.

**Demo mode** (`scripts/demo/`) swaps `wxt/browser` for an in-memory fake and `fetch` for a made-up Redmine at `https://redmine.example.com`. URL parameters: `lang=uk|en`, `theme=light|dark`, `intent=pick|meetings|details`, `tab=tasks`.

Layout:

```
entrypoints/
  background.ts       badge, alarms, notifications, shortcuts
  popup/              overview, day screen, logging, meetings, tasks
  options/            wizard, settings, meeting templates, task actions
  dashboard/          dashboard (separate tab)
  graph/              issue graph (separate tab)
  redmine.content.ts  task action and "Log time" buttons on the issue page
components/           shared UI components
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
