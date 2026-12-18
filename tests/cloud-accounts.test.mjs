// Login and sync, run against a stand-in for Supabase that only lets each account see its own
// row (as the row level security in supabase/schema.sql does). Checks that one account's data
// never reaches another account on the same browser, that what was saved signed out stays put
// unless the person moves it, and that the same account on another device gets its data.
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'tsx/esm/api';

// The browser storage the app uses.
const memory = new Map();
globalThis.localStorage = {
  getItem: key => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
  clear: () => memory.clear(),
  key: index => [...memory.keys()][index] ?? null,
  get length() { return memory.size; },
};

register();
const { clear } = await import('idb-keyval');
const storage = await import('../src/storage.ts');
const sync = await import('../src/cloud/sync.ts');

// One table, p03_state. A client is signed in as one user and only reaches that user's row.
const table = new Map();
let tick = Date.parse('2026-12-15T00:00:00Z');
function clientFor(uid) {
  const query = (op, values) => {
    const filters = {};
    const chain = {
      select: () => chain,
      eq: (column, value) => { filters[column] = value; return chain; },
      async maybeSingle() {
        const row = table.get(uid);
        if (op === 'select') return { data: row ? { data: structuredClone(row.data), updated_at: row.updated_at } : null, error: null };
        if (op === 'insert') {
          assert.equal(values.user_id, uid, 'writes only its own row');
          if (row) return { data: null, error: { code: '23505' } };
          const updated_at = new Date(++tick).toISOString();
          table.set(uid, { data: structuredClone(values.data), updated_at });
          return { data: { updated_at }, error: null };
        }
        // update … where user_id = ? and updated_at = ?
        assert.equal(filters.user_id, uid, 'writes only its own row');
        if (!row || row.updated_at !== filters.updated_at) return { data: null, error: null };
        const updated_at = new Date(++tick).toISOString();
        table.set(uid, { data: structuredClone(values.data), updated_at });
        return { data: { updated_at }, error: null };
      },
    };
    return chain;
  };
  return {
    from: name => {
      assert.equal(name, 'p03_state');
      return { select: () => query('select'), insert: values => query('insert', values), update: values => query('update', values) };
    },
    auth: { signOut: async () => ({ error: null }) },
  };
}

const session = (id, topic, timestamp) => ({ id, topic, participants: [], messages: [], timestamp, currentTurnIndex: 0, model: 'm' });
const debate = (topic, ...history) => ({ topic, participants: [], messages: [], history });
const historyIds = workspace => (workspace?.debate_state?.history ?? []).map(item => item.id).sort();

async function signIn(uid) {
  sync.useClientForTests(clientFor(uid));
  await sync.enterAccount({ id: uid });
  assert.equal(sync.getSyncStatus().phase, 'saved');
}

async function newDevice() {
  await clear();
  memory.clear();
  storage.setAccountScope(null);
}

test('accounts on one browser stay apart, and the same account follows to another device', async () => {
  await newDevice();

  // Used signed out first.
  await storage.setStored('debate_state', debate('ログイン前の議題', session('guest-1', 'ログイン前', 1)));
  await storage.setStored('saved_participants', [{ id: 'g', name: 'ログイン前の人', role: '', personality: '' }]);

  // A signs in: nothing from before is sent, and A is asked about it instead.
  await signIn('user-a');
  assert.deepEqual(historyIds(table.get('user-a').data), []);
  assert.deepEqual(table.get('user-a').data.saved_participants, []);
  assert.deepEqual(sync.getSyncStatus().guest, { debates: 1, speakers: 1, genres: 0 });

  // A's own debate goes to A's row.
  await storage.setStored('debate_state', debate('Aの議題', session('a-1', 'Aの議論', 2)));
  await sync.syncNow();
  assert.deepEqual(historyIds(table.get('user-a').data), ['a-1']);

  // A signs out: A's copy leaves the device, what was there signed out is back.
  await sync.leaveAccount();
  assert.equal(storage.getAccountScope(), null);
  assert.deepEqual((await storage.getStored('debate_state')).history.map(s => s.id), ['guest-1']);
  assert.equal(await storage.getStoredIn('user-a', 'debate_state'), undefined);

  // B signs in on the same browser: none of A's data, none of the signed-out data.
  await signIn('user-b');
  assert.deepEqual(historyIds(table.get('user-b').data), []);
  assert.deepEqual(table.get('user-b').data.saved_participants, []);
  assert.equal(await storage.getStored('debate_state'), undefined);
  await storage.setStored('saved_participants', [{ id: 'b', name: 'Bの人', role: '', personality: '' }]);
  await sync.syncNow();
  assert.deepEqual(historyIds(table.get('user-a').data), ['a-1']);
  assert.deepEqual(table.get('user-a').data.saved_participants, []);
  await sync.leaveAccount();

  // A on another device gets A's debate, and only A's.
  await newDevice();
  await signIn('user-a');
  assert.deepEqual((await storage.getStored('debate_state')).history.map(s => s.id), ['a-1']);
  assert.deepEqual(await storage.getStored('saved_participants'), []);
  assert.equal(sync.getSyncStatus().guest, null);
  await sync.leaveAccount();
});

test('what was saved signed out moves to the account only when the person chooses to', async () => {
  await newDevice();
  table.clear();
  await storage.setStored('debate_state', debate('ログイン前の議題', session('guest-1', 'ログイン前', 1)));

  await signIn('user-a');
  sync.keepGuestData();
  assert.equal(sync.getSyncStatus().guest, null);
  assert.deepEqual(historyIds(table.get('user-a').data), []);
  await sync.leaveAccount();

  // Kept: still there signed out, and not offered to A again.
  assert.deepEqual((await storage.getStored('debate_state')).history.map(s => s.id), ['guest-1']);
  await signIn('user-a');
  assert.equal(sync.getSyncStatus().guest, null);
  await sync.leaveAccount();

  // B is asked, and moves it: it reaches B's row and leaves the signed-out place.
  await signIn('user-b');
  assert.equal(sync.getSyncStatus().guest.debates, 1);
  await sync.moveGuestData();
  assert.deepEqual(historyIds(table.get('user-b').data), ['guest-1']);
  assert.equal(await storage.getStoredIn(null, 'debate_state'), undefined);
  assert.deepEqual(historyIds(table.get('user-a').data), []);
  await sync.leaveAccount();
});

test('a login that ran out leaves nothing behind that was already sent', async () => {
  await newDevice();
  table.clear();
  await signIn('user-a');
  await storage.setStored('debate_state', debate('Aの議題', session('a-1', 'Aの議論', 2)));
  await sync.syncNow();
  // A's login ran out: no sign-out ran, so A's copy is still on the device.
  storage.setAccountScope(null);
  await signIn('user-b');
  await storage.setStored('saved_participants', [{ id: 'b', name: 'Bの人', role: '', personality: '' }]);
  // B's change is not sent yet (offline), and B's login runs out too.
  memory.set('gironza-sync:user-b', JSON.stringify({ revision: null, dirty: true }));
  storage.setAccountScope(null);

  await sync.removeLeftAccounts(null);
  assert.equal(await storage.getStoredIn('user-a', 'debate_state'), undefined, 'sent, so removed');
  assert.equal(memory.has('gironza-sync:user-a'), false);
  assert.equal((await storage.getStoredIn('user-b', 'saved_participants')).length, 1, 'unsent, so kept for B');
});

test('signing out with changes that cannot be sent asks first, and can drop them', async () => {
  await newDevice();
  table.clear();
  await signIn('user-a');
  const offline = clientFor('user-a');
  offline.from = () => { throw new Error('offline'); };
  offline.auth.signOut = async () => ({ error: new Error('offline') });
  sync.useClientForTests(offline);
  await storage.setStored('debate_state', debate('送れない議題', session('a-2', '送れない', 3)));

  await assert.rejects(sync.leaveAccount(), sync.UnsentChanges);
  assert.equal(storage.getAccountScope(), 'user-a', 'still signed in');
  assert.equal((await storage.getStored('debate_state')).topic, '送れない議題');

  memory.set('gironza-auth', '{"user":{"id":"user-a"}}');
  await sync.leaveAccount({ discardUnsent: true });
  assert.equal(storage.getAccountScope(), null);
  assert.equal(await storage.getStoredIn('user-a', 'debate_state'), undefined);
  assert.equal(memory.has('gironza-auth'), false);
});

test('moving what was saved signed out keeps it until the account has saved it', async () => {
  await newDevice();
  table.clear();
  await storage.setStored('debate_state', debate('ログイン前の議題', session('guest-1', 'ログイン前', 1)));
  await signIn('user-a');
  await storage.setStored('debate_state', debate('Aの議題', session('a-1', 'Aの議論', 2)));
  await sync.syncNow();

  // Another device saved in between: this page now waits for a reload, and sending is held back.
  const row = table.get('user-a');
  table.set('user-a', { ...row, updated_at: new Date(++tick).toISOString() });
  await storage.setStored('saved_participants', [{ id: 'a', name: 'Aの人', role: '', personality: '' }]);
  await sync.syncNow();
  assert.equal(sync.getSyncStatus().phase, 'reload');
  await assert.rejects(sync.moveGuestData(), sync.MoveNotSaved);
  assert.deepEqual((await storage.getStoredIn(null, 'debate_state')).history.map(s => s.id), ['guest-1'], 'kept signed out');
  assert.deepEqual(historyIds(table.get('user-a').data), ['a-1'], 'not in the account');
  assert.ok(sync.getSyncStatus().guest, 'still offered');
});

test('moving what was saved signed out keeps it when sending fails', async () => {
  await newDevice();
  table.clear();
  await storage.setStored('debate_state', debate('ログイン前の議題', session('guest-1', 'ログイン前', 1)));
  await signIn('user-a');
  const offline = clientFor('user-a');
  offline.from = () => { throw new Error('offline'); };
  sync.useClientForTests(offline);

  await assert.rejects(sync.moveGuestData(), sync.MoveNotSaved);
  assert.deepEqual((await storage.getStoredIn(null, 'debate_state')).history.map(s => s.id), ['guest-1'], 'kept signed out');
  assert.equal(await storage.getStored('debate_state'), undefined, 'the account copy went back');
  assert.deepEqual(historyIds(table.get('user-a').data), [], 'not in the account');

  // Back on line, moving works and only then the signed-out copy goes.
  sync.useClientForTests(clientFor('user-a'));
  await sync.moveGuestData();
  assert.deepEqual(historyIds(table.get('user-a').data), ['guest-1']);
  assert.equal(await storage.getStoredIn(null, 'debate_state'), undefined);
});

test('moving counts as saved when another device had saved and both were combined', async () => {
  await newDevice();
  table.clear();
  await storage.setStored('debate_state', debate('ログイン前の議題', session('guest-1', 'ログイン前', 1)));
  await signIn('user-a');
  // Another device saves a debate after this one signed in.
  table.set('user-a', { data: { ...table.get('user-a').data, debate_state: debate('別の端末', session('other-1', '別の端末', 5)) }, updated_at: new Date(++tick).toISOString() });

  await sync.moveGuestData();
  assert.equal(sync.getSyncStatus().phase, 'reload');
  assert.deepEqual(historyIds(table.get('user-a').data), ['guest-1', 'other-1']);
  assert.equal(await storage.getStoredIn(null, 'debate_state'), undefined, 'moved, so removed');
  assert.deepEqual((await storage.getStored('debate_state')).history.map(s => s.id).sort(), ['guest-1', 'other-1'], 'device copy matches the cloud');
});
