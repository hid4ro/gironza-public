import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'tsx/esm/api';

register();
const { normalizeWorkspace, hasContent, mergeWorkspaces, sameWorkspace } = await import('../src/cloud/workspace.ts');

const session = (id, timestamp) => ({ id, topic: id, participants: [], messages: [], timestamp, currentTurnIndex: 0, model: 'm' });
const person = (id, name) => ({ id, name, role: '', personality: '' });

test('normalizes the stored shapes, including the JSON string the genres are kept in', () => {
  const ws = normalizeWorkspace({ debate_state: JSON.stringify({ topic: 't' }), saved_participants: null, custom_genres: '["宇宙", 3]' });
  assert.deepEqual(ws, { debate_state: { topic: 't' }, saved_participants: [], custom_genres: ['宇宙'] });
  assert.deepEqual(normalizeWorkspace(undefined), { debate_state: null, saved_participants: [], custom_genres: [] });
  assert.deepEqual(normalizeWorkspace({ custom_genres: '{broken' }).custom_genres, []);
});

test('an untouched device has nothing worth keeping', () => {
  assert.equal(hasContent(normalizeWorkspace({ debate_state: { topic: 'x', history: [], messages: [] } })), false);
  assert.equal(hasContent(normalizeWorkspace({ debate_state: { history: [session('a', 1)] } })), true);
  assert.equal(hasContent(normalizeWorkspace({ saved_participants: [person('p', 'ソクラテス')] })), true);
  assert.equal(hasContent(normalizeWorkspace({ custom_genres: '["宇宙"]' })), true);
});

test('merging keeps both sides, prefers the preferred copy, and keeps history newest first', () => {
  const cloud = normalizeWorkspace({
    debate_state: { topic: 'クラウドの議題', history: [session('a', 1), session('b', 3)] },
    saved_participants: [person('p1', '古い名前'), person('p2', 'エジソン')],
    custom_genres: '["宇宙"]',
  });
  const device = normalizeWorkspace({
    debate_state: { topic: '端末の議題', history: [session('c', 2), { ...session('a', 1), topic: '端末で直した' }] },
    saved_participants: [person('p1', 'ソクラテス')],
    custom_genres: '["宇宙", "料理"]',
  });
  const merged = mergeWorkspaces(cloud, device);
  assert.equal(merged.debate_state.topic, '端末の議題');
  assert.deepEqual(merged.debate_state.history.map(s => s.id), ['b', 'c', 'a']);
  assert.equal(merged.debate_state.history.find(s => s.id === 'a').topic, '端末で直した');
  assert.deepEqual(merged.saved_participants.map(p => p.name), ['ソクラテス', 'エジソン']);
  assert.deepEqual(merged.custom_genres, ['宇宙', '料理']);
});

test('a side without a debate takes the other side as it is', () => {
  const cloud = normalizeWorkspace({ debate_state: { topic: 'クラウド', history: [session('a', 1)] } });
  const empty = normalizeWorkspace({});
  assert.equal(mergeWorkspaces(cloud, empty).debate_state.topic, 'クラウド');
  assert.equal(mergeWorkspaces(empty, cloud).debate_state.topic, 'クラウド');
  assert.ok(sameWorkspace(mergeWorkspaces(empty, cloud), cloud));
});
