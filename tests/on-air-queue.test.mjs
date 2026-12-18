import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'tsx/esm/api';

register();
const { planCut, readingTimeMs, readingSpeedOrDefault, READING_SPEED } = await import('../src/onAirQueue.ts');

const line = (participantId, content) => ({ participantId, content });
const ten = 'あいうえおかきくけこ';
const twenty = ten + ten;
// Two remarks: the first (10 characters) is on air since t=0; at 0.10s a character it is read by t=1000.
const lines = [line('a', ten), line('b', twenty)];
const plan = (overrides) => planCut({ lines, shown: 1, since: 0, now: 0, secondsPerChar: 0.1, ...overrides });

test('a remark stays on air for its reading time while the next one waits', () => {
  assert.equal(readingTimeMs(ten, 0.1), 1000);
  assert.deepEqual(plan({ now: 400 }), { shown: 1, wait: 600 });
  assert.deepEqual(plan({ now: 999 }), { shown: 1, wait: 1 });
  assert.deepEqual(plan({ now: 1000 }), { shown: 2, wait: null });
  // The reading speed sets the hold: 0.20s a character doubles it.
  assert.deepEqual(plan({ now: 1000, secondsPerChar: 0.2 }), { shown: 1, wait: 1000 });
  // Markdown emphasis is not read aloud: it does not count.
  assert.equal(readingTimeMs(`**${ten}**`, 0.1), 1000);
});

test('past its reading time a remark holds until the next one arrives', () => {
  assert.deepEqual(planCut({ lines: lines.slice(0, 1), shown: 1, since: 0, now: 60_000, secondsPerChar: 0.1 }), { shown: 1, wait: null });
  // Several waiting: one cut at a time, each remark getting its own reading time.
  const three = [...lines, line('a', ten)];
  assert.deepEqual(planCut({ lines: three, shown: 1, since: 0, now: 60_000, secondsPerChar: 0.1 }), { shown: 2, wait: null });
  assert.deepEqual(planCut({ lines: three, shown: 2, since: 60_000, now: 61_000, secondsPerChar: 0.1 }), { shown: 2, wait: 1000 });
});

test('a press of 次の発言 cuts at once, and so do the viewer\'s own line and a summary', () => {
  assert.deepEqual(plan({ now: 10, flushTo: 2 }), { shown: 2, wait: null });
  assert.deepEqual(plan({ now: 10, flushTo: 9 }), { shown: 2, wait: null });
  assert.deepEqual(planCut({ lines: [...lines, line('user', '質問です')], shown: 1, since: 0, now: 10, secondsPerChar: 0.1 }), { shown: 3, wait: null });
  assert.deepEqual(planCut({ lines: [...lines, line('system', '## まとめ')], shown: 1, since: 0, now: 10, secondsPerChar: 0.1 }), { shown: 3, wait: null });
  // The first remark goes up as soon as it exists; a shorter record (a new debate) is never overshot.
  assert.deepEqual(planCut({ lines, shown: 0, since: 0, now: 0, secondsPerChar: 0.1 }), { shown: 1, wait: null });
  assert.deepEqual(planCut({ lines: [], shown: 3, since: 0, now: 0, secondsPerChar: 0.1 }), { shown: 0, wait: null });
});

test('older saves without a reading speed load with the default', () => {
  assert.equal(readingSpeedOrDefault(undefined), READING_SPEED.fallback);
  assert.equal(readingSpeedOrDefault('0.2'), READING_SPEED.fallback);
  assert.equal(readingSpeedOrDefault(Number.NaN), READING_SPEED.fallback);
  assert.equal(readingSpeedOrDefault(0.2), 0.2);
  assert.equal(readingSpeedOrDefault(0.01), READING_SPEED.min);
  assert.equal(readingSpeedOrDefault(9), READING_SPEED.max);
});
