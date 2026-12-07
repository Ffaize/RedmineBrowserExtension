#!/usr/bin/env node
// Smoke-перевірка розширення проти справжнього Redmine (SPEC.md §13).
// Нічого не створює: POST для перевірки 422 навмисно невалідний.
//
// Запуск:
//   REDMINE_URL=https://redmine.example.com REDMINE_KEY=xxxx node scripts/smoke-redmine.mjs [слово-для-пошуку]
// Потрібен Node 18+ (глобальний fetch).

const base = (process.env.REDMINE_URL ?? '').replace(/\/+$/, '');
const key = process.env.REDMINE_KEY ?? '';
if (!base || !key) {
  console.error('Задайте REDMINE_URL і REDMINE_KEY');
  process.exit(2);
}

const results = [];
const report = (name, ok, details) => {
  results.push({ name, ok, details });
  console.log(`${ok === null ? 'INFO' : ok ? 'PASS' : 'FAIL'}  ${name}\n      ${details}`);
};

async function call(method, path, { body, apiKey = key } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'X-Redmine-API-Key': apiKey,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* не JSON */ }
  return { status: res.status, json, text };
}

const iso = (d) => d.toISOString().slice(0, 10);

async function main() {
  // 1. Авторизація
  const me = await call('GET', '/users/current.json');
  if (me.status !== 200) {
    report('Авторизація (GET /users/current.json)', false, `HTTP ${me.status}`);
    return;
  }
  report('Авторизація (GET /users/current.json)', true, `user id=${me.json.user.id}, login=${me.json.user.login}`);

  const bad = await call('GET', '/users/current.json', { apiKey: 'invalid-key-smoke' });
  report('Невалідний ключ → 401', bad.status === 401, `HTTP ${bad.status}`);

  // 2. Пошук задач за темою: subject=~
  const all = await call('GET', '/issues.json?status_id=*&limit=25');
  const allTotal = all.json?.total_count ?? 0;
  let word = process.argv[2];
  if (!word) {
    // Беремо слово з теми першої задачі, щоб фільтр мав що знайти
    const subj = all.json?.issues?.find((i) => /[\p{L}]{4,}/u.test(i.subject))?.subject ?? '';
    word = subj.match(/[\p{L}]{4,}/u)?.[0] ?? 'test';
  }
  const q = encodeURIComponent(`~${word}`);
  const filtered = await call('GET', `/issues.json?status_id=*&subject=${q}&limit=100`);
  if (filtered.status !== 200) {
    report(`subject=~${word}`, false, `HTTP ${filtered.status}: ${filtered.text.slice(0, 200)}`);
  } else {
    const issues = filtered.json.issues;
    const lw = word.toLowerCase();
    const allMatch = issues.every((i) => i.subject.toLowerCase().includes(lw));
    const narrowed = filtered.json.total_count < allTotal;
    report(
      `subject=~${word}`,
      allMatch && narrowed,
      `знайдено ${filtered.json.total_count} із ${allTotal}; усі теми містять слово: ${allMatch}` +
        (narrowed ? '' : ' — фільтр, схоже, ігнорується'),
    );
    const miss = await call('GET', `/issues.json?status_id=*&subject=${encodeURIComponent('~zzqx-smoke-nomatch')}&limit=1`);
    report('subject=~<немає збігів> → 0', miss.json?.total_count === 0, `total_count=${miss.json?.total_count}`);
  }

  // 3. Пагінація time_entries
  const to = new Date();
  const from = new Date(to.getTime() - 365 * 864e5);
  const range = `user_id=me&from=${iso(from)}&to=${iso(to)}`;
  const first = await call('GET', `/time_entries.json?${range}&limit=100&offset=0`);
  const total = first.json?.total_count ?? 0;
  report('time_entries total_count', first.status === 200, `за рік: ${total} записів, limit у відповіді=${first.json?.limit}`);

  const big = await call('GET', `/time_entries.json?${range}&limit=500&offset=0`);
  report('Сервер обрізає limit (очікуємо ≤100)', null, `limit=500 → повернуто ${big.json?.time_entries?.length}, limit=${big.json?.limit}`);

  if (total > 1) {
    const PAGE = Math.max(1, Math.min(10, Math.floor(total / 3)));
    const ids = new Set();
    let offset = 0, pages = 0, dup = 0;
    while (pages < 50) {
      const r = await call('GET', `/time_entries.json?${range}&limit=${PAGE}&offset=${offset}`);
      const list = r.json?.time_entries ?? [];
      for (const e of list) { if (ids.has(e.id)) dup++; ids.add(e.id); }
      pages++;
      offset += list.length;
      if (list.length === 0 || offset >= r.json.total_count) break;
    }
    const expect = Math.min(total, PAGE * 50);
    report(
      `Пагінація limit=${PAGE} (як getEntries)`,
      dup === 0 && ids.size === expect,
      `${pages} сторінок, унікальних ${ids.size}/${expect}, дублікатів ${dup}`,
    );
  } else {
    report('Пагінація', null, 'замало записів за рік, пропущено');
  }

  // 4. 422 — невалідний запис (нічого не створюється)
  const inv = await call('POST', '/time_entries.json', {
    body: { time_entry: { hours: 0, spent_on: iso(to), comments: 'smoke-test (має бути відхилено)' } },
  });
  if (inv.status === 201) {
    report('POST невалідного запису → 422', false, `НЕСПОДІВАНО створено запис id=${inv.json?.time_entry?.id} — видаліть вручну`);
  } else {
    report(
      'POST невалідного запису → 422 з errors[]',
      inv.status === 422 && Array.isArray(inv.json?.errors),
      `HTTP ${inv.status}, errors=${JSON.stringify(inv.json?.errors ?? inv.text.slice(0, 200))}`,
    );
  }

  const fails = results.filter((r) => r.ok === false).length;
  console.log(`\nПідсумок: ${results.filter((r) => r.ok).length} PASS, ${fails} FAIL`);
  process.exitCode = fails ? 1 : 0;
}

main().catch((e) => { console.error('Помилка мережі/скрипта:', e); process.exit(1); });
