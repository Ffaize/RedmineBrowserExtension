import { useCallback, useEffect, useState } from 'react';
import type { Issue } from '../types/redmine';
import type { Absence } from '../lib/absences';
import { getIssuesByIds } from '../lib/data';
import type { OkMarks, Settings } from '../lib/settings';
import { loadAbsences, loadOkMarks, loadPinned, loadSettings, onStorageChanged, togglePinned } from '../lib/storage';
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

/** Відпустки й відсутності з автооновленням. */
export function useAbsences(): Absence[] {
  const [list, setList] = useState<Absence[]>([]);
  useEffect(() => {
    const load = async (): Promise<void> => setList(await loadAbsences());
    void load();
    return onStorageChanged((keys) => {
      if (keys.includes('absences')) void load();
    });
  }, []);
  return list;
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

/** Закріплені задачі з автооновленням (null — ще не завантажено). */
export function usePinned(): { pinned: number[] | null; toggle: (id: number) => void } {
  const [pinned, setPinned] = useState<number[] | null>(null);
  useEffect(() => {
    const load = async (): Promise<void> => setPinned(await loadPinned());
    void load();
    return onStorageChanged((keys) => {
      if (keys.includes('pinned')) void load();
    });
  }, []);
  const toggle = useCallback((id: number) => void togglePinned(id), []);
  return { pinned, toggle };
}

/** Закріплені задачі з Redmine у порядку закріплення; відкріплена зникає одразу, без очікування запиту. */
export function usePinnedIssues(s: Settings, pinned: number[] | null): Issue[] {
  const [issues, setIssues] = useState<Issue[]>([]);
  const key = (pinned ?? []).join(',');
  useEffect(() => {
    const ids = key === '' ? [] : key.split(',').map(Number);
    getIssuesByIds(s, ids)
      .then((list) => {
        const byId = new Map(list.map((i) => [i.id, i]));
        setIssues(ids.map((id) => byId.get(id)).filter((i): i is Issue => i !== undefined));
      })
      .catch(() => setIssues([]));
  }, [s, key]);
  // issues непорожні лише після завантаження pinned
  return issues.filter((i) => (pinned as number[]).includes(i.id));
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
