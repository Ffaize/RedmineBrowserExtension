import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Check, ChevronRight, X } from '../../components/icons';
import { EmptyState } from '../../components/States';
import { useOkMarks } from '../../components/hooks';
import { useToast } from '../../components/Toast';
import { Button, SectionLabel, Spinner, Switch, cx } from '../../components/ui';
import { getActivities, getTrackers, getVersions } from '../../lib/data';
import { formatDMY } from '../../lib/dates';
import { formatHours } from '../../lib/format';
import { sendMessage } from '../../lib/messages';
import { errorMessage } from '../../lib/redmine';
import type { Settings } from '../../lib/settings';
import { cacheClear, exportAll, importAll, saveSettings, setOkMark } from '../../lib/storage';
import { connectRedmine } from './connect';
import { LanguageField, ListField, NumberField, Row, SelectField, TimeField, WeekdayPicker } from './fields';
import { tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

const parseCustomValues = (t: string): number[] =>
  t.split(/[;\s]+|,\s+|,(?=\D)/).map((x) => Number(x.replace(',', '.'))).filter((n) => Number.isFinite(n) && n > 0).slice(0, 4);
const parseReasons = (t: string): string[] => t.split(',').map((x) => x.trim()).filter(Boolean);

type Section = 'rules' | 'form' | 'salary' | 'alerts' | 'view' | 'ok' | 'data';

export default function SettingsPage({ settings, openMeetings, openTasks, openWizard }: {
  settings: Settings; openMeetings: () => void; openTasks: () => void; openWizard: () => void;
}): ReactElement {
  const toast = useToast();
  const [draft, setDraft] = useState<Settings>(settings);
  const [open, setOpen] = useState<Section | null>(null);
  const [saving, setSaving] = useState(false);
  const okMarks = useOkMarks();
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);

  // Зовнішні зміни (майстер, імпорт) — підтягуємо, якщо немає незбережених правок
  const prev = useRef(settings);
  useEffect(() => {
    if (JSON.stringify(draft) === JSON.stringify(prev.current)) setDraft(settings);
    prev.current = settings;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]): void => setDraft((d) => ({ ...d, [k]: v }));

  const save = async (): Promise<void> => {
    if (!draft.workdays.some(Boolean)) {
      toast({ text: tr('Обери хоча б один робочий день'), tone: 'error' });
      return;
    }
    if (draft.lunch.from > draft.lunch.to) {
      toast({ text: tr('Обід: час «з» має бути раніше за «до»'), tone: 'error' });
      return;
    }
    setSaving(true);
    try {
      const saved = await saveSettings(draft);
      prev.current = saved;
      setDraft(saved);
      await cacheClear('entries:');
      await sendMessage({ type: 'settingsSaved' });
      toast({ text: tr('Збережено'), duration: 2500 });
    } catch (e) {
      toast({ text: errorMessage(e), tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const r = draft.rules;
  const f = draft.form;
  const a = draft.alerts;
  const v = draft.view;
  const pay = draft.salary;
  const marks = Object.values(okMarks).sort((x, y) => y.date.localeCompare(x.date));

  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-7 px-6 pt-9 pb-28">
      <h1 className="text-[22px] font-semibold tracking-[-0.01em]">{tr('Налаштування')}</h1>

      <section className="flex flex-col gap-2">
        <SectionLabel>{tr('Основні')}</SectionLabel>
        <Connection settings={draft} onSaved={(s) => { prev.current = s; setDraft(s); }} />
        <div className="flex items-center gap-3 rounded-2xl bg-card px-4 py-3.5">
          <div className="grow">{tr('Норма на день')}</div>
          <NumberField label={tr('Норма на день')} value={draft.normHours} onChange={(n) => set('normHours', n)} max={24} unit={tr('год')} width={56} />
        </div>
        <div className="flex items-center gap-3 rounded-2xl bg-card px-4 py-3.5">
          <div className="grow">{tr('Робочі дні')}</div>
          <WeekdayPicker value={draft.workdays} onChange={(w) => set('workdays', w)} />
        </div>
        <div className="flex items-center gap-3 rounded-2xl bg-card px-4 py-3.5">
          <div className="grow">
            <div>{tr('Обід')}</div>
            <div className="text-[12px] text-muted">{tr('Не віднімається від норми, коли позначаєш відсутність годинами. Без обіду — постав однаковий час')}</div>
          </div>
          <TimeField label={tr('Обід: з')} value={draft.lunch.from} onChange={(from) => set('lunch', { ...draft.lunch, from })} />
          <TimeField label={tr('Обід: до')} value={draft.lunch.to} onChange={(to) => set('lunch', { ...draft.lunch, to })} />
        </div>
        <div className="rounded-2xl bg-card px-4 py-1.5">
          {([
            ['morning', tr('Нагадати вранці, якщо вчора не добрав')],
            ['evening', tr('Нагадати ввечері, якщо сьогодні менше норми')],
          ] as const).map(([key, label], i) => {
            const rem = draft.reminders[key];
            return (
              <div key={key} className={cx('flex items-center gap-3 py-2', i > 0 && 'border-t border-line')}>
                <div className="grow">{label}</div>
                <TimeField label={tr('Час')} value={rem.time} disabled={!rem.enabled} onChange={(time) => set('reminders', { ...draft.reminders, [key]: { ...rem, time } })} />
                <Switch label={label} checked={rem.enabled} onChange={(enabled) => set('reminders', { ...draft.reminders, [key]: { ...rem, enabled } })} />
              </div>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col">
        <SectionLabel>{tr('Розширені')}</SectionLabel>
        <div className="overflow-hidden rounded-2xl bg-card">
          <Acc id="rules" open={open} setOpen={setOpen} title={tr('Правила логування')}
            sum={tr('макс. {0} год за запис · {1} дні назад · місяць закривається {2}-го о {3}', formatHours(r.maxPerEntry), r.backDays, r.closeDay, r.closeTime)}>
            <Row label={tr('Максимум за один запис')} hint={tr('Більше — автоматично розіб\'ю на кілька записів')}>
              <NumberField label={tr('Максимум за запис')} value={r.maxPerEntry} onChange={(n) => set('rules', { ...r, maxPerEntry: n })} min={0.25} max={24} unit={tr('год')} />
            </Row>
            <Row label={tr('Скільки днів назад можна логувати')}>
              <NumberField label={tr('Днів назад')} value={r.backDays} onChange={(n) => set('rules', { ...r, backDays: n })} integer max={31} unit={tr('днів')} />
            </Row>
            <Row label={tr('Як рахувати дні назад')}>
              <SelectField label={tr('Як рахувати')} value={r.backMode} onChange={(m) => set('rules', { ...r, backMode: m })}
                options={[{ value: 'calendar', label: tr('календарні') }, { value: 'workdays', label: tr('робочі') }]} />
            </Row>
            <Row label={tr('Закриття місяця: число наступного місяця')} hint={tr('Після цього моменту дні попереднього місяця закриті')}>
              <NumberField label={tr('Число')} value={r.closeDay} onChange={(n) => set('rules', { ...r, closeDay: n })} integer min={1} max={28} />
            </Row>
            <Row label={tr('Закриття місяця: час')}>
              <TimeField label={tr('Час закриття')} value={r.closeTime} onChange={(t) => set('rules', { ...r, closeTime: t })} />
            </Row>
          </Acc>

          <Acc id="form" open={open} setOpen={setOpen} title={tr('Форма логування')}
            sum={tr('крок ± {0} · швидкі значення — {1}', formatHours(f.step), f.quickMode === 'frequent' ? tr('найчастіші') : tr('свої'))}>
            <Row label={tr('Крок − / +')}><NumberField label={tr('Крок')} value={f.step} onChange={(n) => set('form', { ...f, step: n })} min={0.05} max={4} unit={tr('год')} /></Row>
            <Row label={tr('Швидкі значення')}>
              <SelectField label={tr('Швидкі значення')} value={f.quickMode} onChange={(m) => set('form', { ...f, quickMode: m })}
                options={[{ value: 'frequent', label: tr('найчастіші') }, { value: 'custom', label: tr('свої') }]} />
            </Row>
            {f.quickMode === 'custom' && (
              <Row label={tr('Свої значення')} hint={tr('Через кому, до 4')}>
                <ListField label={tr('Свої значення')} width={140} value={f.customValues.join(', ')}
                  normalize={(t) => parseCustomValues(t).join(', ')}
                  onChange={(t) => {
                    const vals = parseCustomValues(t);
                    if (vals.length) set('form', { ...f, customValues: vals });
                  }} />
              </Row>
            )}
            <Row label={tr('Нещодавні задачі за')}><NumberField label={tr('Нещодавні за')} value={f.recentDays} onChange={(n) => set('form', { ...f, recentDays: n })} integer min={1} max={45} unit={tr('днів')} /></Row>
            <Row label={tr('Час на «Скасувати»')}><NumberField label={tr('Час на скасування')} value={f.undoSeconds} onChange={(n) => set('form', { ...f, undoSeconds: n })} integer min={2} max={30} unit={tr('сек')} /></Row>
            <Row label={tr('Пам\'ятати останню активність')}><Switch label={tr('Пам\'ятати активність')} checked={f.rememberActivity} onChange={(b) => set('form', { ...f, rememberActivity: b })} /></Row>
          </Acc>

          <button type="button" onClick={openMeetings} className="flex w-full items-center gap-3 border-t border-line px-4 py-3.5 text-left hover:bg-hover cursor-pointer">
            <div className="grow">
              <div>{tr('Спринти і шаблони мітингів')}</div>
              <div className="mt-0.5 text-[12px] text-muted">{trx('S{0} від {1} · {2} шаблонів', draft.sprints.schedule.anchorSprint, formatDMY(draft.sprints.schedule.anchorStart), draft.quickTasks.length)}</div>
            </div>
            <ChevronRight className="text-muted" />
          </button>

          <button type="button" onClick={openTasks} className="flex w-full items-center gap-3 border-t border-line px-4 py-3.5 text-left hover:bg-hover cursor-pointer">
            <div className="grow">
              <div>{tr('Таски й екшени')}</div>
              <div className="mt-0.5 text-[12px] text-muted">{trx('{0} екшенів · GitLab {1}', draft.tasks.actions.filter((x) => x.enabled).length, draft.gitlab.url && draft.gitlab.token ? tr('підключено') : tr('не підключено'))}</div>
            </div>
            <ChevronRight className="text-muted" />
          </button>

          <Acc id="alerts" open={open} setOpen={setOpen} title={tr('Алерти і сповіщення')}
            sum={tr('{0} · закриття місяця — за {1} год', a.monthClose && a.lastDay && a.yesterday ? tr('усі увімкнені') : tr('частину вимкнено'), a.monthCloseHours)}>
            <Row label={tr('Закриття місяця (критично)')}><Switch label={tr('Закриття місяця')} checked={a.monthClose} onChange={(b) => set('alerts', { ...a, monthClose: b })} /></Row>
            <Row label={tr('Останній день для дня з нестачею')}><Switch label={tr('Останній день')} checked={a.lastDay} onChange={(b) => set('alerts', { ...a, lastDay: b })} /></Row>
            <Row label={tr('Вчора менше норми')}><Switch label={tr('Вчора менше норми')} checked={a.yesterday} onChange={(b) => set('alerts', { ...a, yesterday: b })} /></Row>
            <Row label={tr('Попереджати про закриття місяця за')}>
              <NumberField label={tr('Годин до закриття')} value={a.monthCloseHours} onChange={(n) => set('alerts', { ...a, monthCloseHours: n })} integer min={1} max={240} unit={tr('год')} />
            </Row>
            <Row label={tr('Досягнення і стрік')} hint={tr('Сповіщення «Норму виконано», «Тиждень закрито», рекорд стріку')}>
              <Switch label={tr('Досягнення')} checked={a.achievements} onChange={(b) => set('alerts', { ...a, achievements: b })} />
            </Row>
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
            <Row label={tr('Сповіщати про таски з – до')} hint={tr('Лише в робочі дні; що сталось поза цими годинами, прийде на початку наступних')}>
              <TimeField label={tr('Сповіщення про таски: з')} value={a.tasks.from} onChange={(from) => set('alerts', { ...a, tasks: { ...a.tasks, from } })} />
              <TimeField label={tr('Сповіщення про таски: до')} value={a.tasks.to} onChange={(to) => set('alerts', { ...a, tasks: { ...a.tasks, to } })} />
            </Row>
            <Row label={tr('Причини для «Це норм»')} hint={tr('Через кому')}>
              <ListField label={tr('Причини')} width={300} value={a.okReasons.join(', ')}
                normalize={(t) => parseReasons(t).join(', ')}
                onChange={(t) => set('alerts', { ...a, okReasons: parseReasons(t) })} />
            </Row>
          </Acc>

          {/* Суми в підсумок не виносимо: екран можуть бачити інші */}
          <Acc id="salary" open={open} setOpen={setOpen} title={tr('Зарплата')}
            sum={pay.rate > 0 ? tr('картка в popup увімкнена') : tr('не налаштовано — картки в popup немає')}>
            <Row label={tr('Ставка на руки за годину')} hint={tr('0 — не показувати. Діє для всіх місяців, які гортаєш')}>
              <NumberField label={tr('Ставка')} value={pay.rate} onChange={(rate) => set('salary', { ...pay, rate })} max={1000} unit="$" />
            </Row>
            <Row label={tr('Оклад до податків')} hint={tr('З розрахункового листа, для авансу. 0 — без авансу')}>
              <NumberField label={tr('Оклад')} value={pay.base} onChange={(base) => set('salary', { ...pay, base })} width={90} unit={tr('грн')} />
            </Row>
            <Row label={tr('Податки з окладу')} hint={tr('ПДФО + військовий збір разом')}>
              <NumberField label={tr('Податки')} value={pay.tax} onChange={(tax) => set('salary', { ...pay, tax })} max={100} unit="%" />
            </Row>
            <div className="px-3 pt-1 text-[12px] text-muted">{tr('Зберігається лише в цьому браузері: в експорт налаштувань не потрапляє. З НБУ береться тільки курс на дату.')}</div>
          </Acc>

          <Acc id="view" open={open} setOpen={setOpen} title={tr('Вигляд і бейдж')}
            sum={tr('{0} · бейдж: {1}', v.theme === 'system' ? tr('системна тема') : v.theme === 'dark' ? tr('темна тема') : tr('світла тема'), v.badge === 'logged' ? tr('залоговано за сьогодні') : v.badge === 'remaining' ? tr('залишилось') : tr('вимкнено'))}>
            <Row label={tr('Тема')}>
              <SelectField label={tr('Тема')} value={v.theme} onChange={(t) => set('view', { ...v, theme: t })}
                options={[{ value: 'system', label: tr('системна') }, { value: 'light', label: tr('світла') }, { value: 'dark', label: tr('темна') }]} />
            </Row>
            <Row label={tr('Бейдж на іконці')}>
              <SelectField label={tr('Бейдж')} value={v.badge} onChange={(b) => set('view', { ...v, badge: b })}
                options={[{ value: 'logged', label: tr('залоговано') }, { value: 'remaining', label: tr('залишилось') }, { value: 'off', label: tr('нічого') }]} />
            </Row>
            <Row label={tr('Мова')}><LanguageField value={v.language} onChange={(l) => set('view', { ...v, language: l })} /></Row>
            <Row label={tr('Оновлювати кожні')}><NumberField label={tr('Оновлення')} value={v.refreshMinutes} onChange={(n) => set('view', { ...v, refreshMinutes: n })} integer min={1} max={240} unit={tr('хв')} /></Row>
          </Acc>

          <Acc id="ok" open={open} setOpen={setOpen} title={tr('Позначки «Це норм»')} sum={marks.length ? tr('{0} дн.', marks.length) : tr('немає')}>
            {marks.length === 0 && <EmptyState icon={<Check size={20} />} title={tr('Позначок немає')} text={tr('Їх можна поставити з popup — «Це норм» у підказці.')} className="py-4" />}
            {marks.map((m) => (
              <Row key={m.date} label={`${formatDMY(m.date)} — ${m.reason}`}>
                <Button size="sm" variant="ghost" onClick={() => void setOkMark(m.date, null).then(() => sendMessage({ type: 'refreshBadge' }))}>
                  <X size={14} />{tr('Зняти')}</Button>
              </Row>
            ))}
          </Acc>

          <Acc id="data" open={open} setOpen={setOpen} title={tr('Дані')} sum={tr('кеш {0} хв · експорт / імпорт налаштувань', draft.data.cacheMinutes)}>
            <Row label={tr('Кеш записів')}><NumberField label={tr('Кеш')} value={draft.data.cacheMinutes} onChange={(n) => set('data', { cacheMinutes: n })} integer min={0} max={120} unit={tr('хв')} /></Row>
            <DataTools settings={settings} />
          </Acc>
        </div>
      </section>

      <button type="button" onClick={openWizard} className="self-start text-[13px] text-accent hover:underline cursor-pointer">{tr('Пройти початкове налаштування ще раз')}</button>

      <div className="fixed inset-x-0 bottom-0 border-t border-line bg-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-[720px] items-center gap-3 px-6 py-3">
          <span className="grow text-[13px] text-muted">{dirty ? tr('Є незбережені зміни') : tr('Усі зміни збережено')}</span>
          {dirty && <Button variant="ghost" onClick={() => setDraft(settings)}>{tr('Скасувати')}</Button>}
          <Button variant="primary" size="lg" disabled={!dirty || saving} onClick={() => void save()}>{saving && <Spinner size={14} />}{tr('Зберегти')}</Button>
        </div>
      </div>
    </div>
  );
}

function Acc({ id, open, setOpen, title, sum, children }: {
  id: Section; open: Section | null; setOpen: (s: Section | null) => void; title: string; sum: string; children: ReactNode;
}): ReactElement {
  const isOpen = open === id;
  return (
    <div className="border-t border-line first:border-t-0">
      <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-hover cursor-pointer">
        <div className="grow">
          <div>{title}</div>
          <div className="mt-0.5 text-[12px] text-muted">{sum}</div>
        </div>
        <ChevronRight className={cx('text-muted transition-transform duration-300 ease-out', isOpen && 'rotate-90')} />
      </button>
      {isOpen && <div className="anim-expand flex flex-col gap-1 px-4 pb-3.5">{children}</div>}
    </div>
  );
}

function Connection({ settings, onSaved }: { settings: Settings; onSaved: (s: Settings) => void }): ReactElement {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(settings.url);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const r = await connectRedmine(url, key || settings.apiKey);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      const saved = await saveSettings({ ...settings, url: r.url, apiKey: (key || settings.apiKey).trim(), userName: r.name });
      await cacheClear();
      await sendMessage({ type: 'settingsSaved' });
      onSaved(saved);
      setEditing(false);
      setKey('');
      toast({ text: tr('Підключено як {0}', r.name), duration: 3000 });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  let host = settings.url;
  try {
    host = new URL(settings.url).host;
  } catch {
    /* залишаємо як є */
  }

  return (
    <div className="rounded-2xl bg-card px-4 py-3.5">
      <div className="flex items-center gap-3">
        <span className={cx('h-2 w-2 rounded-full', settings.userName ? 'bg-good' : 'bg-bad')} />
        <div className="grow">
          <div className="font-semibold">{settings.userName ? tr('Підключено як {0}', settings.userName) : tr('Не підключено')}</div>
          <div className="text-[12px] text-muted">{host || tr('адресу не вказано')}</div>
        </div>
        {!editing && <Button size="sm" onClick={() => setEditing(true)}>{tr('Змінити')}</Button>}
      </div>
      {editing && (
        <form className="mt-3 flex flex-col gap-2.5" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://redmine.example.com" aria-label={tr('Адреса Redmine')}
            className="h-9 rounded-xl border-0 bg-input px-3 outline-none" />
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" aria-label={tr('API-ключ')}
            placeholder={settings.apiKey ? tr('API-ключ (залиш порожнім, щоб не змінювати)') : tr('API-ключ')}
            className="h-9 rounded-xl border-0 bg-input px-3 outline-none" />
          <div className="text-[12px] text-muted">{tr('Ключ: Redmine → Мій обліковий запис → Ключ доступу до API. Адміністратор має увімкнути REST API.')}</div>
          {error && <div role="alert" className="anim-expand rounded-xl bg-bad-bg px-3.5 py-2.5 text-[13px] text-bad">{error}</div>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => { setEditing(false); setError(null); }}>{tr('Скасувати')}</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy && <Spinner size={14} />}{tr('Перевірити і зберегти')}</Button>
          </div>
        </form>
      )}
    </div>
  );
}

function DataTools({ settings }: { settings: Settings }): ReactElement {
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
      const [acts, trackers, versions] = await Promise.all([getActivities(settings, true), getTrackers(settings, true), getVersions(settings, true)]);
      setInfo(tr('Активностей: {0} · трекерів: {1} · версій: {2}', acts.length, trackers.length, versions.length));
    } catch (e) {
      setInfo(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Row label={tr('Очистити кеш')} hint={tr('Наступне відкриття завантажить дані з Redmine заново')}>
        <Button size="sm" onClick={() => void cacheClear().then(() => toast({ text: tr('Кеш очищено'), duration: 2500 }))}>{tr('Очистити')}</Button>
      </Row>
      <Row label={tr('Дані з Redmine')} hint={info ?? tr('Активності, трекери, версії — оновити зараз')}>
        <Button size="sm" disabled={busy} onClick={() => void loadRedmine()}>{busy && <Spinner size={12} />}{tr('Оновити')}</Button>
      </Row>
      <Row label={tr('Експорт налаштувань у JSON')} hint={<label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={withKey} onChange={(e) => setWithKey(e.target.checked)} />{tr('разом з API-ключем')}</label>}>
        <Button size="sm" onClick={() => void doExport()}>{tr('Експорт')}</Button>
      </Row>
      <Row label={tr('Імпорт налаштувань з JSON')}>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden"
          onChange={(e) => { const file = e.target.files?.[0]; if (file) void doImport(file); e.target.value = ''; }} />
        <Button size="sm" onClick={() => fileRef.current?.click()}>{tr('Імпорт')}</Button>
      </Row>
    </>
  );
}
