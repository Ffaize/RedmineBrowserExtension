import { useEffect, useRef, useState } from 'react';
import { sendMessage } from '../../lib/messages';
import { errorMessage } from '../../lib/redmine';
import { migrateSettings, type Settings } from '../../lib/settings';
import { cacheClear, saveSettings } from '../../lib/storage';
import { tr } from '../../lib/i18n';

/** Пауза після останньої правки: набір у полі — одна зміна, а не по одній на літеру. */
export const SAVE_DELAY = 500;

export type SetSetting = <K extends keyof Settings>(key: K, value: Settings[K]) => void;

export interface Autosave {
  /** Те, що на екрані: набране, але ще не записане, теж тут */
  draft: Settings;
  set: SetSetting;
  /** Записати одразу (підключення); кидає помилку запису */
  commit: (patch: Partial<Settings>) => Promise<void>;
  state: 'saved' | 'pending' | 'error';
  /** Чому не збережено */
  problem: string | null;
  /** Записати ще раз після збою; null — повторювати нічого */
  retry: (() => void) | null;
  /** Повернути попередню зміну; null — нічого повертати */
  undo: (() => void) | null;
  /** Росте після «Скасувати зміну» — перемонтовує поля, що тримають набраний текст */
  rev: number;
}

/** Розділ налаштувань — те, що отримує кожен екран. */
export interface SectionProps {
  draft: Settings;
  set: SetSetting;
  rev: number;
}

const json = (x: unknown): string => JSON.stringify(x);

/** Розділи `a`, що відрізняються від `b`. */
function changed(a: Settings, b: Settings): Partial<Settings> {
  return Object.fromEntries(Object.entries(a).filter(([k, v]) => json(v) !== json(b[k as keyof Settings]))) as Partial<Settings>;
}

/** Налаштування, з якими розширення не працюватиме, не записуємо. */
function invalid(s: Settings): string | null {
  if (!s.workdays.some(Boolean)) return tr('Обери хоча б один робочий день');
  if (s.lunch.from > s.lunch.to) return tr('Обід: час «з» має бути раніше за «до»');
  return null;
}

/** Кеш, який залежить від змінених розділів. */
async function clearCaches(patch: Partial<Settings>): Promise<void> {
  if ('url' in patch || 'apiKey' in patch) return cacheClear();
  if ('rules' in patch || 'data' in patch) await cacheClear('entries:');
  if ('quickTasks' in patch || 'sprints' in patch) await cacheClear('quick:');
  if ('tasks' in patch || 'gitlab' in patch) await cacheClear('tasks:');
}

/** Чернетка налаштувань, яка зберігається сама. */
export function useAutosave(settings: Settings): Autosave {
  const [draft, setDraft] = useState(settings);
  const [history, setHistory] = useState<Settings[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  /** Остання записана чернетка — як набрано */
  const base = useRef(settings);
  /** Що лежить у сховищі (після міграції): за ним відрізняємо чужі зміни від своїх */
  const stored = useRef(json(settings));

  const dirty = Object.keys(changed(draft, base.current)).length > 0;
  const problem = invalid(draft);

  const write = async (next: Settings, remember: boolean): Promise<void> => {
    const before = base.current;
    const beforeStored = stored.current;
    const clean = migrateSettings(next);
    base.current = next;
    stored.current = json(clean);
    try {
      await saveSettings(clean);
    } catch (e) {
      base.current = before;
      stored.current = beforeStored;
      throw e;
    }
    setError(null);
    setHistory((h) => (remember ? [...h, before] : [...h]));
    await clearCaches(changed(next, before));
    await sendMessage({ type: 'settingsSaved' });
  };

  const save = (next: Settings, remember = true): void => {
    write(next, remember).catch((e: unknown) => setError(errorMessage(e)));
  };

  useEffect(() => {
    if (!dirty || problem) return;
    const t = setTimeout(() => save(draft), SAVE_DELAY);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  // Закрили вкладку чи пішли в майстер раніше, ніж минула пауза — дописуємо
  const saveRest = (): void => { if (dirty && !problem) save(draft); };
  const flush = useRef(saveRest);
  flush.current = saveRest;
  useEffect(() => {
    const now = (): void => flush.current();
    window.addEventListener('pagehide', now);
    return () => {
      window.removeEventListener('pagehide', now);
      now();
    };
  }, []);

  // Змінили ззовні (імпорт, інша вкладка) — беремо нове, а набране тут лишаємо поверх
  useEffect(() => {
    if (json(settings) === stored.current) return;
    const mine = changed(draft, base.current);
    base.current = settings;
    stored.current = json(settings);
    setDraft({ ...settings, ...mine });
    setHistory([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  const last = dirty ? base.current : history.at(-1);
  return {
    draft, problem: problem ?? error, rev,
    set: (key, value) => setDraft((d) => ({ ...d, [key]: value })),
    commit: async (patch) => {
      await write({ ...base.current, ...patch }, true);
      setDraft((d) => ({ ...d, ...patch }));
    },
    state: problem || error ? 'error' : dirty ? 'pending' : 'saved',
    retry: error && !problem ? () => save(draft) : null,
    undo: last ? () => {
      setDraft(last);
      setError(null);
      setRev((r) => r + 1);
      if (dirty) return; // ще не записано — досить прибрати з екрана
      setHistory((h) => h.slice(0, -1));
      save(last, false);
    } : null,
  };
}
