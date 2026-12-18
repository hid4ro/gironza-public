import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { IS_DEMO, IS_EMBEDDED } from '../mode';

// The shared Supabase project of the portfolio apps. Both values are public (the anon key only
// works within the row level security in supabase/schema.sql); they come from the Vercel settings.
const url = import.meta.env?.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined;

// Not inside a frame: Google and GitHub answer 403 there, and the frame would not share the login anyway.
export const isCloudConfigured = Boolean(!IS_DEMO && !IS_EMBEDDED && url && key);

export const supabase: SupabaseClient | null = isCloudConfigured
  ? createClient(url!, key!, { auth: { storageKey: 'gironza-auth', flowType: 'pkce', detectSessionInUrl: true } })
  : null;

export type Provider = 'google' | 'github';

export async function signInWith(provider: Provider, client = supabase) {
  if (!client) throw new Error('Cloud is not configured');
  const back = new URL(window.location.href);
  back.search = '';
  back.hash = '';
  const { error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo: back.toString() } });
  if (error) throw error;
}

export function displayName(user: User): string {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const label = [meta.full_name, meta.name, meta.user_name].find(
    (value): value is string => typeof value === 'string' && value.trim() !== '',
  );
  return label?.trim() || user.email?.split('@')[0] || 'ログイン中';
}

export interface Row { data: unknown; revision: string }

const TABLE = 'p03_state';

export async function getRow(userId: string, client = supabase): Promise<Row | null> {
  const { data, error } = await client!.from(TABLE).select('data,updated_at').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data ? { data: data.data, revision: data.updated_at } : null;
}

export class RevisionConflict extends Error {
  constructor() { super('The saved data changed on another device'); }
}

/** Writes only if the row is still at `revision` (or absent when it is null); otherwise throws RevisionConflict. */
export async function putRow(userId: string, workspace: unknown, revision: string | null, client = supabase): Promise<string> {
  const timestamp = Math.max(Date.now(), revision ? Date.parse(revision) + 1 : 0);
  const state = { data: workspace, updated_at: new Date(timestamp).toISOString() };
  const table = client!.from(TABLE);
  const query = revision
    ? table.update(state).eq('user_id', userId).eq('updated_at', revision)
    : table.insert({ user_id: userId, ...state });
  const { data, error } = await query.select('updated_at').maybeSingle();
  if (error && error.code !== '23505') throw error;
  if (!data) throw new RevisionConflict();
  return data.updated_at as string;
}
