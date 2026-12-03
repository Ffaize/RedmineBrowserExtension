import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';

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
      show({ text: e instanceof Error ? e.message : 'Не вдалося скасувати', tone: 'error' });
    }
  };

  return (
    <Ctx.Provider value={show}>
      {children}
      {toast && (
        <div className="pointer-events-none fixed inset-x-3 bottom-3 z-50 flex justify-center" role="status" aria-live="polite">
          <div
            key={toast.id}
            className={`anim-toast pointer-events-auto relative flex w-full max-w-[420px] items-center gap-3 overflow-hidden rounded-xl px-4 py-3 text-[13px] shadow-lg ${
              toast.tone === 'error' ? 'bg-bad text-white' : 'bg-fg text-bg'
            }`}
          >
            <span className="grow">{toast.text}</span>
            {toast.undo && (
              <button type="button" disabled={busy} onClick={() => void onUndo(toast.undo as () => Promise<void> | void)} className="shrink-0 font-semibold text-accent-2 cursor-pointer disabled:opacity-60">
                Скасувати
              </button>
            )}
            <span
              key={toast.id}
              className="absolute inset-x-0 bottom-0 h-[3px] origin-left bg-accent"
              style={{ animation: `shrink ${(toast.duration ?? 5000) / 1000}s linear forwards` }}
            />
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}
