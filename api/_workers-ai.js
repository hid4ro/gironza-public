import { shapeResponse } from './_generate-input.js';

const model = '@cf/google/gemma-4-26b-a4b-it';
const timeoutMs = 25_000;

function readWorkersAiSettings() {
  const normalizedAccountId = process.env.CLOUDFLARE_ACCOUNT_ID
    ?.normalize('NFKC')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .trim()
    .toLowerCase();
  let accountId = normalizedAccountId;
  if (!/^[0-9a-f]{32}$/.test(normalizedAccountId)) {
    const matches = normalizedAccountId?.match(/(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/g);
    accountId = matches?.length === 1 ? matches[0] : undefined;
  }
  const { token, tokenFixes } = readToken(process.env.CLOUDFLARE_AI_TOKEN);
  const accountIdStatus = accountId ? 'ok' : normalizedAccountId ? 'not-32-hex' : 'missing';
  const tokenStatus = !token ? 'missing' : /^[A-Za-z0-9_-]{20,}$/.test(token) ? 'ok' : 'unusual-characters';
  const configured = accountIdStatus === 'ok' && tokenStatus !== 'missing';
  return { accountId, token, configured, accountIdStatus, tokenStatus, tokenFixes };
}

// A pasted token often carries the header's "Bearer ", quotes or invisible characters.
// Remove them and say which were removed (never the value itself).
function readToken(raw) {
  const tokenFixes = [];
  let token = raw ?? '';
  const visible = token.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '');
  if (visible !== token) tokenFixes.push('invisible');
  token = visible.trim();
  const unquoted = token.replace(/^(["'`])(.*)\1$/s, '$2').trim();
  if (unquoted !== token) tokenFixes.push('quotes');
  token = unquoted;
  const bare = token.replace(/^bearer\s+/i, '');
  if (bare !== token) tokenFixes.push('bearer');
  token = bare.trim();
  return { token: token || undefined, tokenFixes };
}

export function getWorkersAiConfig() {
  const { accountId, token, configured } = readWorkersAiSettings();
  return configured ? { accountId, token } : null;
}

export function getWorkersAiStatus() {
  const { configured, accountIdStatus, tokenStatus, tokenFixes } = readWorkersAiSettings();
  const status = { configured, accountId: accountIdStatus, token: tokenStatus };
  if (tokenFixes.length) status.tokenFixes = tokenFixes;
  return status;
}

// Asks Cloudflare whether the token is alive, without running a model (no cost).
// Account-owned tokens verify under the account, user tokens under /user.
export async function checkWorkersAiToken() {
  const { accountId, token, configured } = readWorkersAiSettings();
  if (!configured) return 'unconfigured';
  const base = 'https://api.cloudflare.com/client/v4';
  let rejected = null;
  for (const [kind, url] of [['account', `${base}/accounts/${accountId}/tokens/verify`], ['user', `${base}/user/tokens/verify`]]) {
    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
      });
      const data = await response.json().catch(() => null);
      const state = data?.result?.status;
      if (response.ok && data?.success === true) {
        return state === 'active' ? `active-${kind}-token` : `${kind}-token-${typeof state === 'string' ? state.replace(/[^a-z_-]/gi, '') : 'unknown'}`;
      }
      const code = Array.isArray(data?.errors) ? data.errors.map(error => error?.code).find(Number.isInteger) : undefined;
      rejected = `rejected-${response.status}${code ? `-${code}` : ''}`;
    } catch {
      rejected = rejected ?? 'unreachable';
    }
  }
  return rejected ?? 'unreachable';
}

export async function runWorkersAi({ accountId, token }, { contents, config }) {
  const wantsJson = config.responseMimeType === 'application/json';
  const systemParts = config.systemInstruction === undefined ? [] : [config.systemInstruction];
  if (wantsJson) {
    systemParts.push('JSON だけを返してください。前後に説明やコードフェンスを付けないでください。');
    if (config.responseSchema) systemParts.push(JSON.stringify(config.responseSchema));
  }

  const messages = contents.map(({ role, parts }) => ({
    role: role === 'model' ? 'assistant' : 'user',
    content: parts.map(part => part.text).join('\n\n'),
  }));
  if (systemParts.length) messages.unshift({ role: 'system', content: systemParts.join('\n\n') });

  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        messages,
        max_tokens: config.maxOutputTokens ?? 2048,
        temperature: config.temperature,
        chat_template_kwargs: { enable_thinking: false },
        options: { rejectIfBusy: true },
      }),
      redirect: 'error',
      signal,
    });
    const data = await response.json().catch(() => null);
    if (signal.aborted) return { status: 429, body: { error: 'busy' } };
    if (response.status === 429) {
      const quota = Array.isArray(data?.errors) && data.errors.some(error => error?.code === 3036);
      return { status: 429, body: { error: quota ? 'quota' : 'busy' } };
    }

    if (!response.ok || data?.success !== true) {
      // Cloudflare's HTTP status and error code carry no secret; they say which setting to fix.
      const codes = Array.isArray(data?.errors)
        ? data.errors.map(error => error?.code).filter(code => Number.isInteger(code)).slice(0, 3)
        : [];
      console.error('workers-ai upstream failure', response.status, codes.join(',') || '-');
      return { status: 502, body: { error: 'upstream', upstreamStatus: response.status, upstreamCodes: codes } };
    }
    const choice = data.result?.choices?.[0];
    const content = choice?.message?.content;
    let reply = data.result?.response;
    if (typeof content === 'string') {
      reply = content;
    } else if (Array.isArray(content)) {
      const textParts = content.filter(part => part?.type === 'text' && typeof part.text === 'string');
      if (textParts.length) reply = textParts.map(part => part.text).join('');
    }
    if (typeof reply !== 'string') {
      console.error('workers-ai reply without text');
      return { status: 502, body: { error: 'upstream', upstreamStatus: response.status, upstreamCodes: [], shape: 'no-text' } };
    }
    const fenced = reply.trim().match(/^```(?:[\w-]+[ \t]*\r?\n)?([\s\S]*?)```$/);
    const text = (fenced?.[1].trim() ?? reply).replaceAll(token, '[redacted]').replaceAll(accountId, '[redacted]');
    if (choice?.finish_reason === 'length' && !text.trim()) {
      return { status: 502, body: { error: 'upstream' } };
    }
    if (wantsJson) {
      try {
        JSON.parse(text);
      } catch {
        return { status: 502, body: { error: 'invalid' } };
      }
    }
    return {
      status: 200,
      body: shapeResponse({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] }),
    };
  } catch (error) {
    if (signal.aborted) return { status: 429, body: { error: 'busy' } };
    console.error('workers-ai request failed', error?.name || 'Error');
    return { status: 502, body: { error: 'upstream', upstreamStatus: 0, upstreamCodes: [] } };
  }
}
