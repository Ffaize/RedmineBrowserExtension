import { useCallback, useEffect, useState } from 'react';
import type { OkMarks, Settings } from '../lib/settings';
import { loadOkMarks, loadSettings, onStorageChanged } from '../lib/storage';
import { getLang } from '../lib/i18n';

/** Налаштування з автооновленням при зміні storage. */
export function useSettings(): { settings: Settings | null; reload: () => Promise<void> } {
  const [settings, setSettings] = useState<Settings | null>(null);
  const reload = useCallback(async () => {
    const s = await loadSettings();
    document.documentElement.lang = getLang();
    setSettings(s);
  }, []);
  useEffect(() => {
    void reload();
    return onStorageChanged((keys) => {
      if (keys.includes('settings')) void reload();
    });
  }, [reload]);
  return { settings, reload };
}

export function useOkMarks(): OkMarks {
  const [marks, setMarks] = useState<OkMarks>({});
  useEffect(() => {
    const load = async (): Promise<void> => setMarks(await loadOkMarks());
    void load();
    return onStorageChanged((keys) => {
      if (keys.includes('okMarks')) void load();
    });
  }, []);
  return marks;
}

/** Застосовує тему (клас `dark` на <html>). */
export function useTheme(theme: Settings['view']['theme'] | undefined): void {
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = (): void => {
      const dark = theme === 'dark' || ((theme ?? 'system') === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

/** Затримка значення (для пошуку). */
export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return v;
}
