import { checkWorkersAiToken, getWorkersAiStatus } from './_workers-ai.js';

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return send(res, 405, { error: 'method' });
  }

  const status = getWorkersAiStatus();
  // ?check=token also asks Cloudflare whether the token is alive (no model run, no cost).
  const query = String(req.url ?? '').split('?')[1] ?? '';
  if (new URLSearchParams(query).get('check') === 'token') status.tokenCheck = await checkWorkersAiToken();
  return send(res, 200, status);
}
