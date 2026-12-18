import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'tsx/esm/api';

register();
const { readParticipantDraft, readParticipantDrafts, readParticipantUpdates } = await import('../src/ai/participantShape.ts');

const draft = {
  name: '葵',
  role: '司会',
  personality: '冷静',
  hiddenPrompt: '議論を整理する',
};

test('drafts trim and cap all four fields, and ignore extra keys', () => {
  assert.deepEqual(readParticipantDraft({
    name: `  ${'葵'.repeat(41)}  `,
    role: `  ${'司'.repeat(81)}  `,
    personality: `  ${'静'.repeat(401)}  `,
    hiddenPrompt: `  ${'議'.repeat(2001)}  `,
    isModerator: true,
    avatarUrl: 'ignored',
  }), {
    name: '葵'.repeat(40),
    role: '司'.repeat(80),
    personality: '静'.repeat(400),
    hiddenPrompt: '議'.repeat(2000),
    isModerator: true,
  });
  assert.deepEqual(readParticipantDraft({ ...draft, role: '  司会  ' }), {
    ...draft,
    isModerator: false,
  });
});

test('drafts require all four nonblank string fields and a boolean moderator if present', () => {
  const { hiddenPrompt, ...missingPrompt } = draft;
  for (const value of [
    { ...draft, name: 42 },
    { ...draft, role: {} },
    { ...draft, personality: '' },
    { ...draft, personality: '  ' },
    missingPrompt,
    { ...draft, isModerator: 'yes' },
    { ...draft, isModerator: undefined },
    null,
    [draft],
  ]) {
    assert.equal(readParticipantDraft(value), null);
  }
});

test('draft arrays validate up to four items as a group', () => {
  const valid = { ...draft, isModerator: false };
  assert.deepEqual(readParticipantDrafts([draft, draft, draft, draft, null]), [
    valid, valid, valid, valid,
  ]);
  assert.equal(readParticipantDrafts([draft, { ...draft, name: 42 }, draft, draft]), null);
  assert.equal(readParticipantDrafts([]), null);
  assert.equal(readParticipantDrafts(draft), null);
});

test('inference accepts partial updates and rejects wrong types or no usable fields', () => {
  assert.deepEqual(readParticipantUpdates({ role: '司会' }), { role: '司会' });
  assert.deepEqual(readParticipantUpdates({
    role: `  ${'司'.repeat(81)}  `,
    personality: '  ',
    isModerator: true,
  }), { role: '司'.repeat(80) });
  assert.equal(readParticipantUpdates({ role: 5 }), null);
  assert.equal(readParticipantUpdates({ role: '司会', name: null }), null);
  assert.equal(readParticipantUpdates({}), null);
});
