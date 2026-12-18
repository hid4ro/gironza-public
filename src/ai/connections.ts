import { useSyncExternalStore } from 'react';
import { GoogleGenAI } from '@google/genai';
import { localState } from '../storage';
import { AIUnavailableError, OFFLINE_MESSAGE } from './errors';
import type { AIClient } from '../hooks/useApiKey';

// A person's own AI for one speaker. The connection, key included, is kept only in
// this browser (`ai_connections`); a participant carries just the connection's id.
// Calls go from the browser straight to the provider, never through /api/*.

export type AIProvider = 'gemini' | 'anthropic' | 'openai';

/** `openai` is any OpenAI-compatible endpoint (OpenRouter, DeepSeek, Groq, a local Ollama...). */
export type AIConnection = {
  id: string;
  name: string;
  provider: AIProvider;
  baseUrl?: string;
  model: string;
  key: string;
};

const STORAGE_KEY = 'ai_connections';
const PROVIDERS: AIProvider[] = ['gemini', 'anthropic', 'openai'];

export const PROVIDER_LABELS: Record<AIProvider, string> = {
  gemini: 'Gemini',
  anthropic: 'Claude',
  openai: 'OpenAI互換',
};

export const OPENAI_PRESETS = [
  { label: 'OpenAI', url: 'https://api.openai.com/v1' },
  { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { label: 'DeepSeek', url: 'https://api.deepseek.com/v1' },
  { label: 'Groq', url: 'https://api.groq.com/openai/v1' },
  { label: 'Ollama（このパソコン）', url: 'http://localhost:11434/v1' },
] as const;

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const GEMINI_HOST = 'generativelanguage.googleapis.com';

// ---------- Storage ----------

function readConnection(value: unknown): AIConnection | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const { id, name, provider, baseUrl, model, key } = item;
  if (typeof id !== 'string' || !id) return null;
  if (typeof provider !== 'string' || !PROVIDERS.includes(provider as AIProvider)) return null;
  if (typeof model !== 'string' || !model.trim()) return null;
  if (typeof key !== 'string') return null;
  if (baseUrl !== undefined && typeof baseUrl !== 'string') return null;
  if (provider === 'openai' && !baseUrl) return null;
  return {
    id,
    name: typeof name === 'string' && name.trim() ? name.trim() : model.trim(),
    provider: provider as AIProvider,
    ...(provider === 'openai' ? { baseUrl: baseUrl as string } : {}),
    model: model.trim(),
    key,
  };
}

let cachedRaw: string | null | undefined;
let cachedList: AIConnection[] = [];

/** Every connection saved in this browser. Bad or partial data reads as none. */
export function listConnections(): AIConnection[] {
  const raw = localState.getItem(STORAGE_KEY);
  if (raw === cachedRaw) return cachedList;
  let list: AIConnection[] = [];
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      list = parsed.map(readConnection).filter((item): item is AIConnection => item !== null);
    }
  } catch {
    list = [];
  }
  cachedRaw = raw;
  cachedList = list;
  return list;
}

const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());

function writeConnections(list: AIConnection[]) {
  localState.setItem(STORAGE_KEY, JSON.stringify(list));
  emit();
}

export function getConnection(id: string | undefined): AIConnection | undefined {
  if (!id) return undefined;
  return listConnections().find(item => item.id === id);
}

/** Adds the connection, or replaces the one with the same id. */
export function saveConnection(conn: AIConnection): AIConnection {
  const clean = readConnection(conn);
  if (!clean) throw new Error('Invalid connection');
  const list = listConnections();
  const next = list.some(item => item.id === clean.id)
    ? list.map(item => (item.id === clean.id ? clean : item))
    : [...list, clean];
  writeConnections(next);
  return clean;
}

export function removeConnection(id: string) {
  writeConnections(listConnections().filter(item => item.id !== id));
}

export const newConnectionId = () => `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  // Another tab of this app saved or removed one.
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.endsWith(STORAGE_KEY)) listener();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
};

export const useConnections = () => useSyncExternalStore(subscribe, listConnections, listConnections);

// ---------- Display ----------

/** The key as it may be shown: the last four characters only. */
export function maskKey(key: string): string {
  if (!key) return 'キーなし';
  return `••••${key.slice(-4)}`;
}

export function connectionHost(conn: Pick<AIConnection, 'provider' | 'baseUrl'>): string {
  if (conn.provider === 'gemini') return GEMINI_HOST;
  if (conn.provider === 'anthropic') return 'api.anthropic.com';
  try {
    return new URL(conn.baseUrl ?? '').host;
  } catch {
    return conn.baseUrl ?? '';
  }
}

// ---------- URLs ----------

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function isLocalUrl(raw: string): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(raw.trim()).hostname);
  } catch {
    return false;
  }
}

/** Why the URL cannot be used, or null when it can: https, or http on this computer only. */
export function baseUrlProblem(raw: string): string | null {
  const value = raw.trim();
  if (!value) return 'URLを入れてください。';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'URLの形が正しくありません。';
  }
  if (url.username || url.password) return 'URLにユーザー名やパスワードは入れられません。';
  if (url.protocol === 'https:') return null;
  if (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)) return null;
  return 'URLは https:// で始めてください（このパソコンの localhost だけ http:// も使えます）。';
}

export const trimBaseUrl = (raw: string) => raw.trim().replace(/\/+$/, '');

// ---------- Calls ----------

type Part = { text?: unknown } | string;

function textOf(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join('\n');
  if (typeof value === 'object') {
    const item = value as { text?: unknown; parts?: Part[] };
    if (Array.isArray(item.parts)) return textOf(item.parts);
    if (typeof item.text === 'string') return item.text;
  }
  return '';
}

/** The prompt and options the app passes in the Gemini SDK's shape. */
export function readRequest(params: any) {
  const config = params?.config ?? {};
  const temperature = typeof config.temperature === 'number' ? config.temperature : undefined;
  const maxTokens = typeof config.maxOutputTokens === 'number' && config.maxOutputTokens > 0
    ? Math.floor(config.maxOutputTokens)
    : 1024;
  return {
    prompt: textOf(params?.contents).trim(),
    system: textOf(config.systemInstruction).trim(),
    temperature,
    maxTokens,
  };
}

function statusError(conn: AIConnection, status: number): AIUnavailableError {
  const host = connectionHost(conn);
  if (status === 401 || status === 403) {
    return new AIUnavailableError('auth', `${conn.name} のキーが正しくないか、このモデルを使う権限がありません。`);
  }
  if (status === 404) {
    return new AIUnavailableError('not-found', `${conn.name} のモデル「${conn.model}」か、${host} のURLが見つかりませんでした。モデル名とURLを確かめてください。`);
  }
  if (status === 429) {
    return new AIUnavailableError('busy', `${conn.name} が混み合っているか、使える回数の上限に達しました。時間をおいてもう一度お試しください。`);
  }
  return new AIUnavailableError('upstream', `${conn.name} が応答できませんでした（${host}・${status}）。時間をおいてもう一度お試しください。`);
}

function networkError(conn: AIConnection): AIUnavailableError {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return new AIUnavailableError('offline', OFFLINE_MESSAGE);
  }
  return new AIUnavailableError('network', `${connectionHost(conn)} にブラウザからつながりませんでした。このサービスがブラウザからの呼び出しを受け付けていないか、URLが違うかもしれません。`);
}

const emptyError = (conn: AIConnection) =>
  new AIUnavailableError('empty', `${conn.name} の返事に本文がありませんでした。もう一度お試しください。`);

async function post(conn: AIConnection, url: string, headers: Record<string, string>, body: unknown): Promise<Response> {
  try {
    return await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  } catch {
    // The browser hides the cause (CORS, DNS, refused); the original error is not kept.
    throw networkError(conn);
  }
}

async function readJson(response: Response): Promise<any> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function callAnthropic(conn: AIConnection, params: any): Promise<string> {
  const { prompt, system, temperature, maxTokens } = readRequest(params);
  const body: Record<string, unknown> = {
    model: conn.model,
    max_tokens: maxTokens,
    ...(system ? { system } : {}),
    messages: [{ role: 'user', content: prompt }],
    ...(temperature !== undefined ? { temperature: Math.min(1, Math.max(0, temperature)) } : {}),
  };
  const response = await post(conn, ANTHROPIC_URL, {
    'x-api-key': conn.key,
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
    'content-type': 'application/json',
  }, body);
  if (!response.ok) throw statusError(conn, response.status);
  const data = await readJson(response);
  const blocks = Array.isArray(data?.content) ? data.content : [];
  return blocks
    .filter((block: any) => block?.type === 'text' && typeof block.text === 'string')
    .map((block: any) => block.text)
    .join('');
}

async function callOpenAI(conn: AIConnection, params: any): Promise<string> {
  const { prompt, system, temperature, maxTokens } = readRequest(params);
  const url = `${trimBaseUrl(conn.baseUrl ?? '')}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (conn.key) headers.Authorization = `Bearer ${conn.key}`;
  const messages = [
    ...(system ? [{ role: 'system', content: system }] : []),
    { role: 'user', content: prompt },
  ];

  // Some models take only `max_completion_tokens`, some only their default temperature:
  // each is retried once when the provider says so.
  let tokensField: 'max_tokens' | 'max_completion_tokens' = 'max_tokens';
  let sendTemperature = temperature !== undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    const body: Record<string, unknown> = {
      model: conn.model,
      messages,
      ...(sendTemperature ? { temperature } : {}),
      [tokensField]: maxTokens,
    };
    const response = await post(conn, url, headers, body);
    if (response.status === 400) {
      let detail = '';
      try {
        detail = await response.text();
      } catch {
        detail = '';
      }
      if (tokensField === 'max_tokens' && detail.includes('max_tokens')) {
        tokensField = 'max_completion_tokens';
        continue;
      }
      if (sendTemperature && detail.includes('temperature')) {
        sendTemperature = false;
        continue;
      }
    }
    if (!response.ok) throw statusError(conn, response.status);
    const data = await readJson(response);
    const content = data?.choices?.[0]?.message?.content;
    return typeof content === 'string' ? content : textOf(content);
  }
  throw statusError(conn, 400);
}

async function callGemini(conn: AIConnection, params: any): Promise<string> {
  let response;
  try {
    response = await new GoogleGenAI({ apiKey: conn.key }).models.generateContent({ ...params, model: conn.model });
  } catch (error) {
    const status = (error as { status?: unknown })?.status;
    if (typeof status === 'number') throw statusError(conn, status);
    throw networkError(conn);
  }
  return response?.text ?? '';
}

/** The same shape as the client from getAI(), talking to this connection's provider with its model. */
export function clientFor(conn: AIConnection): AIClient {
  return {
    models: {
      generateContent: async (params: any) => {
        const text = conn.provider === 'anthropic' ? await callAnthropic(conn, params)
          : conn.provider === 'openai' ? await callOpenAI(conn, params)
          : await callGemini(conn, params);
        if (!text.trim()) throw emptyError(conn);
        return { text };
      },
    },
  };
}

/** One small call to see that the key, model and URL work. */
export async function testConnection(conn: AIConnection): Promise<{ ok: boolean; message: string }> {
  try {
    await clientFor(conn).models.generateContent({
      contents: [{ parts: [{ text: '「はい」とだけ答えてください。' }] }],
      config: { maxOutputTokens: 256, temperature: 0 },
    });
    return { ok: true, message: `${conn.name} につながりました。` };
  } catch (error) {
    // A reply without text still means the key and the model were accepted.
    if (error instanceof AIUnavailableError && error.reason === 'empty') {
      return { ok: true, message: `${conn.name} につながりました（返事は空でした）。` };
    }
    if (error instanceof AIUnavailableError) return { ok: false, message: error.message };
    return { ok: false, message: `${conn.name} を確かめられませんでした。` };
  }
}
