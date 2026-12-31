import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Bell, Check, Clock, Database, Money, Play, Plug, Search, Sun, Users } from '../../components/icons';
import { Button, cx } from '../../components/ui';
import type { Settings } from '../../lib/settings';
import { tr } from '../../lib/i18n';
import MeetingsSettings from './MeetingsSettings';
import TasksSettings from './TasksSettings';
import { AlertsSection, ConnectionSection, DataSection, SalarySection, ViewSection, WorkdaySection, hostOf } from './sections';
import { findSettings, type SectionId } from './search';
import { useAutosave } from './useAutosave';

const ICONS: Record<SectionId, typeof Clock> = {
  workday: Clock, alerts: Bell, meetings: Users, tasks: Play, connection: Plug, salary: Money, view: Sun, data: Database,
};

const titles = (): Record<SectionId, { title: string; sub: string }> => ({
  workday: { title: tr('Робочий день'), sub: tr('Норма, графік і що ще можна залогувати') },
  alerts: { title: tr('Сповіщення'), sub: tr('Про що нагадувати, а про що мовчати') },
  meetings: { title: tr('Мітинги і спринти'), sub: tr('Шаблони, які логуються одним кліком') },
  tasks: { title: tr('Кнопки тасок'), sub: tr('Що можна зробити з таскою просто з popup') },
  connection: { title: tr('Redmine і GitLab'), sub: tr('Звідки брати дані') },
  salary: { title: tr('Зарплата'), sub: tr('Прикидка заробітку за місяць') },
  view: { title: tr('Вигляд і мова'), sub: tr('Тема, мова і цифра на іконці') },
  data: { title: tr('Дані й копія'), sub: tr('Кеш і перенесення налаштувань') },
});

export default function SettingsPage({ settings, section, onSection }: {
  settings: Settings;
  /** Частина адреси після `#`; невідома — перший розділ */
  section: string;
  onSection: (s: string) => void;
}): ReactElement {
  const auto = useAutosave(settings);
  const { draft, set, rev } = auto;
  const t = titles();
  const id = (section in ICONS ? section : 'workday') as SectionId;
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<string | null>(null);
  const main = useRef<HTMLElement>(null);
  const found = findSettings(query);

  // Знайдене в пошуку: прокручуємо до рядка й підсвічуємо його
  useEffect(() => {
    if (!target) return;
    const row = [...(main.current as HTMLElement).querySelectorAll<HTMLElement>('[data-setting]')].find((e) => e.dataset.setting === target);
    if (!row) return; // розділ ще не відкрився — повернемось, коли зміниться адреса
    row.scrollIntoView({ block: 'center' });
    row.classList.add('anim-flash');
    setTarget(null);
  }, [target, id]);

  const props = { draft, set, rev };
  return (
    <div className="flex flex-wrap items-start gap-8 p-7 text-[15px]">
      <nav aria-label={tr('Розділи налаштувань')} className="flex max-w-[250px] flex-[1_1_220px] flex-col gap-[3px] md:sticky md:top-7">
        <div className="px-3 pt-1 pb-3 text-[20px] font-bold tracking-[-0.01em]">{tr('Налаштування')}</div>
        <label className="mb-2.5 flex h-10 items-center gap-2 rounded-xl bg-card px-3 text-muted focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--c-accent)_30%,transparent)]">
          <Search size={16} />
          <input aria-label={tr('Знайти налаштування')} placeholder={tr('Знайти')} value={query} onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 grow border-0 bg-transparent text-[14px] text-fg outline-none" />
        </label>
        {query.trim() ? (
          <>
            {found.map((f) => (
              <button key={`${f.section}:${f.label}`} type="button" onClick={() => { onSection(f.section); setTarget(f.label); setQuery(''); }}
                className="rounded-xl px-3 py-2 text-left hover:bg-card cursor-pointer">
                <span className="block text-[14px] font-semibold">{f.label}</span>
                <span className="block text-[12px] text-muted">{t[f.section].title}</span>
              </button>
            ))}
            {found.length === 0 && <div className="px-3 py-2 text-[13px] text-muted">{tr('Нічого не знайдено')}</div>}
          </>
        ) : (Object.keys(ICONS) as SectionId[]).map((k) => {
          const Icon = ICONS[k];
          return (
            <a key={k} href={`#${k}`} aria-current={k === id ? 'page' : undefined}
              className={cx('flex h-[42px] items-center gap-3 rounded-xl px-3 text-[14px] font-semibold', k === id ? 'bg-accent-bg text-accent' : 'hover:bg-hover')}>
              <Icon size={17} />{t[k].title}
            </a>
          );
        })}
        <div className="mt-4 flex items-center gap-2.5 border-t border-line p-3 text-[13px]">
          <span className={cx('h-[9px] w-[9px] shrink-0 rounded-full', draft.userName ? 'bg-good' : 'bg-bad')} />
          <span className="min-w-0"><b className="block truncate">{draft.userName || tr('Не підключено')}</b><span className="block truncate text-muted">{hostOf(draft.url) || tr('адресу не вказано')}</span></span>
        </div>
      </nav>

      <main ref={main} className="flex max-w-[780px] min-w-0 flex-[999_1_560px] flex-col gap-[22px]">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex-[1_1_280px]">
            <h1 className="text-[26px] leading-tight font-bold tracking-[-0.02em]">{t[id].title}</h1>
            <div className="text-muted">{t[id].sub}</div>
          </div>
          <span role="status" className={cx('flex items-center gap-1.5 text-[13px] font-semibold', auto.state === 'saved' ? 'text-good' : auto.state === 'error' ? 'text-bad' : 'text-muted')}>
            {auto.state === 'saved' ? <><Check size={16} />{tr('Збережено')}</> : auto.state === 'pending' ? tr('Зберігаю…') : tr('Не збережено. {0}', auto.problem as string /* state error ⇒ є причина */)}
          </span>
          {auto.retry && <Button size="sm" onClick={auto.retry}>{tr('Повторити')}</Button>}
          {auto.undo && <Button size="sm" variant="ghost" className="text-muted!" onClick={auto.undo}>{tr('Скасувати зміну')}</Button>}
        </div>

        {id === 'workday' && <WorkdaySection {...props} />}
        {id === 'alerts' && <AlertsSection {...props} />}
        {id === 'meetings' && <MeetingsSettings {...props} />}
        {id === 'tasks' && <TasksSettings {...props} />}
        {id === 'connection' && <ConnectionSection {...props} commit={auto.commit} onWizard={() => onSection('wizard')} />}
        {id === 'salary' && <SalarySection {...props} />}
        {id === 'view' && <ViewSection {...props} />}
        {id === 'data' && <DataSection {...props} />}
      </main>
    </div>
  );
}
