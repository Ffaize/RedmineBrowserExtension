import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { X } from './icons';
import { tr } from '../lib/i18n';

export interface ToastOptions {
  text: string;
  /** Дія «Скасувати» */
  undo?: () => Promise<void> | void;
  /** Тривалість, мс */
  duration?: number;
  tone?: 'default' | 'error';
}

interface ToastState extends ToastOptions {
  id: number;
}

const Ctx = createContext<(t: ToastOptions) => void>(() => undefined);

export function useToast(): (t: ToastOptions) => void {
  return useContext(Ctx);
}

export function ToastProvider({ children }: { children: ReactNode }): ReactElement {
  const [toast, setToast] = useState<ToastState | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const show = useCallback((t: ToastOptions) => {
    seq.current += 1;
    setBusy(false);
    setToast({ ...t, id: seq.current });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = window.setTimeout(() => setToast(null) /* при зміні toast cleanup скасовує таймер */, toast.duration ?? 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const onUndo = async (undo: () => Promise<void> | void): Promise<void> => {
    setBusy(true);
    try {
      await undo();
      setToast(null);
    } catch (e) {
      show({ text: e instanceof Error ? e.message : tr('Не вдалося скасувати'), tone: 'error' });
    }
  };

  return (
    <Ctx.Provider value={show}>
      {children}
      {toast && (
        <div className="pointer-events-none fixed inset-x-3 bottom-3 z-50 flex justify-center" role="status" aria-live="polite">
          <div
            key={toast.id}
            className={`anim-toast pointer-events-auto relative flex w-full max-w-[420px] items-center gap-3 overflow-hidden rounded-2xl px-4 py-3 text-[13px] shadow-xl ring-1 ${
              toast.tone === 'error' ? 'bg-bad-bg text-bad ring-bad/20' : 'bg-elevated text-fg ring-line'
            }`}
          >
            <span className="grow">{toast.text}</span>
            {toast.undo && (
              <button type="button" disabled={busy} onClick={() => void onUndo(toast.undo as () => Promise<void> | void)} className="press -my-1 shrink-0 rounded-lg px-2 py-1 font-semibold text-accent hover:bg-accent-bg cursor-pointer disabled:opacity-60">{tr('Скасувати§дію')}</button>
            )}
            <button
              type="button" aria-label={tr('Закрити')} title={tr('Закрити')} onClick={() => setToast(null)}
              className={`press -my-1 -mr-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg cursor-pointer ${
                toast.tone === 'error' ? 'text-bad/70 hover:bg-bad/10 hover:text-bad' : 'text-muted hover:bg-hover hover:text-fg'
              }`}
            >
              <X size={14} />
            </button>
            <span
              key={toast.id}
              className="absolute inset-x-0 bottom-0 h-[2px] origin-left bg-accent/50"
              style={{ animation: `shrink ${(toast.duration ?? 5000) / 1000}s linear forwards` }}
            />
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}
