import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'tsx/esm/api';

register();
const connections = await import('../src/ai/connections.ts');
const { localState } = await import('../src/storage.ts');
const { AIUnavailableError } = await import('../src/ai/errors.ts');
const {
  clientFor, listConnections, getConnection, saveConnection, removeConnection,
  baseUrlProblem, isLocalUrl, maskKey, testConnection, readRequest,
} = connections;

// Stand-ins only: no real key exists in this project.
const FAKE_KEY = 'fake-test-key-0000-wxyz';

const claude = { id: 'c-claude', name: 'クロード', provider: 'anthropic', model: 'claude-sonnet-5-5', key: FAKE_KEY };
const router = { id: 'c-router', name: 'ルーター', provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1/', model: 'some/model', key: FAKE_KEY };
const ollama = { id: 'c-ollama', name: 'ローカル', provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'llama3', key: '' };
const gemini = { id: 'c-gemini', name: 'ジェミニ', provider: 'gemini', model: 'gemini-3.8-flash', key: FAKE_KEY };

// The shape the debate sends (useDebateActions generateResponse).
const debateCall = {
  model: 'ignored-model',
  contents: [{ parts: [{ text: 'これまでの議論：…' }] }],
  config: { systemInstruction: 'あなたはソクラテスです。', maxOutputTokens: 4096, temperature: 0.9, safetySettings: [] },
};

function memoryStorage(t) {
  const storage = new Map();
  t.mock.method(localState, 'getItem', key => storage.get(key) ?? null);
  t.mock.method(localState, 'setItem', (key, value) => storage.set(key, value));
  t.mock.method(localState, 'removeItem', key => storage.delete(key));
  return storage;
}

/** Mocks fetch with the given responses in order and records each request. */
function fakeFetch(t, ...responses) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = Object.fromEntries(new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined)).entries());
    const rawBody = init.body ?? (input instanceof Request ? await input.text() : undefined);
    calls.push({ url, headers, body: rawBody ? JSON.parse(rawBody) : undefined });
    // Each entry is an error to throw or a function making a fresh Response (a body reads once).
    const next = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (next instanceof Error) throw next;
    return next();
  });
  return calls;
}

const json = (body, status = 200) => Response.json(body, { status });
const text = (body, status) => new Response(body, { status });

test('Claude: request to the Messages API with the browser header, temperature clamped to 0..1', async t => {
  const calls = fakeFetch(t, () => json({ content: [{ type: 'text', text: '問いを' }, { type: 'tool_use' }, { type: 'text', text: '立てよう。' }] }));
  const result = await clientFor(claude).models.generateContent({ ...debateCall, config: { ...debateCall.config, temperature: 1.4 } });
  assert.equal(result.text, '問いを立てよう。');
  const [call] = calls;
  assert.equal(call.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(call.headers['x-api-key'], FAKE_KEY);
  assert.equal(call.headers['anthropic-version'], '2023-06-01');
  assert.equal(call.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(call.headers['content-type'], 'application/json');
  assert.deepEqual(call.body, {
    model: 'claude-sonnet-5-5',
    max_tokens: 4096,
    system: 'あなたはソクラテスです。',
    messages: [{ role: 'user', content: 'これまでの議論：…' }],
    temperature: 1,
  });

  await clientFor(claude).models.generateContent({ contents: 'x', config: { temperature: -2 } });
  assert.equal(calls[1].body.temperature, 0);
  assert.equal(calls[1].body.system, undefined);
});

test('OpenAI-compatible: chat/completions under the base URL, Bearer only with a key', async t => {
  const calls = fakeFetch(t, () => json({ choices: [{ message: { content: '発明は失敗から。' } }] }));
  const result = await clientFor(router).models.generateContent(debateCall);
  assert.equal(result.text, '発明は失敗から。');
  assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(calls[0].headers.authorization, `Bearer ${FAKE_KEY}`);
  assert.deepEqual(calls[0].body, {
    model: 'some/model',
    messages: [
      { role: 'system', content: 'あなたはソクラテスです。' },
      { role: 'user', content: 'これまでの議論：…' },
    ],
    temperature: 0.9,
    max_tokens: 4096,
  });

  await clientFor(ollama).models.generateContent({ contents: 'お題', config: {} });
  assert.equal(calls[1].url, 'http://localhost:11434/v1/chat/completions');
  assert.equal(calls[1].headers.authorization, undefined);
  assert.deepEqual(calls[1].body.messages, [{ role: 'user', content: 'お題' }]);
  assert.equal('temperature' in calls[1].body, false);
});

test('OpenAI-compatible: a 400 about max_tokens, then about temperature, is retried once each', async t => {
  const calls = fakeFetch(t,
    () => text(`{"error":{"message":"Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead."}}`, 400),
    () => text(`{"error":{"message":"Unsupported value: 'temperature' does not support 0.9"}}`, 400),
    () => json({ choices: [{ message: { content: 'はい' } }] }),
  );
  const result = await clientFor(router).models.generateContent(debateCall);
  assert.equal(result.text, 'はい');
  assert.equal(calls.length, 3);
  assert.equal(calls[0].body.max_tokens, 4096);
  assert.equal(calls[1].body.max_completion_tokens, 4096);
  assert.equal('max_tokens' in calls[1].body, false);
  assert.equal(calls[1].body.temperature, 0.9);
  assert.equal('temperature' in calls[2].body, false);
  assert.equal(calls[2].body.max_completion_tokens, 4096);
});

test('OpenAI-compatible: a 400 about something else is not retried', async t => {
  const calls = fakeFetch(t, () => text('{"error":{"message":"bad request"}}', 400));
  await assert.rejects(clientFor(router).models.generateContent(debateCall), error => {
    assert.ok(error instanceof AIUnavailableError);
    assert.match(error.message, /400/);
    return true;
  });
  assert.equal(calls.length, 1);
});

test('Gemini: the SDK with the connection\'s model, straight to Google', async t => {
  const calls = fakeFetch(t, () => json({ candidates: [{ content: { parts: [{ text: '光る君へ' }] } }] }));
  const result = await clientFor(gemini).models.generateContent(debateCall);
  assert.equal(result.text, '光る君へ');
  assert.match(calls[0].url, /^https:\/\/generativelanguage\.googleapis\.com\/.*models\/gemini-3\.8-flash:generateContent/);
  assert.ok(!calls[0].url.includes(FAKE_KEY), 'the key goes in a header, not the URL');
  assert.equal(calls[0].headers['x-goog-api-key'], FAKE_KEY);
});

test('no connection call goes through the app\'s own server', async t => {
  const calls = fakeFetch(t,
    () => json({ content: [{ type: 'text', text: 'a' }] }),
    () => json({ choices: [{ message: { content: 'b' } }] }),
    () => json({ candidates: [{ content: { parts: [{ text: 'c' }] } }] }),
  );
  for (const conn of [claude, router, gemini]) await clientFor(conn).models.generateContent(debateCall);
  assert.equal(calls.length, 3);
  for (const call of calls) assert.ok(!call.url.startsWith('/api') && !call.url.includes('/api/generate'), call.url);
});

test('errors name the connection and host in Japanese, never the key', async t => {
  const cases = [
    [new TypeError('Failed to fetch'), 'network', /openrouter\.ai にブラウザからつながりませんでした。このサービスがブラウザからの呼び出しを受け付けていないか、URLが違うかもしれません。/],
    [() => json({ error: { message: `Incorrect API key provided: ${FAKE_KEY}` } }, 401), 'auth', /^ルーター のキーが正しくないか、このモデルを使う権限がありません。$/],
    [() => json({}, 403), 'auth', /権限がありません/],
    [() => json({}, 404), 'not-found', /some\/model.*openrouter\.ai.*見つかりませんでした/],
    [() => json({}, 429), 'busy', /ルーター が混み合っている/],
    [() => json({}, 503), 'upstream', /503/],
    [() => json({ choices: [{ message: { content: '  ' } }] }), 'empty', /返事に本文がありませんでした/],
  ];
  for (const [response, reason, message] of cases) {
    fakeFetch(t, response);
    await assert.rejects(clientFor(router).models.generateContent(debateCall), error => {
      assert.ok(error instanceof AIUnavailableError, reason);
      assert.equal(error.reason, reason);
      assert.match(error.message, message);
      assert.ok(!error.message.includes(FAKE_KEY));
      assert.ok(!JSON.stringify(error).includes(FAKE_KEY));
      assert.equal(error.cause, undefined);
      return true;
    });
    t.mock.restoreAll();
  }

  fakeFetch(t, () => json({ error: { message: 'x' } }, 401));
  await assert.rejects(clientFor(gemini).models.generateContent(debateCall), error =>
    error instanceof AIUnavailableError && error.reason === 'auth' && error.message.startsWith('ジェミニ のキー'));
  t.mock.restoreAll();
  fakeFetch(t, new TypeError('fetch failed'));
  await assert.rejects(clientFor(claude).models.generateContent(debateCall), error =>
    error instanceof AIUnavailableError && error.reason === 'network' && error.message.startsWith('api.anthropic.com に'));
});

test('the settings check reports ok or the Japanese error', async t => {
  fakeFetch(t, () => json({ content: [{ type: 'text', text: 'はい' }] }));
  assert.deepEqual(await testConnection(claude), { ok: true, message: 'クロード につながりました。' });
  t.mock.restoreAll();
  fakeFetch(t, () => json({}, 401));
  const failed = await testConnection(claude);
  assert.equal(failed.ok, false);
  assert.equal(failed.message, 'クロード のキーが正しくないか、このモデルを使う権限がありません。');
});

test('reads the prompt from every shape the app sends', () => {
  assert.equal(readRequest({ contents: 'お題を1つ' }).prompt, 'お題を1つ');
  assert.equal(readRequest({ contents: { parts: [{ text: 'a' }, { text: 'b' }] } }).prompt, 'a\nb');
  assert.equal(readRequest({ contents: [{ parts: [{ text: 'c' }] }] }).prompt, 'c');
  assert.equal(readRequest({ contents: 'x', config: { systemInstruction: { parts: [{ text: 's' }] } } }).system, 's');
  assert.equal(readRequest({ contents: 'x' }).maxTokens, 1024);
});

test('URLs: https, or http on this computer only', () => {
  assert.equal(baseUrlProblem('https://api.openai.com/v1'), null);
  assert.equal(baseUrlProblem('http://localhost:11434/v1'), null);
  assert.equal(baseUrlProblem('http://127.0.0.1:1234/v1'), null);
  assert.equal(baseUrlProblem('http://[::1]:8080/v1'), null);
  assert.match(baseUrlProblem('http://example.com/v1'), /https/);
  assert.match(baseUrlProblem('http://localhost.example.com/v1'), /https/);
  assert.match(baseUrlProblem('ftp://localhost/v1'), /https/);
  assert.ok(baseUrlProblem('not a url'));
  assert.ok(baseUrlProblem(''));
  assert.ok(baseUrlProblem('https://user:pass@example.com/v1'));
  assert.equal(isLocalUrl('http://localhost:11434/v1'), true);
  assert.equal(isLocalUrl('https://api.groq.com/openai/v1'), false);
});

test('storage: round trip in ai_connections, bad data reads as none', t => {
  const storage = memoryStorage(t);
  assert.deepEqual(listConnections(), []);
  saveConnection(claude);
  saveConnection(router);
  assert.deepEqual(listConnections().map(c => c.id), ['c-claude', 'c-router']);
  assert.deepEqual(getConnection('c-claude'), claude);
  saveConnection({ ...claude, name: '改名' });
  assert.equal(getConnection('c-claude').name, '改名');
  assert.equal(listConnections().length, 2);
  removeConnection('c-claude');
  assert.equal(getConnection('c-claude'), undefined);
  assert.ok(storage.has('ai_connections'));

  storage.set('ai_connections', '{not json');
  assert.deepEqual(listConnections(), []);
  storage.set('ai_connections', JSON.stringify({ id: 'x' }));
  assert.deepEqual(listConnections(), []);
  storage.set('ai_connections', JSON.stringify([null, { id: 'y', provider: 'other', model: 'm', key: '' }, { ...ollama, baseUrl: undefined }, ollama]));
  assert.deepEqual(listConnections(), [ollama]);
  assert.equal(getConnection(undefined), undefined);
});

test('the key is shown only as its last four characters', () => {
  assert.equal(maskKey(FAKE_KEY), '••••wxyz');
  assert.equal(maskKey(''), 'キーなし');
});

test('a debate state and a saved participant carry only the connection id', async t => {
  memoryStorage(t);
  saveConnection(claude);
  fakeFetch(t, () => json({ content: [{ type: 'text', text: '無知の知。' }] }));
  const socrates = { id: 'p1', name: 'ソクラテス', role: '哲学者', personality: '問い続ける', color: 'x', connectionId: claude.id };
  // What generateResponse does for a speaker with a connection in this browser.
  const conn = getConnection(socrates.connectionId);
  const { text: content } = await clientFor(conn).models.generateContent(debateCall);
  const message = { id: 'm1', participantId: socrates.id, participantName: socrates.name, content, aiLabel: conn.name, timestamp: 1 };
  const state = {
    sessionId: 's', topic: 'お題', participants: [socrates], messages: [message],
    history: [{ id: 's', topic: 'お題', participants: [socrates], messages: [message], timestamp: 1, currentTurnIndex: 1, model: 'm' }],
  };
  const serialized = JSON.stringify(state) + JSON.stringify([socrates]);
  assert.ok(serialized.includes('"connectionId":"c-claude"'));
  assert.ok(!serialized.includes(FAKE_KEY));
  assert.ok(!serialized.includes(FAKE_KEY.slice(-4)));
  assert.ok(!serialized.includes('api.anthropic.com'));
});
