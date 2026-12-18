import { clear, createStore, del, get, set } from 'idb-keyval';
import { IS_DEMO } from './mode';

// The demo and the app never share saved data: demo keys start with `demo:`
// and the demo's IndexedDB database name ends in `-demo`.
const prefix = IS_DEMO ? 'demo:' : '';
const store = IS_DEMO ? createStore('keyval-store-demo', 'keyval') : undefined;
let resetting = false;

// While someone is signed in, the debates, saved speakers and genres live under that account
// (`acct:<user id>:` in front of the key), apart from what was saved signed out and from any
// other account on this browser. Keys, AI connections, consent and the tutorial flag stay per device.
export const ACCOUNT_KEYS = ['debate_state', 'saved_participants', 'custom_genres'] as const;
let accountId: string | null = null;
export const getAccountScope = () => accountId;
export function setAccountScope(id: string | null) { accountId = id; }
const isAccountKey = (key: string) => (ACCOUNT_KEYS as readonly string[]).includes(key);
const keyFor = (key: string, account: string | null = accountId) =>
  prefix + (account && isAccountKey(key) ? `acct:${account}:` : '') + key;

/** Reads what was saved signed out (or under another scope) without switching to it. */
export const getStoredIn = <T>(account: string | null, key: string) => get<T>(keyFor(key, account), store);
export const getLocalIn = (account: string | null, key: string) => {
  try { return localStorage.getItem(keyFor(key, account)); } catch { return null; }
};
/** Removes this scope's debates, saved speakers and genres from the device. */
export async function removeScope(account: string | null) {
  for (const key of ACCOUNT_KEYS) {
    await del(keyFor(key, account), store);
    try { localStorage.removeItem(keyFor(key, account)); } catch { /* ignore */ }
  }
}

// Lets the cloud sync hear when a saved thing changes (see src/cloud/sync.ts).
type ChangeListener = (key: string) => void;
const listeners = new Set<ChangeListener>();
export function onStoredChange(listener: ChangeListener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const notify = (key: string) => listeners.forEach(listener => listener(key));

export const getStored = <T>(key: string) => get<T>(keyFor(key), store);
export const removeStored = (key: string) => del(keyFor(key), store);
export const setStored = (key: string, value: unknown) =>
  resetting ? Promise.resolve() : set(keyFor(key), value, store).then(() => notify(key));

export const localState = {
  getItem: (key: string) => {
    try {
      return localStorage.getItem(keyFor(key));
    } catch {
      return null;
    }
  },
  setItem: (key: string, value: string) => {
    if (resetting) return;
    try {
      localStorage.setItem(keyFor(key), value);
    } catch {
      // Storage can be unavailable (private windows); the app still runs.
    }
    notify(key);
  },
  removeItem: (key: string) => {
    try {
      localStorage.removeItem(keyFor(key));
    } catch {
      // ignore
    }
  },
};

/** Deletes everything this mode saved on the device, then reloads. */
export async function resetSavedData() {
  resetting = true;
  try {
    await clear(store);
    for (const key of Object.keys(localStorage)) {
      const isDemoKey = key.startsWith('demo:');
      if (IS_DEMO ? isDemoKey : !isDemoKey) localStorage.removeItem(key);
    }
    window.location.reload();
  } catch (error) {
    resetting = false;
    throw error;
  }
}
