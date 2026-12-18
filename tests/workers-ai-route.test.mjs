import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { IMAGE_MODEL, LIMITS } from '../api/_generate-input.js';
import handler from '../api/generate.js';
import statusHandler from '../api/ai-status.js';

const accountId = '0123456789abcdef0123456789abcdef';
const token = 'fake-workers-ai-token';
const prompt = { contents: '議題' };
const uppercaseId = accountId.toUpperCase();
const fullWidthId = Array.from(uppercaseId, char => String.fromCharCode(char.charCodeAt(0) + 0xFEE0)).join('');
const pastedIds = [
  `${accountId}\n`,
  ` ${accountId} `,
  uppercaseId,
  `"${uppercaseId}"`,
  `“${uppercaseId}”`,
  `CLOUDFLARE_ACCOUNT_ID=${uppercaseId}`,
  `https://dash.cloudflare.com/${uppercaseId}/ai/workers-ai`,
  `${uppercaseId.slice(0, 16)}\u200B${uppercaseId.slice(16)}`,
  `\u00A0${uppercaseId.slice(0, 16)}\uFEFF${uppercaseId.slice(16)}\u00A0`,
  fullWidthId,
];
const otherAccountId = 'fedcba9876543210fedcba9876543210';
const invalidIds = [`${accountId}/${otherAccountId}`, accountId.slice(1), `${accountId}0`];

function assertNoCredentials(payload) {
  for (const secret of [accountId, otherAccountId, token, ...pastedIds, ...invalidIds]) {
    assert.ok(!payload.includes(secret));
  }
}

function configure(t, env = { CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_AI_TOKEN: token }) {
  const previous = process.env;
  process.env = { ...previous, ...env };
  for (const key of ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_AI_TOKEN']) {
    if (!(key in env)) delete process.env[key];
  }
  t.after(() => { process.env = previous; });
}

async function callRoute(body) {
  const req = { method: 'POST', headers: { host: 'example.test', origin: 'https://example.test' }, body };
  const res = {
    setHeader() {},
    end(payload) {
      assertNoCredentials(payload);
      this.body = JSON.parse(payload);
    },
  };
  await handler(req, res);
  return { status: res.statusCode, body: res.body };
}

const reply = response => Response.json({ success: true, result: { response }, errors: [] });

const chatReply = (message, finishReason = 'stop') => Response.json({
  success: true,
  result: {
    id: 'chatcmpl-test',
    object: 'chat.completion',
    model: '@cf/google/gemma-4-26b-a4b-it',
    choices: [{ index: 0, message: { role: 'assistant', refusal: null, ...message }, finish_reason: finishReason }],
  },
  errors: [],
});

test('missing or invalid Workers AI credentials prevent fetches', async t => {
  configure(t, {});
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected fetch'));
  const unavailable = { status: 503, body: { error: 'unconfigured' } };
  assert.deepEqual(await callRoute(prompt), unavailable);
  process.env.CLOUDFLARE_ACCOUNT_ID = accountId;
  assert.deepEqual(await callRoute(prompt), unavailable);
  process.env.CLOUDFLARE_AI_TOKEN = token;
  for (const invalidId of invalidIds) {
    process.env.CLOUDFLARE_ACCOUNT_ID = invalidId;
    assert.deepEqual(await callRoute(prompt), unavailable);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('normalizes Workers AI credentials before sending and redacting them', async t => {
  configure(t);
  const fetch = t.mock.method(globalThis, 'fetch', async () => reply(`${token} ${accountId}`));
  process.env.CLOUDFLARE_AI_TOKEN = `${token}\n`;
  for (const pastedId of pastedIds) {
    process.env.CLOUDFLARE_ACCOUNT_ID = pastedId;
    const result = await callRoute(prompt);
    assert.equal(result.status, 200);
    assert.equal(result.body.text, '[redacted] [redacted]');
  }
  assert.equal(fetch.mock.callCount(), pastedIds.length);
  for (const { arguments: [url, request] } of fetch.mock.calls) {
    assert.equal(url, `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/google/gemma-4-26b-a4b-it`);
    assert.equal(request.headers.Authorization, `Bearer ${token}`);
  }
});

test('reports Workers AI settings without exposing credentials or calling the provider', async t => {
  configure(t, {});
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected fetch'));

  async function callStatus(method, status, body) {
    const headers = new Map();
    const res = {
      setHeader(name, value) { headers.set(name, value); },
      end(payload) {
        assertNoCredentials(payload);
        this.body = JSON.parse(payload);
      },
    };
    await statusHandler({ method, headers: { origin: 'https://other.test', host: 'example.test' } }, res);
    assert.equal(res.statusCode, status);
    assert.equal(headers.get('Cache-Control'), 'no-store');
    if (status === 405) assert.equal(headers.get('Allow'), 'GET');
    assert.deepEqual(res.body, body);
  }

  const missing = { configured: false, accountId: 'missing', token: 'missing' };
  await callStatus('GET', 200, missing);
  process.env.CLOUDFLARE_ACCOUNT_ID = ' \n';
  process.env.CLOUDFLARE_AI_TOKEN = ' \n';
  await callStatus('GET', 200, missing);
  process.env.CLOUDFLARE_AI_TOKEN = `${token}\n`;
  for (const invalidId of invalidIds) {
    process.env.CLOUDFLARE_ACCOUNT_ID = invalidId;
    await callStatus('GET', 200, { configured: false, accountId: 'not-32-hex', token: 'ok' });
  }
  for (const pastedId of pastedIds) {
    process.env.CLOUDFLARE_ACCOUNT_ID = pastedId;
    await callStatus('GET', 200, { configured: true, accountId: 'ok', token: 'ok' });
  }
  await callStatus('POST', 405, { error: 'method' });
  assert.equal(fetch.mock.callCount(), 0);
});

test('translates the conversation and sends one request to Workers AI', async t => {
  configure(t);
  const fetch = t.mock.method(globalThis, 'fetch', async () => chatReply({ content: '回答' }));
  const result = await callRoute({
    model: 'gemini-3.1-flash-lite',
    contents: [
      { role: 'user', parts: [{ text: '前半' }, { text: '後半' }] },
      { role: 'model', parts: [{ text: '返事' }] },
    ],
    config: {
      systemInstruction: '司会をしてください。',
      temperature: 0.5,
      maxOutputTokens: LIMITS.maxOutputTokens + 1,
      topP: 0.8,
      topK: 10,
      thinkingConfig: { thinkingLevel: 'LOW' },
      safetySettings: [{ category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' }],
    },
  });
  assert.equal(fetch.mock.callCount(), 1);
  const [url, request] = fetch.mock.calls[0].arguments;
  assert.equal(url, `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/google/gemma-4-26b-a4b-it`);
  assert.equal(request.method, 'POST');
  assert.equal(request.headers.Authorization, `Bearer ${token}`);
  assert.deepEqual(JSON.parse(request.body), {
    messages: [
      { role: 'system', content: '司会をしてください。' },
      { role: 'user', content: '前半\n\n後半' },
      { role: 'assistant', content: '返事' },
    ],
    temperature: 0.5,
    max_tokens: LIMITS.maxOutputTokens,
    chat_template_kwargs: { enable_thinking: false },
    options: { rejectIfBusy: true },
  });
  assert.deepEqual(result, {
    status: 200,
    body: { text: '回答', candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '回答' }] } }] },
  });
});

test('joins chat completion text parts and excludes reasoning', async t => {
  configure(t);
  t.mock.method(globalThis, 'fetch', async () => chatReply({
    content: [
      { type: 'text', text: '前半' },
      { type: 'reasoning', text: 'hidden reasoning part' },
      { type: 'text', text: '後半' },
    ],
    reasoning_content: 'hidden reasoning content',
    reasoning: 'hidden reasoning field',
  }));
  assert.deepEqual(await callRoute(prompt), {
    status: 200,
    body: { text: '前半後半', candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '前半後半' }] } }] },
  });
});

test('rejects a chat completion that reaches the token limit with empty content', async t => {
  configure(t);
  t.mock.method(globalThis, 'fetch', async () => chatReply({ content: '' }, 'length'));
  assert.deepEqual(await callRoute(prompt), { status: 502, body: { error: 'upstream' } });
});

test('maps upstream failures without exposing provider error messages', async t => {
  configure(t);
  for (const [status, code, expectedStatus, error] of [
    [429, 3036, 429, 'quota'],
    [429, 3040, 429, 'busy'],
    [429, 9999, 429, 'busy'],
    [403, 5035, 502, 'upstream'],
    [500, 9999, 502, 'upstream'],
  ]) {
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
      success: false, errors: [{ code, message: `${accountId} ${token}` }],
    }, { status }));
    const body = error === 'upstream' ? { error, upstreamStatus: status, upstreamCodes: [code] } : { error };
    const result = await callRoute(prompt);
    assert.deepEqual(result, { status: expectedStatus, body });
    assert.ok(!JSON.stringify(result).includes(token) && !JSON.stringify(result).includes(accountId));
    fetch.mock.restore();
  }
});

test('maps the upstream timeout to busy', async t => {
  configure(t);
  const controller = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => controller.signal);
  t.mock.method(globalThis, 'fetch', async () => {
    controller.abort();
    throw controller.signal.reason;
  });
  assert.deepEqual(await callRoute(prompt), { status: 429, body: { error: 'busy' } });
});

test('adds JSON instructions, strips code fences, and rejects invalid JSON', async t => {
  configure(t);
  const schema = { type: 'OBJECT' };
  let response = '```json\n{"ok":true}\n```';
  const fetch = t.mock.method(globalThis, 'fetch', async () => reply(response));
  const request = { ...prompt, config: { responseMimeType: 'application/json', responseSchema: schema } };
  const result = await callRoute(request);
  assert.equal(result.status, 200);
  assert.deepEqual(JSON.parse(result.body.text), { ok: true });
  const payload = JSON.parse(fetch.mock.calls[0].arguments[1].body);
  assert.equal(payload.max_tokens, 2048);
  assert.deepEqual(payload.messages, [
    {
      role: 'system',
      content: 'JSON だけを返してください。前後に説明やコードフェンスを付けないでください。\n\n' + JSON.stringify(schema),
    },
    { role: 'user', content: '議題' },
  ]);
  response = 'JSONではありません。';
  assert.deepEqual(await callRoute(request), { status: 502, body: { error: 'invalid' } });
});

test('rejects image requests without a fetch', async t => {
  configure(t);
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected fetch'));
  assert.deepEqual(await callRoute({ ...prompt, model: IMAGE_MODEL }), {
    status: 400, body: { error: 'image-unsupported' },
  });
  assert.equal(fetch.mock.callCount(), 0);
});

test('accepts the legacy response field and redacts credentials', async t => {
  configure(t);
  t.mock.method(globalThis, 'fetch', async () => reply(`${token} ${accountId}`));
  const result = await callRoute(prompt);
  assert.equal(result.status, 200);
  assert.equal(result.body.text, '[redacted] [redacted]');
});

test('API files contain no shared Gemini client or configuration', () => {
  const dir = new URL('../api/', import.meta.url);
  for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const source = readFileSync(new URL(file.name, `file://${file.parentPath}/`), 'utf8');
    assert.doesNotMatch(source, /generativelanguage\.googleapis\.com|GoogleGenAI|GEMINI_API_KEY/, file.name);
  }
});

test('cleans a pasted Bearer prefix, quotes and invisible characters off the token', async t => {
  configure(t);
  const fetch = t.mock.method(globalThis, 'fetch', async () => reply('ok'));
  process.env.CLOUDFLARE_AI_TOKEN = `"Bearer ${token}​"`;
  const result = await callRoute(prompt);
  assert.equal(result.status, 200);
  assert.equal(fetch.mock.calls[0].arguments[1].headers.Authorization, `Bearer ${token}`);
  const res = { setHeader() {}, end(payload) { this.body = JSON.parse(payload); } };
  await statusHandler({ method: 'GET', url: '/api/ai-status', headers: {} }, res);
  assert.deepEqual(res.body, { configured: true, accountId: 'ok', token: 'ok', tokenFixes: ['invisible', 'quotes', 'bearer'] });
});

test('checks the token with Cloudflare only when asked, and never echoes it', async t => {
  configure(t);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(String(url));
    if (String(url).includes('/accounts/')) return Response.json({ success: false, errors: [{ code: 1000, message: token }] }, { status: 401 });
    return Response.json({ success: true, result: { status: 'active', id: token } });
  });
  const res = { setHeader() {}, end(payload) { assert.ok(!payload.includes(token) && !payload.includes(accountId)); this.body = JSON.parse(payload); } };
  await statusHandler({ method: 'GET', url: '/api/ai-status', headers: {} }, res);
  assert.equal(calls.length, 0);
  await statusHandler({ method: 'GET', url: '/api/ai-status?check=token', headers: {} }, res);
  assert.equal(res.body.tokenCheck, 'active-user-token');
  assert.equal(calls.length, 2);
});
