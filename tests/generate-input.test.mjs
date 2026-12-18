import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRequest, InputError, LIMITS, shapeResponse } from '../api/_generate-input.js';

const code = fn => {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof InputError);
    return error.code;
  }
  return null;
};

test('accepts the shapes the app sends', () => {
  const asString = checkRequest({ model: 'gemini-3.8-flash', contents: 'お題を1つ' });
  assert.deepEqual(asString.contents, [{ role: 'user', parts: [{ text: 'お題を1つ' }] }]);
  const asParts = checkRequest({ model: 'gemini-3.1-flash-lite', contents: { parts: [{ text: 'a' }] } });
  assert.equal(asParts.model, 'gemini-3.1-flash-lite');
  const asList = checkRequest({ contents: [{ parts: [{ text: 'b' }] }], config: { systemInstruction: 's', temperature: 0.9 } });
  assert.equal(asList.config.systemInstruction, 's');
  assert.equal(asList.config.temperature, 0.9);
});

test('paid or unknown models fall back to the free default', () => {
  assert.equal(checkRequest({ model: 'gemini-3.1-pro-preview', contents: 'x' }).model, 'gemini-3.8-flash');
  assert.equal(checkRequest({ model: 'something-else', contents: 'x' }).model, 'gemini-3.8-flash');
  assert.equal(checkRequest({ model: 'gemini-3.1-flash-lite-image', contents: 'x' }).model, 'gemini-3.1-flash-lite-image');
});

test('drops options the app does not use and caps output', () => {
  const { config } = checkRequest({
    contents: 'x',
    config: { maxOutputTokens: 100000, tools: [{ googleSearch: {} }], cachedContent: 'c', thinkingConfig: { thinkingLevel: 'LOW', budget: 9 } },
  });
  assert.equal(config.maxOutputTokens, LIMITS.maxOutputTokens);
  assert.equal(config.tools, undefined);
  assert.equal(config.cachedContent, undefined);
  assert.deepEqual(config.thinkingConfig, { thinkingLevel: 'LOW' });
});

test('rejects non-text parts and oversized input', () => {
  assert.equal(code(() => checkRequest({ contents: { parts: [{ inlineData: { data: 'x', mimeType: 'image/png' } }] } })), 'bad-request');
  assert.equal(code(() => checkRequest({ contents: 'x'.repeat(LIMITS.promptChars + 1) })), 'too-large');
  assert.equal(code(() => checkRequest({ contents: 'x', config: { systemInstruction: 'y'.repeat(LIMITS.systemChars + 1) } })), 'too-large');
  assert.equal(code(() => checkRequest({ contents: '' })), 'bad-request');
  assert.equal(code(() => checkRequest(null)), 'bad-request');
});

test('response keeps text and images, not thoughts', () => {
  const shaped = shapeResponse({
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'hidden', thought: true }, { text: 'こんにちは' }, { inlineData: { mimeType: 'image/png', data: 'AAA' } }] } }],
  });
  assert.equal(shaped.text, 'こんにちは');
  assert.equal(shaped.candidates[0].content.parts.length, 2);
});
