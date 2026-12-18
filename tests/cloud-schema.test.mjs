import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
const sync = readFileSync(new URL('../src/cloud/sync.ts', import.meta.url), 'utf8');
const storage = readFileSync(new URL('../src/storage.ts', import.meta.url), 'utf8');

test('only the owner, signed in for real, can read or write their row', () => {
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.p03_state from public, anon, authenticated/);
  assert.match(sql, /user_id = \(select auth\.uid\(\)\)/);
  assert.match(sql, /is_anonymous/);
  assert.doesNotMatch(sql, /grant[^;]*delete/i);
});

test('keys and AI connections are not part of what is synced', () => {
  assert.match(storage, /ACCOUNT_KEYS = \['debate_state', 'saved_participants', 'custom_genres'\]/);
  assert.doesNotMatch(sync, /gemini_api_keys_list|ai_connections|active_gemini_api_key_id/);
});
