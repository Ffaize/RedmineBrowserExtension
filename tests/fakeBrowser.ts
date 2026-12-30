/**
 * Фейковий `browser` для тестів (замість `wxt/browser`).
 * Пам'ять storage.local, лічильники викликів, керовані відповіді permissions.
 */
import { vi } from 'vitest';

type Listener<A extends unknown[]> = (...args: A) => unknown;

function event<A extends unknown[]>() {
  const listeners = new Set<Listener<A>>();
  return {
    addListener: (l: Listener<A>) => void listeners.add(l),
    removeListener: (l: Listener<A>) => void listeners.delete(l),
    hasListener: (l: Listener<A>) => listeners.has(l),
    fire: (...args: A) => [...listeners].map((l) => l(...args)),
    listeners,
  };
}

export interface StorageChange {
  oldValue?: unknown;
  newValue?: unknown;
}

function createFake() {
  let store: Record<string, unknown> = {};
  const onChanged = event<[Record<string, StorageChange>, string]>();
  const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

  const local = {
    get: vi.fn(async (keys: string | string[] | null) => {
      if (keys === null) return clone(store);
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) if (k in store) out[k] = clone(store[k]);
      return out;
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      const changes: Record<string, StorageChange> = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: store[k], newValue: clone(v) };
        store[k] = clone(v);
      }
      onChanged.fire(changes, 'local');
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      const changes: Record<string, StorageChange> = {};
      for (const k of list) {
        changes[k] = { oldValue: store[k] };
        delete store[k];
      }
      onChanged.fire(changes, 'local');
    }),
  };

  const fake = {
    storage: { local, onChanged },
    runtime: {
      sendMessage: vi.fn(async (_msg: unknown) => undefined),
      getURL: vi.fn((p: string) => `chrome-extension://test${p}`),
      openOptionsPage: vi.fn(async () => undefined),
      onMessage: event<[msg: unknown, sender?: unknown, sendResponse?: (reply: unknown) => void]>(),
      onInstalled: event<[{ reason: string }]>(),
      onStartup: event<[]>(),
    },
    alarms: {
      create: vi.fn(async (_name: string, _info: unknown) => undefined),
      clearAll: vi.fn(async () => true),
      onAlarm: event<[{ name: string }]>(),
    },
    action: {
      setBadgeText: vi.fn(async (_d: { text: string }) => undefined),
      setBadgeBackgroundColor: vi.fn(async (_d: { color: string }) => undefined),
      setTitle: vi.fn(async (_d: { title: string }) => undefined),
      openPopup: vi.fn(async () => undefined),
    },
    commands: {
      onCommand: event<[string]>(),
    },
    windows: {
      create: vi.fn(async (_o: unknown) => ({ id: 2 })),
    },
    scripting: {
      registered: [] as { id: string; matches: string[]; js: string[] }[],
      getRegisteredContentScripts: vi.fn(async (f?: { ids: string[] }) => fake.scripting.registered.filter((s) => !f || f.ids.includes(s.id))),
      registerContentScripts: vi.fn(async (list: { id: string; matches: string[]; js: string[] }[]) => { fake.scripting.registered.push(...list); }),
      unregisterContentScripts: vi.fn(async (f: { ids: string[] }) => {
        fake.scripting.registered = fake.scripting.registered.filter((s) => !f.ids.includes(s.id));
      }),
    },
    notifications: {
      create: vi.fn(async (id: string, _o: unknown) => id),
      clear: vi.fn(async (_id: string) => true),
      onClicked: event<[string]>(),
    },
    tabs: {
      create: vi.fn(async (_o: { url: string }) => ({ id: 1 })),
    },
    permissions: {
      request: vi.fn(async (_p: { origins: string[] }) => true),
    },
    /** Тестові хелпери */
    _store: () => store,
    _reset: () => {
      store = {};
    },
  };
  return fake;
}

export const fakeBrowser = createFake();

export function resetFakeBrowser(): void {
  fakeBrowser._reset();
  vi.clearAllMocks();
  fakeBrowser.storage.onChanged.listeners.clear();
  fakeBrowser.runtime.onMessage.listeners.clear();
  fakeBrowser.runtime.onInstalled.listeners.clear();
  fakeBrowser.runtime.onStartup.listeners.clear();
  fakeBrowser.alarms.onAlarm.listeners.clear();
  fakeBrowser.notifications.onClicked.listeners.clear();
  fakeBrowser.commands.onCommand.listeners.clear();
  fakeBrowser.scripting.registered = [];
  fakeBrowser.action.openPopup.mockImplementation(async () => undefined);
  fakeBrowser.permissions.request.mockImplementation(async () => true);
  fakeBrowser.runtime.sendMessage.mockImplementation(async () => undefined);
}
