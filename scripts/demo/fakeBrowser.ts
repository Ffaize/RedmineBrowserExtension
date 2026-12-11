/**
 * Demo: in-memory заміна `wxt/browser` для звичайної вкладки (alias у vite.config.ts).
 * Лише API, які викликають popup / налаштування / дашборд.
 */

type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>;
type ChangeListener = (changes: Changes, area: string) => void;

const store: Record<string, unknown> = {};
const listeners = new Set<ChangeListener>();
const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

function fire(changes: Changes): void {
  for (const l of listeners) l(changes, 'local');
}

/** Шлях сторінки розширення → сторінка demo (`/dashboard.html` → `/scripts/demo/dashboard.html`). */
function pageUrl(path: string): string {
  return `/scripts/demo${path.startsWith('/') ? path : `/${path}`}${location.search}`;
}

export const browser = {
  storage: {
    local: {
      async get(keys: string | string[] | null): Promise<Record<string, unknown>> {
        if (keys === null) return clone(store);
        const out: Record<string, unknown> = {};
        for (const k of Array.isArray(keys) ? keys : [keys]) if (k in store) out[k] = clone(store[k]);
        return out;
      },
      async set(items: Record<string, unknown>): Promise<void> {
        const changes: Changes = {};
        for (const [k, v] of Object.entries(items)) {
          changes[k] = { oldValue: store[k], newValue: clone(v) };
          store[k] = clone(v);
        }
        fire(changes);
      },
      async remove(keys: string | string[]): Promise<void> {
        const changes: Changes = {};
        for (const k of Array.isArray(keys) ? keys : [keys]) {
          changes[k] = { oldValue: store[k] };
          delete store[k];
        }
        fire(changes);
      },
    },
    onChanged: {
      addListener: (l: ChangeListener): void => void listeners.add(l),
      removeListener: (l: ChangeListener): void => void listeners.delete(l),
    },
  },
  runtime: {
    getURL: (path: string): string => pageUrl(path),
    sendMessage: async (_msg: unknown): Promise<undefined> => undefined,
    openOptionsPage: async (): Promise<void> => void window.open(pageUrl('/options.html'), '_blank'),
  },
  tabs: {
    create: async ({ url }: { url: string }): Promise<{ id: number }> => {
      window.open(url, '_blank');
      return { id: 1 };
    },
  },
  permissions: {
    request: async (_p: { origins: string[] }): Promise<boolean> => true,
  },
};

/** Початкові дані сховища (до рендеру сторінки). */
export function seedStorage(items: Record<string, unknown>): void {
  Object.assign(store, clone(items));
}
