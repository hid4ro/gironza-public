import { checkRequest, IMAGE_MODEL, InputError } from './_generate-input.js';
import { getWorkersAiConfig, runWorkersAi } from './_workers-ai.js';

// The app's Cloudflare Workers AI route for people without a registered key.
const hour = 60 * 60 * 1000;
const perIpPerHour = 60;
const allPerHour = 800;
const recent = [];

function allowRequest(ip, now) {
  while (recent.length && now - recent[0].time > hour) recent.shift();
  if (recent.length >= allPerHour) return false;
  if (recent.filter(entry => entry.ip === ip).length >= perIpPerHour) return false;
  recent.push({ ip, time: now });
  return true;
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().toLowerCase();
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { error: 'method' });
  }
  if (!sameOrigin(req)) return send(res, 403, { error: 'origin' });

  let body = req.body;
  if (typeof body === 'string') {
    if (body.length > 200_000) return send(res, 413, { error: 'too-large' });
    try {
      body = JSON.parse(body);
    } catch {
      return send(res, 400, { error: 'bad-request' });
    }
  }

  let request;
  try {
    request = checkRequest(body);
  } catch (error) {
    if (error instanceof InputError) return send(res, error.code === 'too-large' ? 413 : 400, { error: error.code });
    throw error;
  }

  if (request.model === IMAGE_MODEL) return send(res, 400, { error: 'image-unsupported' });
  const config = getWorkersAiConfig();
  if (!config) return send(res, 503, { error: 'unconfigured' });

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  if (!allowRequest(ip, Date.now())) return send(res, 429, { error: 'busy' });

  const { status, body: payload } = await runWorkersAi(config, request);
  return send(res, status, payload);
}
