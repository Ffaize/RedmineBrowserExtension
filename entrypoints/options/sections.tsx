import { useRef, useState, type ReactElement } from 'react';
import { Calendar, Check, Clock, Minus, Plus, X } from '../../components/icons';
import { useOkMarks } from '../../components/hooks';
import { useToast } from '../../components/Toast';
import { Button, IconButton, Spinner, Switch, cx } from '../../components/ui';
import { trx } from '../../components/trx';
import { getActivities, getTrackers, getVersions } from '../../lib/data';
import { addMonths, formatDM, formatDMY, formatDayShort, monthKey, monthStart, monthTitle, todayISO } from '../../lib/dates';
import { formatHours, plural, round2 } from '../../lib/format';
import { sendMessage } from '../../lib/messages';
import { errorMessage } from '../../lib/redmine';
import { closeMoment, openDates } from '../../lib/rules';
import type { Settings } from '../../lib/settings';
import { cacheClear, exportAll, importAll, setOkMark } from '../../lib/storage';
import { tr } from '../../lib/i18n';
import { connectGitLab, connectRedmine } from './connect';
import { Group, LanguageField, ListField, NumberField, Result, Row, SelectField, TimeField, WeekdayPicker, inputCls } from './fields';
import type { Autosave, SectionProps } from './useAutosave';

const parseCustomValues = (t: string): number[] =>
  t.split(/[;\s]+|,\s+|,(?=\D)/).map((x) => Number(x.replace(',', '.'))).filter((n) => Number.isFinite(n) && n > 0).slice(0, 4);
const parseReasons = (t: string): string[] => t.split(',').map((x) => x.trim()).filter(Boolean);
const STEPPER = 'h-[38px] w-[38px] rounded-[11px] bg-chip text-fg';

/** Хост адреси; не адреса — текст як є. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

// ── Робочий день ────────────────────────────────────────────

export function WorkdaySection({ draft, set }: SectionProps): ReactElement {
  const r = draft.rules;
  const f = draft.form;
  const norm = draft.normHours;
  const week = round2(norm * draft.workdays.filter(Boolean).length);
  const now = new Date();
  const month = monthKey(todayISO(now));
  // Минулий місяць ще відкритий — попереджаємо про нього, інакше про поточний
  const prev = addMonths(month, -1);
  const closing = closeMoment(prev, r) > now ? prev : month;
  return (
    <>
      <Group title={tr('Графік')}>
        <Row label={tr('Скільки годин на день')}>
          <IconButton label={tr('Менше')} className={STEPPER} onClick={() => set('normHours', Math.max(0, round2(norm - 1)))}><Minus size={16} /></IconButton>
          <NumberField label={tr('Норма на день')} value={norm} onChange={(n) => set('normHours', n)} max={24} />
          <IconButton label={tr('Більше')} className={STEPPER} onClick={() => set('normHours', Math.min(24, round2(norm + 1)))}><Plus size={16} /></IconButton>
        </Row>
        <Row label={tr('Робочі дні')}><WeekdayPicker value={draft.workdays} onChange={(w) => set('workdays', w)} /></Row>
        <Row label={tr('Обід')} hint={tr('Не рахується, коли відпрошуєшся на кілька годин. Без обіду — постав однаковий час')}>
          <TimeField label={tr('Обід: з')} value={draft.lunch.from} onChange={(from) => set('lunch', { ...draft.lunch, from })} />
          <span className="text-muted">–</span>
          <TimeField label={tr('Обід: до')} value={draft.lunch.to} onChange={(to) => set('lunch', { ...draft.lunch, to })} />
        </Row>
        <Result icon={<Clock size={17} />}>{trx('Виходить {0} на тиждень', <b key="w">{formatHours(week)} {plural(week, 'година', 'години', 'годин')}</b>)}</Result>
      </Group>

      <Group title={tr('За які дні можна логувати')}>
        <Row label={tr('Днів назад')} hint={tr('Як дозволяє ваш Redmine')}>
          <NumberField label={tr('Днів назад')} value={r.backDays} onChange={(n) => set('rules', { ...r, backDays: n })} integer max={31} width={54} />
          <SelectField label={tr('Як рахувати')} value={r.backMode} onChange={(m) => set('rules', { ...r, backMode: m })}
            options={[{ value: 'calendar', label: tr('календарні') }, { value: 'workdays', label: tr('робочі') }]} />
        </Row>
        <Row label={tr('Місяць закривається')} hint={tr('Після цього минулий місяць уже не змінити')}>
          <NumberField label={tr('Число')} value={r.closeDay} onChange={(n) => set('rules', { ...r, closeDay: n })} integer min={1} max={28} width={54} unit={tr('числа о')} />
          <TimeField label={tr('Час закриття')} value={r.closeTime} onChange={(t) => set('rules', { ...r, closeTime: t })} />
        </Row>
        <Row label={tr('Найбільше за один запис')} hint={tr('Більше розіб’ю сам: 6 → 4 + 2')}>
          <NumberField label={tr('Максимум за запис')} value={r.maxPerEntry} onChange={(n) => set('rules', { ...r, maxPerEntry: n })} min={0.25} max={24} width={54} unit={tr('год')} />
        </Row>
        <Result icon={<Calendar size={17} />}>
          {trx('Зараз відкриті {0}. {1} закриється {2} о {3}', <b key="d">{openDates(now, r, draft.workdays).map(formatDayShort).join(', ')}</b>,
            monthTitle(closing), formatDM(monthStart(addMonths(closing, 1)).slice(0, 8) + String(r.closeDay).padStart(2, '0')), r.closeTime)}
        </Result>
      </Group>

      <Group title={tr('Нагадай мені')}>
        {([
          ['morning', tr('Вранці, якщо вчора не добрав')],
          ['evening', tr('Увечері, якщо сьогодні менше норми')],
        ] as const).map(([key, label]) => {
          const rem = draft.reminders[key];
          return (
            <Row key={key} label={label}>
              <TimeField label={tr('Час')} value={rem.time} disabled={!rem.enabled} onChange={(time) => set('reminders', { ...draft.reminders, [key]: { ...rem, time } })} />
              <Switch label={label} checked={rem.enabled} onChange={(enabled) => set('reminders', { ...draft.reminders, [key]: { ...rem, enabled } })} />
            </Row>
          );
        })}
      </Group>

      <Group title={tr('Форма логування')}>
        <Row label={tr('Крок − / +')}><NumberField label={tr('Крок')} value={f.step} onChange={(n) => set('form', { ...f, step: n })} min={0.05} max={4} unit={tr('год')} /></Row>
        <Row label={tr('Швидкі значення')} hint={f.quickMode === 'custom' ? tr('Через кому, до 4') : tr('Кнопки з годинами: ті, що логуєш найчастіше')}>
          {f.quickMode === 'custom' && (
            <ListField label={tr('Свої значення')} width={140} value={f.customValues.join(', ')}
              normalize={(t) => parseCustomValues(t).join(', ')}
              onChange={(t) => {
                const vals = parseCustomValues(t);
                if (vals.length) set('form', { ...f, customValues: vals });
              }} />
          )}
          <SelectField label={tr('Швидкі значення')} value={f.quickMode} onChange={(m) => set('form', { ...f, quickMode: m })}
            options={[{ value: 'frequent', label: tr('найчастіші') }, { value: 'custom', label: tr('свої') }]} />
        </Row>
        <Row label={tr('Нещодавні задачі за')}><NumberField label={tr('Нещодавні за')} value={f.recentDays} onChange={(n) => set('form', { ...f, recentDays: n })} integer min={1} max={45} unit={tr('днів')} /></Row>
        <Row label={tr('Час на «Скасувати»')} hint={tr('Скільки висить повідомлення після запису')}><NumberField label={tr('Час на скасування')} value={f.undoSeconds} onChange={(n) => set('form', { ...f, undoSeconds: n })} integer min={2} max={30} unit={tr('сек')} /></Row>
        <Row label={tr('Пам\'ятати останню активність')}><Switch label={tr('Пам\'ятати активність')} checked={f.rememberActivity} onChange={(b) => set('form', { ...f, rememberActivity: b })} /></Row>
      </Group>
    </>
  );
}

// ── Сповіщення ──────────────────────────────────────────────

export function AlertsSection({ draft, set }: SectionProps): ReactElement {
  const a = draft.alerts;
  const marks = Object.values(useOkMarks()).sort((x, y) => y.date.localeCompare(x.date));
  return (
    <>
      <Group title={tr('Про час')}>
        <Row label={tr('Скоро закриється місяць')} hint={tr('Критичне: після закриття дні вже не залогувати')}>
          <NumberField label={tr('Годин до закриття')} value={a.monthCloseHours} onChange={(n) => set('alerts', { ...a, monthCloseHours: n })} integer min={1} max={240} width={54} unit={tr('год до')} />
          <Switch label={tr('Закриття місяця')} checked={a.monthClose} onChange={(b) => set('alerts', { ...a, monthClose: b })} />
        </Row>
        <Row label={tr('Останній день для дня з нестачею')}><Switch label={tr('Останній день')} checked={a.lastDay} onChange={(b) => set('alerts', { ...a, lastDay: b })} /></Row>
        <Row label={tr('Вчора менше норми')}><Switch label={tr('Вчора менше норми')} checked={a.yesterday} onChange={(b) => set('alerts', { ...a, yesterday: b })} /></Row>
        <Row label={tr('Досягнення і стрік')} hint={tr('«Норму виконано», «Тиждень закрито», рекорд стріку')}>
          <Switch label={tr('Досягнення')} checked={a.achievements} onChange={(b) => set('alerts', { ...a, achievements: b })} />
        </Row>
      </Group>

      <Group title={tr('Про таски')}>
        {([
          ['assigned', tr('Нова таска на мені'), tr('Хтось призначив тебе виконавцем')],
          ['status', tr('Статус моєї таски змінив хтось інший'), tr('Напр. повернули з рев’ю або закрили')],
          ['comments', tr('Новий коментар у моїй тасці'), undefined],
          ['unblocked', tr('Таску розблоковано'), tr('Останній відкритий блокер закрили')],
        ] as const).map(([key, label, hint]) => (
          <Row key={key} label={label} hint={hint}>
            <Switch label={label} checked={a.tasks[key]} onChange={(b) => set('alerts', { ...a, tasks: { ...a.tasks, [key]: b } })} />
          </Row>
        ))}
        <Row label={tr('У які години')} hint={tr('Лише в робочі дні; що сталось поза цими годинами, прийде на початку наступних')}>
          <TimeField label={tr('Сповіщення про таски: з')} value={a.tasks.from} onChange={(from) => set('alerts', { ...a, tasks: { ...a.tasks, from } })} />
          <span className="text-muted">–</span>
          <TimeField label={tr('Сповіщення про таски: до')} value={a.tasks.to} onChange={(to) => set('alerts', { ...a, tasks: { ...a.tasks, to } })} />
        </Row>
      </Group>

      <Group title={tr('Позначки «Це норм»')}>
        <Row label={tr('Причини для «Це норм»')} hint={tr('Через кому')}>
          <ListField label={tr('Причини')} width={320} value={a.okReasons.join(', ')}
            normalize={(t) => parseReasons(t).join(', ')}
            onChange={(t) => set('alerts', { ...a, okReasons: parseReasons(t) })} />
        </Row>
        {marks.length === 0 && <div className="border-t border-line px-5 py-3.5 text-[13px] text-muted">{tr('Позначених днів немає. Поставити можна в popup: день з нестачею → «Це норм».')}</div>}
        {marks.map((m) => (
          <Row key={m.date} label={`${formatDMY(m.date)} — ${m.reason}`}>
            <Button size="sm" variant="ghost" onClick={() => void setOkMark(m.date, null).then(() => sendMessage({ type: 'refreshBadge' }))}><X size={14} />{tr('Зняти')}</Button>
          </Row>
        ))}
      </Group>
    </>
  );
}

// ── Redmine і GitLab ────────────────────────────────────────

export function ConnectionSection({ draft, set, commit, onWizard }: SectionProps & { commit: Autosave['commit']; onWizard: () => void }): ReactElement {
  return (
    <>
      <Group title="Redmine"><RedmineRows draft={draft} commit={commit} /></Group>
      <Group title="GitLab">
        <GitLabRows gitlab={draft.gitlab} onChange={(patch) => set('gitlab', { ...draft.gitlab, ...patch })} />
      </Group>
      <Group title={tr('Почати спочатку')}>
        <Row label={tr('Початкове налаштування')} hint={tr('Три кроки: підключення, графік, нагадування')}><Button onClick={onWizard}>{tr('Пройти ще раз')}</Button></Row>
      </Group>
    </>
  );
}

function RedmineRows({ draft, commit }: { draft: Settings; commit: Autosave['commit'] }): ReactElement {
  const toast = useToast();
  const [editing, setEditing] = useState(!draft.userName);
  const [url, setUrl] = useState(draft.url);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const apiKey = (key || draft.apiKey).trim();
      const r = await connectRedmine(url, apiKey);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      await commit({ url: r.url, apiKey, userName: r.name });
      setEditing(false);
      setKey('');
      toast({ text: tr('Підключено як {0}', r.name), duration: 3000 });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Row label={tr('Адреса й ключ Redmine')} hint={draft.userName ? tr('Підключено як {0} · {1}', draft.userName, hostOf(draft.url)) : tr('Не підключено')}>
        {!editing && <Button onClick={() => setEditing(true)}>{tr('Змінити')}</Button>}
      </Row>
      {editing && (
        <form className="anim-expand flex flex-col gap-2.5 px-5 pb-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://redmine.example.com" aria-label={tr('Адреса Redmine')} className={inputCls} />
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" aria-label={tr('API-ключ')}
            placeholder={draft.apiKey ? tr('API-ключ (залиш порожнім, щоб не змінювати)') : tr('API-ключ')} className={inputCls} />
          <div className="text-[13px] text-muted">{tr('Ключ: Redmine → Мій обліковий запис → Ключ доступу до API. Адміністратор має увімкнути REST API.')}</div>
          {error && <div role="alert" className="anim-expand rounded-xl bg-bad-bg px-3.5 py-2.5 text-[13px] text-bad">{error}</div>}
          <div className="flex justify-end gap-2">
            {draft.userName && <Button variant="ghost" onClick={() => { setEditing(false); setError(null); }}>{tr('Скасувати')}</Button>}
            <Button type="submit" variant="primary" disabled={busy}>{busy && <Spinner size={14} />}{tr('Перевірити і зберегти')}</Button>
          </div>
        </form>
      )}
    </>
  );
}

function GitLabRows({ gitlab, onChange }: { gitlab: Settings['gitlab']; onChange: (p: Partial<Settings['gitlab']>) => void }): ReactElement {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const check = async (): Promise<void> => {
    setBusy(true);
    const r = await connectGitLab(gitlab.url, gitlab.token);
    if (r.ok) onChange({ url: r.url });
    setResult(r.ok ? { ok: true, text: tr('Підключено як {0}', r.name) } : { ok: false, text: r.error });
    setBusy(false);
  };
  return (
    <>
      <Row label={tr('Адреса GitLab')} hint={tr('Потрібен, щоб знаходити merge request за номером задачі')}>
        <input aria-label={tr('Адреса GitLab')} placeholder="https://gitlab.example.com" value={gitlab.url}
          onChange={(e) => { onChange({ url: e.target.value }); setResult(null); }} className={cx(inputCls, 'w-[280px] max-w-full')} />
      </Row>
      <Row label={tr('Токен GitLab')} hint={tr('GitLab → Preferences → Access tokens, scope read_api. Зберігається лише локально')}>
        <input aria-label={tr('Токен GitLab')} type="password" autoComplete="off" value={gitlab.token}
          onChange={(e) => { onChange({ token: e.target.value.trim() }); setResult(null); }} className={cx(inputCls, 'w-[280px] max-w-full')} />
      </Row>
      <Row label={tr('Чиї MR шукати')} hint={tr('Номер задачі шукаю в назві гілки та заголовку відкритих MR')}>
        <SelectField label={tr('Чиї MR шукати')} value={gitlab.scope} onChange={(scope) => onChange({ scope })}
          options={[{ value: 'created_by_me', label: tr('створені мною') }, { value: 'assigned_to_me', label: tr('призначені на мене') }, { value: 'all', label: tr('усі доступні') }]} />
      </Row>
      <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3.5">
        <Button onClick={() => void check()} disabled={busy}>{busy && <Spinner size={12} />}{tr('Перевірити підключення')}</Button>
        {result && <span className={cx('text-[14px]', result.ok ? 'text-good' : 'text-bad')}>{result.text}</span>}
      </div>
    </>
  );
}

// ── Зарплата ────────────────────────────────────────────────

export function SalarySection({ draft, set }: SectionProps): ReactElement {
  const pay = draft.salary;
  return (
    <Group title={tr('Розрахунок')}>
      <Row label={tr('Ставка на руки за годину')} hint={tr('0 — не показувати. Діє для всіх місяців, які гортаєш')}>
        <NumberField label={tr('Ставка')} value={pay.rate} onChange={(rate) => set('salary', { ...pay, rate })} max={1000} unit="$" />
      </Row>
      <Row label={tr('Оклад до податків')} hint={tr('З розрахункового листа, для авансу. 0 — без авансу')}>
        <NumberField label={tr('Оклад')} value={pay.base} onChange={(base) => set('salary', { ...pay, base })} width={100} unit={tr('грн')} />
      </Row>
      <Row label={tr('Податки з окладу')} hint={tr('ПДФО + військовий збір разом')}>
        <NumberField label={tr('Податки')} value={pay.tax} onChange={(tax) => set('salary', { ...pay, tax })} max={100} unit="%" />
      </Row>
      {/* Суми в підсумок не виносимо: екран можуть бачити інші */}
      <Result icon={<Check size={17} />}>{pay.rate > 0 ? tr('Картка є в popup на вкладці «Місяць».') : tr('Картки в popup немає: постав ставку.')}{' '}
        {tr('Зберігається лише в цьому браузері: в експорт налаштувань не потрапляє. З НБУ береться тільки курс на дату.')}</Result>
    </Group>
  );
}

// ── Вигляд і мова ───────────────────────────────────────────

export function ViewSection({ draft, set }: SectionProps): ReactElement {
  const v = draft.view;
  return (
    <Group title={tr('Інтерфейс')}>
      <Row label={tr('Тема')}>
        <SelectField label={tr('Тема')} value={v.theme} onChange={(t) => set('view', { ...v, theme: t })}
          options={[{ value: 'system', label: tr('системна') }, { value: 'light', label: tr('світла') }, { value: 'dark', label: tr('темна') }]} />
      </Row>
      <Row label={tr('Мова')}><LanguageField value={v.language} onChange={(l) => set('view', { ...v, language: l })} /></Row>
      <Row label={tr('Бейдж на іконці')} hint={tr('Число годин на іконці розширення')}>
        <SelectField label={tr('Бейдж')} value={v.badge} onChange={(b) => set('view', { ...v, badge: b })}
          options={[{ value: 'logged', label: tr('залоговано') }, { value: 'remaining', label: tr('залишилось') }, { value: 'off', label: tr('нічого') }]} />
      </Row>
      <Row label={tr('Оновлювати кожні')}><NumberField label={tr('Оновлення')} value={v.refreshMinutes} onChange={(n) => set('view', { ...v, refreshMinutes: n })} integer min={1} max={240} unit={tr('хв')} /></Row>
    </Group>
  );
}

// ── Дані й копія ────────────────────────────────────────────

export function DataSection({ draft, set }: SectionProps): ReactElement {
  const toast = useToast();
  const [withKey, setWithKey] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const doExport = async (): Promise<void> => {
    const data = await exportAll(withKey);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'redmine-time-stats-settings.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const doImport = async (file: File): Promise<void> => {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      await importAll(parsed);
      await sendMessage({ type: 'settingsSaved' });
      toast({ text: tr('Налаштування імпортовано'), duration: 3000 });
    } catch (e) {
      toast({ text: tr('Помилка імпорту: {0}', errorMessage(e)), tone: 'error' });
    }
  };

  const loadRedmine = async (): Promise<void> => {
    setBusy(true);
    try {
      const [acts, trackers, versions] = await Promise.all([getActivities(draft, true), getTrackers(draft, true), getVersions(draft, true)]);
      setInfo(tr('Активностей: {0} · трекерів: {1} · версій: {2}', acts.length, trackers.length, versions.length));
    } catch (e) {
      setInfo(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Group title={tr('Перенести на інший комп’ютер')}>
        <Row label={tr('Експорт налаштувань у JSON')} hint={<label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={withKey} onChange={(e) => setWithKey(e.target.checked)} />{tr('разом з API-ключем')}</label>}>
          <Button onClick={() => void doExport()}>{tr('Експорт')}</Button>
        </Row>
        <Row label={tr('Імпорт налаштувань з JSON')}>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden"
            onChange={(e) => { const file = e.target.files?.[0]; if (file) void doImport(file); e.target.value = ''; }} />
          <Button onClick={() => fileRef.current?.click()}>{tr('Імпорт')}</Button>
        </Row>
      </Group>
      <Group title={tr('Збережені дані')}>
        <Row label={tr('Кеш записів')} hint={tr('Скільки показувати збережене, не питаючи Redmine')}><NumberField label={tr('Кеш')} value={draft.data.cacheMinutes} onChange={(n) => set('data', { cacheMinutes: n })} integer min={0} max={120} unit={tr('хв')} /></Row>
        <Row label={tr('Очистити кеш')} hint={tr('Наступне відкриття завантажить дані з Redmine заново')}>
          <Button onClick={() => void cacheClear().then(() => toast({ text: tr('Кеш очищено'), duration: 2500 }))}>{tr('Очистити')}</Button>
        </Row>
        <Row label={tr('Дані з Redmine')} hint={info ?? tr('Активності, трекери, версії — оновити зараз')}>
          <Button disabled={busy} onClick={() => void loadRedmine()}>{busy && <Spinner size={12} />}{tr('Оновити')}</Button>
        </Row>
      </Group>
    </>
  );
}
