import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'tsx/esm/api';

register();
const { mentionsParticipant, nextAddressedParticipant, hasUnsavedDebateSetup } = await import('../src/debateRules.ts');
const { demoParticipants, pickDemoTopic, scenarios } = await import('../src/demo/scenarios.ts');
const { DemoAI } = await import('../src/demo/demoAI.ts');
const { localState } = await import('../src/storage.ts');
const { describeKeyTestError } = await import('../src/ai/errors.ts');
const { answerConsent, cancelConsent, getConsent, requestServerConsent, setConsent } = await import('../src/ai/consent.ts');

const [edison, murasaki, socrates] = demoParticipants;
const message = (participantId, content = '') => ({ participantId, content });

test('named participants get their turn, including honorifics and parts of full names', () => {
  const question = message('user', 'エジソンさん、紫式部さん、どう思いますか？');
  assert.equal(nextAddressedParticipant([question], demoParticipants), edison);
  assert.equal(nextAddressedParticipant([question, message(edison.id)], demoParticipants), murasaki);
  assert.equal(nextAddressedParticipant([question, message(edison.id), message(murasaki.id)], demoParticipants), undefined);
  assert.equal(nextAddressedParticipant([question, message(socrates.id)], demoParticipants), undefined);
  assert.equal(nextAddressedParticipant([message('user', 'どう思いますか？')], demoParticipants), undefined);
  assert.equal(mentionsParticipant('アインシュタインさん', { name: 'アルベルト・アインシュタイン' }), true);
  assert.equal(mentionsParticipant('どう思いますか？', { name: '  ' }), false);
});

test('new debate confirms only when topic or participant changes would be discarded', () => {
  const topics = [scenarios[0].topic];
  const state = { sessionId: 'current', topic: topics[0], participants: demoParticipants, history: [] };
  const dirty = value => hasUnsavedDebateSetup(value, topics, demoParticipants);
  assert.equal(dirty(state), false);
  assert.equal(dirty({ ...state, topic: '独自のお題' }), true);
  assert.equal(dirty({ ...state, participants: [{ ...edison, role: '発明家' }, murasaki, socrates] }), true);
  const saved = { id: state.sessionId, topic: '独自のお題', participants: [edison, socrates] };
  const savedState = { ...state, topic: saved.topic, participants: saved.participants, history: [saved] };
  assert.equal(dirty(savedState), false);
  assert.equal(dirty({ ...savedState, topic: topics[0] }), true);
});

test('key test errors never include raw provider content', () => {
  assert.equal(describeKeyTestError(new Error('{"error":{"reason":"API_KEY_INVALID"}}')), 'キーが正しくありません。');
  assert.equal(describeKeyTestError(new Error('429 RESOURCE_EXHAUSTED')), '使える回数を超えました。時間をおいて試してください。');
  assert.equal(describeKeyTestError(new TypeError('Failed to fetch')), '接続できませんでした。');
  assert.equal(describeKeyTestError(new Error('{"code":500,"message":"private"}')), '接続テストに失敗しました。');
});

test('consent dismissal settles without saving and explicit decline rejects waiting actions', async t => {
  const storage = new Map();
  t.mock.method(localState, 'getItem', key => storage.get(key) ?? null);
  t.mock.method(localState, 'setItem', (key, value) => storage.set(key, value));
  t.mock.method(localState, 'removeItem', key => storage.delete(key));

  storage.set('ai_server_consent', 'granted');
  assert.equal(getConsent(), null);
  storage.set('ai_server_consent', 'granted-with-avatar-lookup');
  assert.equal(getConsent(), null);
  setConsent(null);

  const dismissed = requestServerConsent();
  cancelConsent();
  assert.equal(await dismissed, false);
  assert.equal(getConsent(), null);

  const declined = assert.rejects(requestServerConsent(), { reason: 'declined' });
  answerConsent(false);
  await declined;
  assert.equal(getConsent(), 'declined');
  await assert.rejects(requestServerConsent(), { reason: 'declined' });

  setConsent(null);
  const granted = requestServerConsent();
  answerConsent(true);
  assert.equal(await granted, true);
  assert.equal(storage.get('ai_server_consent'), 'workers-v1-granted');
  assert.equal(await requestServerConsent(), true);
});

test('demo chooses matching topics and responds using local scenario lines', async t => {
  assert.equal(pickDemoTopic('テクノロジー', scenarios[0].topic), scenarios[2].topic);
  assert.equal(pickDemoTopic('社会問題', scenarios[0].topic), scenarios[1].topic);
  assert.equal(pickDemoTopic('恋愛', scenarios[0].topic), undefined);
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('The demo attempted a network request'));
  const demo = new DemoAI();
  const result = await demo.models.generateContent({
    contents: '',
    config: { systemInstruction: JSON.stringify({
      topic: scenarios[0].topic, role: socrates.role, isModerator: true, previousTurns: 0, closing: false,
    }) },
  });
  assert.deepEqual(result, { text: scenarios[0].moderator[0], mode: 'fallback' });
  assert.equal(fetch.mock.callCount(), 0);
});

test('the app sends server generation to the same-origin route and surfaces its availability error', async t => {
  const { serverAI } = await import('../src/ai/serverClient.ts');
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ error: 'unconfigured' }), { status: 503 }));
  await assert.rejects(serverAI.models.generateContent({ model: 'gemini-3.8-flash', contents: '議題' }), {
    reason: 'unconfigured',
  });
  assert.equal(fetch.mock.calls[0].arguments[0], '/api/generate');
});

test('the server client distinguishes exhausted daily quota from a busy response', async t => {
  const { serverAI } = await import('../src/ai/serverClient.ts');
  let error = 'quota';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error }, { status: error === 'image-unsupported' ? 400 : 429 }));
  const request = { model: 'gemini-3.8-flash', contents: '議題' };
  await assert.rejects(serverAI.models.generateContent(request), {
    reason: 'quota',
    message: '今日の無料のAI枠を使い切りました。朝9時にまた使えます。設定から自分のAPIキーを登録すると続けられます。',
  });
  error = 'busy';
  await assert.rejects(serverAI.models.generateContent(request), { reason: 'busy' });
  error = 'image-unsupported';
  await assert.rejects(serverAI.models.generateContent(request), { reason: 'image-unsupported' });
});

test('debate replies render basic markdown and omit raw HTML and remote images', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { MessageBubble } = await import('../src/components/MessageBubble.tsx');
  const html = renderToStaticMarkup(createElement(MessageBubble, {
    msg: {
      id: 'reply',
      participantId: edison.id,
      participantName: edison.name,
      content: '**太字**と*斜体*\n次の行\n\n<script>alert(1)</script>\n\n![画像](https://example.test/image.png)',
      timestamp: new Date(2026, 0, 1, 21, 46).getTime(),
    },
    participant: { ...edison, avatarUrl: 'https://api.dicebear.com/legacy' },
  }));
  assert.match(html, /<strong>太字<\/strong>と<em>斜体<\/em>\n次の行/);
  assert.match(html, /21:46/);
  assert.doesNotMatch(html, /<script|<img|example\.test|dicebear/);
});
