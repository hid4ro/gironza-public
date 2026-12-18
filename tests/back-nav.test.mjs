import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'tsx/esm/api';

register();
const { createBackNav, readLayers } = await import('../src/backNav.ts');

const settle = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms));

/** A browser history: entries with a state, and steps that arrive later as popstate. */
function fakeHistory(entries = [null], index = entries.length - 1) {
  const port = {
    entries, index, onPop: () => {}, stuck: false,
    get state() { return port.entries[port.index]; },
    get stacks() { return port.entries.map(readLayers); },
    pushState(state) { port.entries = [...port.entries.slice(0, port.index + 1), state]; port.index += 1; },
    replaceState(state) { port.entries[port.index] = state; },
    go(delta) {
      if (port.stuck) return;
      setTimeout(() => {
        const next = port.index + delta;
        if (next < 0 || next >= port.entries.length) return;
        port.index = next;
        port.onPop(port.state);
      }, 0);
    },
  };
  return port;
}

/** The app's screens: a set of open layers, which the navigation is told about like the hook does. */
function fakeApp(port, canReopen = ['debate', 'history', 'settings']) {
  const nav = createBackNav(port, 40);
  port.onPop = state => nav.pop(state);
  const open = new Set();
  const tell = key => nav.set(key, {
    open: open.has(key),
    close: () => { open.delete(key); tell(key); },
    reopen: canReopen.includes(key) ? () => { open.add(key); tell(key); } : undefined,
  });
  return {
    get open() { return [...open]; },
    /** Shows exactly these layers (in one go, like one render); with none, the setup screen alone. */
    put(...keys) {
      const changed = [...new Set(['debate', ...open, ...keys])];
      open.clear();
      keys.forEach(key => open.add(key));
      changed.forEach(tell);
    },
    show: async (...keys) => { keys.forEach(key => { open.add(key); tell(key); }); await settle(); },
    back: async () => { port.go(-1); await settle(); },
    forward: async () => { port.go(1); await settle(); },
  };
}

test('the first screen takes over the entry it was opened on; each screen and dialog adds one', async () => {
  const port = fakeHistory();
  const app = fakeApp(port);
  app.put();
  await settle();
  assert.deepEqual(port.stacks, [[]]);
  await app.show('debate');
  await app.show('settings');
  assert.deepEqual(port.stacks, [[], ['debate'], ['debate', 'settings']]);
  assert.equal(port.index, 2);
});

test('back closes the dialog first, then the screen, then leaves the app', async () => {
  const port = fakeHistory(['the page before', null]);
  const app = fakeApp(port);
  await app.show('debate');
  await app.show('profile');
  await app.back();
  assert.deepEqual(app.open, ['debate']);
  await app.back();
  assert.deepEqual(app.open, []);
  assert.equal(port.index, 1, 'on the app\'s first entry');
  assert.equal(port.entries.length, 4, 'nothing was added on the way back');
  await app.back();
  assert.equal(port.index, 0, 'the next back leaves the app');
});

test('forward brings back what can be reopened and steps over what cannot', async () => {
  const port = fakeHistory();
  const app = fakeApp(port);
  await app.show('debate');
  await app.show('settings');
  await app.back();
  await app.back();
  await app.forward();
  await app.forward();
  assert.deepEqual(app.open, ['debate', 'settings']);
  assert.equal(port.index, 2);

  app.put('debate', 'profile');
  await settle();
  assert.deepEqual(port.stacks, [[], ['debate'], ['debate', 'profile']]);
  await app.back();
  await app.forward();
  assert.deepEqual(app.open, ['debate'], 'the profile does not come back');
  assert.equal(port.index, 1, 'and its entry is stepped over');
});

test('closing with the dialog\'s own button leaves no entry behind', async () => {
  const port = fakeHistory();
  const app = fakeApp(port);
  await app.show('history');
  app.put();
  await settle();
  assert.equal(port.index, 0);
  assert.deepEqual(app.open, []);
  // Closed, and another one opened before the step back has arrived.
  await app.show('settings');
  app.put();
  await Promise.resolve();
  app.put('history');
  await settle();
  assert.deepEqual(port.stacks, [[], ['history']]);
  assert.equal(port.index, 1);
  await app.back();
  assert.deepEqual(app.open, []);
  assert.equal(port.index, 0);
});

test('one screen replacing another keeps one entry; several closing at once step back together', async () => {
  const port = fakeHistory();
  const app = fakeApp(port);
  // 履歴から議論を開く: the history dialog closes and the debate opens in one go.
  await app.show('history');
  app.put('debate');
  await settle();
  assert.deepEqual(port.stacks, [[], ['debate']]);
  // 設定 → 使い方: settings and the debate close, then the tour opens.
  await app.show('settings');
  app.put();
  await settle();
  assert.equal(port.index, 0);
  await app.show('tour');
  assert.deepEqual(port.stacks, [[], ['tour']]);
  // A dialog under an open one gets its entry underneath.
  await app.show('history');
  assert.deepEqual(port.stacks, [[], ['history'], ['history', 'tour']]);
  await app.back();
  assert.deepEqual(app.open, ['history']);
});

test('a reload in the middle goes back to the app\'s first entry', async () => {
  const port = fakeHistory();
  const before = fakeApp(port);
  await before.show('debate');
  await before.show('settings');
  // Reloaded: the same entries, a new app showing the setup screen.
  const app = fakeApp(port);
  app.put();
  await settle();
  assert.equal(port.index, 0);
  assert.deepEqual(app.open, []);
  await app.show('history');
  assert.deepEqual(port.stacks, [[], ['history']]);
});

test('if the browser never steps back, counting starts again from the current entry', async () => {
  const port = fakeHistory();
  const app = fakeApp(port);
  await app.show('debate');
  await app.show('settings');
  port.stuck = true;
  app.put();
  await settle(80);
  assert.equal(port.index, 2);
  assert.deepEqual(readLayers(port.state), []);
  port.stuck = false;
  await app.show('history');
  assert.deepEqual(readLayers(port.state), ['history']);
  await app.back();
  assert.deepEqual(app.open, []);
  assert.equal(port.index, 2);
});

test('entries of other code are read as not ours', () => {
  assert.equal(readLayers(null), null);
  assert.equal(readLayers({ key: 'x' }), null);
  assert.deepEqual(readLayers({ gironzaLayers: ['settings', 'unknown', 'debate'] }), ['debate', 'settings']);
});
