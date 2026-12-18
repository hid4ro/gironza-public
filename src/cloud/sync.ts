// Keeps the signed-in account's debates, saved speakers and genres in the shared Supabase.
//
// Each account has its own place on the device (see setAccountScope in ../storage), apart from
// what was saved signed out and from any other account that used this browser. Nothing saved
// signed out goes to an account unless the person chooses to move it (moveGuestData).
// The device copy is the one the app reads: the account's cloud copy is brought in before the
// app starts, and local changes are sent a few seconds after they settle.
import type { SupabaseClient, User } from '@supabase/supabase-js';
import {
  ACCOUNT_KEYS, getAccountScope, getLocalIn, getStored, getStoredIn, localState,
  onStoredChange, removeScope, removeStored, setAccountScope, setStored,
} from '../storage';
import { displayName, getRow, isCloudConfigured, putRow, RevisionConflict, signInWith, supabase, type Provider } from './supabase';
import { hasContent, mergeWorkspaces, normalizeWorkspace, sameWorkspace, type Workspace } from './workspace';

export type SyncPhase = 'off' | 'syncing' | 'saved' | 'error' | 'reload';

export interface GuestSummary { debates: number; speakers: number; genres: number }

export interface SyncStatus {
  configured: boolean;
  user: { id: string; name: string } | null;
  phase: SyncPhase;
  /** What was saved on this device signed out, while the person has not decided about it. */
  guest: GuestSummary | null;
}

let client: SupabaseClient | null = supabase;
/** Tests run the sync against a stand-in for Supabase. */
export function useClientForTests(stand_in: SupabaseClient | null) { client = stand_in; }

let status: SyncStatus = { configured: isCloudConfigured, user: null, phase: 'off', guest: null };
const listeners = new Set<() => void>();
const setStatus = (next: Partial<SyncStatus>) => {
  status = { ...status, ...next };
  listeners.forEach(listener => listener());
};
export const getSyncStatus = () => status;
export function subscribeSync(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// What this device last agreed with the cloud on, per account.
interface Meta { revision: string | null; dirty: boolean }
const metaKey = (userId: string) => `gironza-sync:${userId}`;
function readMeta(userId: string): Meta | null {
  try {
    const value = JSON.parse(localStorage.getItem(metaKey(userId)) ?? 'null');
    return value && typeof value === 'object' ? value as Meta : null;
  } catch {
    return null;
  }
}
function writeMeta(userId: string, meta: Meta) {
  try { localStorage.setItem(metaKey(userId), JSON.stringify(meta)); } catch { /* the next start reconciles again */ }
}
const guestChoiceKey = (userId: string) => `gironza-guest-kept:${userId}`;

/** The workspace of the current scope (the signed-in account, or signed out). */
async function readLocal(): Promise<Workspace> {
  return normalizeWorkspace({
    debate_state: await getStored('debate_state'),
    saved_participants: await getStored('saved_participants'),
    custom_genres: localState.getItem('custom_genres'),
  });
}

async function readGuest(): Promise<Workspace> {
  return normalizeWorkspace({
    debate_state: await getStoredIn(null, 'debate_state'),
    saved_participants: await getStoredIn(null, 'saved_participants'),
    custom_genres: getLocalIn(null, 'custom_genres'),
  });
}

let applying = false;
/** With `exact`, a workspace without a debate also removes the one on the device (used to undo). */
async function writeLocal(workspace: Workspace, exact = false) {
  applying = true;
  try {
    if (workspace.debate_state) await setStored('debate_state', workspace.debate_state);
    else if (exact) await removeStored('debate_state');
    await setStored('saved_participants', workspace.saved_participants);
    localState.setItem('custom_genres', JSON.stringify(workspace.custom_genres));
  } finally {
    applying = false;
  }
}

let user: { id: string } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | null = null;

/** Brings this account's cloud copy and its device copy together. Runs before the app reads storage. */
async function reconcile(userId: string, attempt = 0): Promise<void> {
  setStatus({ phase: 'syncing' });
  const remote = await getRow(userId, client);
  const local = await readLocal();
  const meta = readMeta(userId);
  if (!remote) {
    writeMeta(userId, { revision: await putRow(userId, local, null, client), dirty: false });
    return setStatus({ phase: 'saved' });
  }
  const cloud = normalizeWorkspace(remote.data);
  if (meta && meta.revision === remote.revision) {
    if (meta.dirty) writeMeta(userId, { revision: await putRow(userId, local, remote.revision, client), dirty: false });
    return setStatus({ phase: 'saved' });
  }
  // Only this account's own device copy is ever combined with its cloud copy.
  // Changed here and elsewhere: keep both, and this device's setup. Otherwise take the cloud copy.
  const next = (meta?.dirty || (!meta && hasContent(local))) ? mergeWorkspaces(cloud, local) : cloud;
  await writeLocal(next);
  if (sameWorkspace(next, cloud)) {
    writeMeta(userId, { revision: remote.revision, dirty: false });
    return setStatus({ phase: 'saved' });
  }
  try {
    writeMeta(userId, { revision: await putRow(userId, next, remote.revision, client), dirty: false });
  } catch (error) {
    if (error instanceof RevisionConflict && attempt < 2) return reconcile(userId, attempt + 1);
    writeMeta(userId, { revision: remote.revision, dirty: true });
    throw error;
  }
  setStatus({ phase: 'saved' });
}

/** Sends this device's copy. If another device saved in between, both are combined and the page asks to reload. */
async function push(userId: string) {
  const meta = readMeta(userId) ?? { revision: null, dirty: true };
  setStatus({ phase: 'syncing' });
  const local = await readLocal();
  try {
    writeMeta(userId, { revision: await putRow(userId, local, meta.revision, client), dirty: false });
    setStatus({ phase: 'saved' });
  } catch (error) {
    if (!(error instanceof RevisionConflict)) throw error;
    const remote = await getRow(userId, client);
    const merged = remote ? mergeWorkspaces(normalizeWorkspace(remote.data), local) : local;
    await writeLocal(merged);
    writeMeta(userId, { revision: await putRow(userId, merged, remote?.revision ?? null, client), dirty: false });
    // The screen still shows this device's copy; a reload shows the combined one.
    setStatus({ phase: 'reload' });
  }
}

function run(task: () => Promise<void>): Promise<void> {
  const next = (running ?? Promise.resolve()).then(task).catch(error => {
    console.error('Cloud sync failed', error);
    setStatus({ phase: 'error' });
  });
  running = next;
  return next;
}

/** Sends pending changes now (the 今すぐ同期 button, and before signing out). */
export function syncNow(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  const userId = user?.id;
  if (!userId || status.phase === 'reload') return Promise.resolve();
  return run(async () => {
    const meta = readMeta(userId);
    if (meta?.dirty) await push(userId);
    else await reconcileLive(userId);
  });
}

// While the app runs, a cloud copy that moved on cannot be shown without a reload.
async function reconcileLive(userId: string) {
  setStatus({ phase: 'syncing' });
  const remote = await getRow(userId, client);
  const meta = readMeta(userId);
  if (remote && remote.revision !== meta?.revision) {
    const merged = mergeWorkspaces(normalizeWorkspace(remote.data), await readLocal());
    await writeLocal(merged);
    writeMeta(userId, { revision: remote.revision, dirty: false });
    return setStatus({ phase: 'reload' });
  }
  setStatus({ phase: 'saved' });
}

onStoredChange(key => onLocalChange(key));
function onLocalChange(key: string) {
  if (applying || !user || !(ACCOUNT_KEYS as readonly string[]).includes(key) || status.phase === 'reload') return;
  const userId = user.id;
  writeMeta(userId, { revision: readMeta(userId)?.revision ?? null, dirty: true });
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), 2500);
}

async function refreshGuestSummary(userId: string) {
  let guest: GuestSummary | null = null;
  try {
    if (localStorage.getItem(guestChoiceKey(userId)) !== 'yes') {
      const workspace = await readGuest();
      if (hasContent(workspace)) {
        guest = {
          debates: (Array.isArray(workspace.debate_state?.history) ? workspace.debate_state!.history!.length : 0),
          speakers: workspace.saved_participants.length,
          genres: workspace.custom_genres.length,
        };
      }
    }
  } catch { /* nothing to offer */ }
  setStatus({ guest });
}

/**
 * Switches the device to this account and brings its cloud copy in. Nothing saved signed out
 * or by another account is read into it. Exported for the tests; the app calls startCloudSync.
 */
export async function enterAccount(next: { id: string }, name = 'ログイン中') {
  user = { id: next.id };
  setAccountScope(next.id);
  setStatus({ user: { id: next.id, name } });
  await run(() => reconcile(next.id));
  await refreshGuestSummary(next.id);
}

/** Moves what was saved signed out on this device into the signed-in account, then clears it there. */
export class MoveNotSaved extends Error {
  constructor() { super('The moved data could not be saved to the account'); }
}

/**
 * Moves what was saved signed out on this device into the signed-in account. The signed-out
 * copy is removed only after the account's copy, with it, has been saved to the cloud; if that
 * cannot be confirmed (sending failed, or the page must be reloaded first) it stays and this throws.
 */
export async function moveGuestData() {
  const userId = user?.id;
  if (!userId) return;
  // While the page waits for a reload, sending is held back, so nothing could be confirmed.
  if (status.phase === 'reload') throw new MoveNotSaved();
  const before = await readLocal();
  const beforeMeta = readMeta(userId);
  await writeLocal(mergeWorkspaces(before, await readGuest()));
  writeMeta(userId, { revision: beforeMeta?.revision ?? null, dirty: true });
  await syncNow();
  // 'reload' here means another device had saved: both were combined and that was saved, so it counts.
  const phase: SyncPhase = getSyncStatus().phase;
  const saved = (phase === 'saved' || phase === 'reload') && readMeta(userId)?.dirty === false;
  if (!saved) {
    // Not saved: the account goes back to how it was, and nothing has moved.
    await writeLocal(before, true);
    writeMeta(userId, { revision: readMeta(userId)?.revision ?? beforeMeta?.revision ?? null, dirty: beforeMeta?.dirty ?? false });
    throw new MoveNotSaved();
  }
  await removeScope(null);
  setStatus({ guest: null });
}

/** Leaves what was saved signed out on this device where it is, and stops asking. */
export function keepGuestData() {
  const userId = user?.id;
  if (userId) {
    try { localStorage.setItem(guestChoiceKey(userId), 'yes'); } catch { /* asks again next time */ }
  }
  setStatus({ guest: null });
}

/**
 * Sends what is pending, signs out on this device, and removes this account's copy from it.
 * Throws (and stays signed in) if the pending changes could not be saved first.
 * Exported for the tests; the app reloads afterwards so the screen shows the signed-out data.
 */
let leaving = false;
/** With `discardUnsent`, signs out even when the changes not yet sent cannot be sent (they are lost). */
export async function leaveAccount({ discardUnsent = false } = {}) {
  const userId = user?.id;
  if (!userId) return;
  leaving = true;
  try {
    await leave(userId, discardUnsent);
  } finally {
    leaving = false;
  }
}
export class UnsentChanges extends Error {
  constructor() { super('Changes on this device could not be sent'); }
}
async function leave(userId: string, discardUnsent: boolean) {
  if (status.phase !== 'reload') {
    await syncNow();
    if (!discardUnsent && (status.phase === 'error' || readMeta(userId)?.dirty)) throw new UnsentChanges();
  }
  if (client) {
    const { error } = await client.auth.signOut({ scope: 'local' }).catch(failure => ({ error: failure }));
    if (error && !discardUnsent) throw error;
    // Off line: forget the login on this device anyway.
    if (error) try { localStorage.removeItem('gironza-auth'); } catch { /* ignore */ }
  }
  await removeScope(userId);
  try { localStorage.removeItem(metaKey(userId)); } catch { /* ignore */ }
  user = null;
  setAccountScope(null);
  setStatus({ user: null, phase: 'off', guest: null });
}

export async function signOut(options?: { discardUnsent?: boolean }) {
  await leaveAccount(options);
  window.location.reload();
}

/**
 * A login that ran out (or was signed out in another tab) leaves that account's copy on the
 * device. Copies with nothing waiting to be sent are already in the cloud, so they are removed;
 * one with unsent changes stays until that account signs in again and sends them.
 */
export async function removeLeftAccounts(keep: string | null) {
  let ids: string[] = [];
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key?.startsWith('gironza-sync:')) ids.push(key.slice('gironza-sync:'.length));
    }
  } catch {
    return;
  }
  for (const id of ids) {
    if (id === keep || readMeta(id)?.dirty) continue;
    await removeScope(id);
    try { localStorage.removeItem(metaKey(id)); } catch { /* ignore */ }
  }
}

// A page that no longer matches the login reloads, but only once in a row: if the saved login
// still disagrees after that, the page stays as it is rather than reloading again and again.
const RELOAD_MARK = 'gironza-auth-reload';
let reloading = false;
function reloadOnce(): boolean {
  try {
    if (sessionStorage.getItem(RELOAD_MARK)) return false;
    sessionStorage.setItem(RELOAD_MARK, '1');
  } catch {
    return false;
  }
  reloading = true;
  window.location.reload();
  return true;
}

// Who the saved login belongs to, read without waiting for the network.
function storedLoginUser(): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem('gironza-auth') ?? 'null');
    const id = saved?.user?.id;
    return typeof id === 'string' ? id : null;
  } catch {
    return null;
  }
}

/** Call once before the app renders. Never throws; gives up waiting after a few seconds. */
export async function startCloudSync(): Promise<void> {
  if (!supabase) return;
  // Pick the account's place on the device before anything reads storage.
  const savedLogin = storedLoginUser();
  setAccountScope(savedLogin);
  await removeLeftAccounts(savedLogin);
  let rendered = false;
  const start = (async () => {
    const { data } = await supabase.auth.getSession();
    // The login came back with ?code=…; leave a clean address behind.
    const address = new URL(window.location.href);
    if (address.searchParams.has('code')) {
      address.searchParams.delete('code');
      window.history.replaceState(window.history.state, '', address.toString());
    }
    const signedIn = data.session?.user ?? null;
    if (!rendered) {
      if (!signedIn) return setAccountScope(null);
      await enterAccount(signedIn, displayName(signedIn));
      // Finished after the app had read storage: what is on screen is older than the device copy.
      if (rendered) setStatus({ phase: 'reload' });
      return;
    }
    // Slow start: the screen already shows the place picked from the saved login.
    if ((signedIn?.id ?? null) !== getAccountScope()) {
      if (reloadOnce()) return;
      // Did not settle after a reload: stop following the login on this page.
      user = null;
      return setStatus({ user: null, phase: 'off' });
    }
    if (signedIn) {
      user = { id: signedIn.id };
      setStatus({ user: { id: signedIn.id, name: displayName(signedIn) } });
      await run(() => reconcileLive(signedIn.id));
      await refreshGuestSummary(signedIn.id);
    }
  })().catch(error => {
    console.error('Cloud sync could not start', error);
    if (user) setStatus({ phase: 'error' });
  });
  await Promise.race([start, new Promise(resolve => setTimeout(resolve, 6000))]);
  rendered = true;
  // Settled without needing another reload: the next mismatch may reload again.
  void start.then(() => {
    if (reloading) return;
    try { sessionStorage.removeItem(RELOAD_MARK); } catch { /* ignore */ }
  });

  supabase.auth.onAuthStateChange((event, session) => {
    if (leaving) return;
    // Another tab signed out or in: this page's data no longer matches.
    if (event === 'SIGNED_OUT' && getAccountScope()) reloadOnce();
    else if (session?.user && session.user.id !== getAccountScope()) reloadOnce();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer) void syncNow();
  });
}

export { signInWith, type Provider };
