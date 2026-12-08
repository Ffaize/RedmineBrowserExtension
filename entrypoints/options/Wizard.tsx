import { useState, type ReactElement } from 'react';
import { Check } from '../../components/icons';
import { Button, Spinner, Switch, cx } from '../../components/ui';
import { sendMessage } from '../../lib/messages';
import type { Settings } from '../../lib/settings';
import { saveSettings } from '../../lib/storage';
import { connectRedmine } from './connect';
import { LanguageField, NumberField, TimeField, WeekdayPicker } from './fields';
import { resolveLang, setLang, tr } from '../../lib/i18n';
import { trx } from '../../components/trx';

export const STEPS = [
  { title: 'Підключи Redmine', text: 'Адреса і твій особистий API-ключ. Браузер попросить дозвіл на доступ до цього сайту.' },
  { title: 'Твій робочий графік', text: 'Від цього рахується норма за день, тиждень і місяць.' },
  { title: 'Нагадування', text: 'Щоб не забувати логувати і не втрачати години перед закриттям дня чи місяця.' },
] as const;

export default function Wizard({ settings, onDone }: { settings: Settings; onDone: () => void }): ReactElement {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Settings>(settings);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connectedAs, setConnectedAs] = useState<string | null>(settings.userName || null);

  const set = (patch: Partial<Settings>): void => setDraft((d) => ({ ...d, ...patch }));

  const next = async (): Promise<void> => {
    setError(null);
    if (step === 0) {
      setChecking(true);
      const r = await connectRedmine(draft.url, draft.apiKey);
      setChecking(false);
      if (!r.ok) {
        setError(r.error);
        setConnectedAs(null);
        return;
      }
      setConnectedAs(r.name);
      const saved = await saveSettings({ ...draft, url: r.url, apiKey: draft.apiKey.trim(), userName: r.name });
      setDraft(saved);
      setStep(1);
      return;
    }
    if (step === 1) {
      if (!draft.workdays.some(Boolean)) {
        setError(tr('Обери хоча б один робочий день'));
        return;
      }
      setStep(2);
      return;
    }
    await saveSettings({ ...draft, setupDone: true });
    await sendMessage({ type: 'settingsSaved' });
    onDone();
  };

  const s = STEPS[step] as (typeof STEPS)[number]; // step завжди 0–2

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="flex min-h-[560px] w-full max-w-[480px] flex-col gap-5 rounded-2xl bg-card p-10 shadow-sm">
        <div className="flex gap-1.5" aria-hidden="true">
          {STEPS.map((_, i) => <span key={i} className={cx('h-1 flex-1 rounded-full', i <= step ? 'bg-accent' : 'bg-track')} />)}
        </div>
        <div>
          <div className="flex items-center justify-between gap-3">
            <div className="text-[12px] text-muted">{trx('Крок {0} з 3', step + 1)}</div>
            <LanguageField value={draft.view.language} onChange={(l) => {
              setLang(resolveLang(l, navigator.language));
              set({ view: { ...draft.view, language: l } });
            }} />
          </div>
          <h1 className="mt-1 text-[22px] font-semibold tracking-[-0.01em]">{tr(s.title)}</h1>
          <p className="mt-1.5 leading-relaxed text-muted">{tr(s.text)}</p>
        </div>

        {step === 0 && (
          <form className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); void next(); }}>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] text-muted">{tr('Адреса Redmine')}</span>
              <input
                value={draft.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://redmine.example.com" autoFocus
                className="h-[42px] rounded-xl border-0 bg-input px-3 outline-none"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] text-muted">{tr('API-ключ')}</span>
              <input
                type="password" value={draft.apiKey} onChange={(e) => set({ apiKey: e.target.value })} autoComplete="off"
                className="h-[42px] rounded-xl border-0 bg-input px-3 outline-none"
              />
            </label>
            {/* без submit-кнопки форма з двома полями не сабмітиться по Enter */}
            <button type="submit" tabIndex={-1} aria-hidden="true" className="sr-only" />
            <div className="text-[12px] text-muted">{tr('Де взяти: Redmine → Мій обліковий запис → Ключ доступу до API (Показати)')}</div>
            {connectedAs && !error && (
              <div className="flex items-center gap-2 font-semibold text-good"><Check size={16} />{trx('Підключено як {0}', connectedAs)}</div>
            )}
          </form>
        )}

        {step === 1 && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-3">
              <span className="grow">{tr('Норма на день')}</span>
              <NumberField label={tr('Норма на день')} value={draft.normHours} onChange={(v) => set({ normHours: v })} max={24} unit={tr('год')} width={64} />
            </div>
            <div className="flex flex-col gap-2">
              <span>{tr('Робочі дні')}</span>
              <WeekdayPicker value={draft.workdays} onChange={(v) => set({ workdays: v })} size="lg" />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-2.5">
            {([
              ['morning', tr('Вранці, якщо вчора не добрав'), tr('лише робочі дні')],
              ['evening', tr('Ввечері, якщо сьогодні менше норми'), tr('лише робочі дні')],
            ] as const).map(([key, title, sub]) => {
              const r = draft.reminders[key];
              return (
                <div key={key} className="flex items-center gap-3 rounded-xl bg-bg/60 p-3.5">
                  <div className="grow">
                    <div>{title}</div>
                    <div className="mt-0.5 text-[12px] text-muted">{sub}</div>
                  </div>
                  <TimeField label={tr('Час')} value={r.time} disabled={!r.enabled} onChange={(time) => set({ reminders: { ...draft.reminders, [key]: { ...r, time } } })} />
                  <Switch label={title} checked={r.enabled} onChange={(enabled) => set({ reminders: { ...draft.reminders, [key]: { ...r, enabled } } })} />
                </div>
              );
            })}
            <div className="text-[12px] leading-relaxed text-muted">{tr('Правила логування, шаблони мітингів і решту можна змінити пізніше в «Розширених».')}</div>
          </div>
        )}

        {error && <div role="alert" className="anim-expand rounded-xl bg-bad-bg px-3.5 py-2.5 text-[13px] text-bad">{error}</div>}

        <span className="grow" />
        <div className="flex gap-2.5">
          {step > 0 && <Button size="lg" onClick={() => setStep(step - 1)}>{tr('Назад')}</Button>}
          <span className="grow" />
          {settings.setupDone && step === 0 && <Button size="lg" variant="ghost" onClick={onDone}>{tr('Скасувати')}</Button>}
          <Button size="lg" variant="primary" disabled={checking} onClick={() => void next()}>
            {checking && <Spinner size={14} />}{step === 2 ? tr('Готово') : step === 0 ? tr('Перевірити і далі') : tr('Далі')}
          </Button>
        </div>
      </div>
    </div>
  );
}
