// Checks and trims what the browser may ask of the app's Workers AI route.
// Only text prompts with the options the app itself uses get through.

export const DEFAULT_MODEL = 'gemini-3.8-flash';
export const TEXT_MODELS = new Set(['gemini-3.8-flash', 'gemini-3.1-flash-lite']);
export const IMAGE_MODEL = 'gemini-3.1-flash-lite-image';
export const LIMITS = {
  bodyChars: 120_000,
  promptChars: 40_000,
  systemChars: 12_000,
  schemaChars: 6_000,
  maxOutputTokens: 4096,
};

const SAFETY_CATEGORIES = new Set([
  'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  'HARM_CATEGORY_DANGEROUS_CONTENT', 'HARM_CATEGORY_HARASSMENT',
]);
const SAFETY_THRESHOLDS = new Set(['BLOCK_NONE', 'BLOCK_ONLY_HIGH', 'BLOCK_MEDIUM_AND_ABOVE', 'BLOCK_LOW_AND_ABOVE']);
const THINKING_LEVELS = new Set(['LOW', 'MEDIUM', 'HIGH', 'MINIMAL']);

export class InputError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function textParts(parts) {
  if (!Array.isArray(parts) || parts.length === 0 || parts.length > 8) throw new InputError('bad-request');
  return parts.map(part => {
    if (!isObject(part) || typeof part.text !== 'string' || Object.keys(part).length !== 1) {
      throw new InputError('bad-request');
    }
    return { text: part.text };
  });
}

/** Accepts the three shapes the app sends and returns SDK `contents`. */
export function normalizeContents(contents) {
  if (typeof contents === 'string') return [{ role: 'user', parts: [{ text: contents }] }];
  const list = Array.isArray(contents) ? contents : [contents];
  if (list.length === 0 || list.length > 8) throw new InputError('bad-request');
  return list.map(item => {
    if (!isObject(item)) throw new InputError('bad-request');
    const role = item.role === undefined ? 'user' : item.role;
    if (role !== 'user' && role !== 'model') throw new InputError('bad-request');
    return { role, parts: textParts(item.parts) };
  });
}

function pickConfig(config, isImage) {
  if (config === undefined || config === null) return {};
  if (!isObject(config)) throw new InputError('bad-request');
  const out = {};
  if (config.systemInstruction !== undefined) {
    if (typeof config.systemInstruction !== 'string') throw new InputError('bad-request');
    out.systemInstruction = config.systemInstruction;
  }
  for (const key of ['temperature', 'topP']) {
    const value = config[key];
    if (typeof value === 'number' && value >= 0 && value <= 2) out[key] = value;
  }
  if (Number.isInteger(config.topK) && config.topK > 0 && config.topK <= 100) out.topK = config.topK;
  if (Number.isInteger(config.maxOutputTokens) && config.maxOutputTokens > 0) {
    out.maxOutputTokens = Math.min(config.maxOutputTokens, LIMITS.maxOutputTokens);
  }
  if (isObject(config.thinkingConfig) && THINKING_LEVELS.has(config.thinkingConfig.thinkingLevel)) {
    out.thinkingConfig = { thinkingLevel: config.thinkingConfig.thinkingLevel };
  }
  if (Array.isArray(config.safetySettings)) {
    out.safetySettings = config.safetySettings
      .filter(item => isObject(item) && SAFETY_CATEGORIES.has(item.category) && SAFETY_THRESHOLDS.has(item.threshold))
      .slice(0, 4)
      .map(({ category, threshold }) => ({ category, threshold }));
  }
  if (config.responseMimeType === 'application/json' || config.responseMimeType === 'text/plain') {
    out.responseMimeType = config.responseMimeType;
  }
  if (isObject(config.responseSchema)) {
    if (JSON.stringify(config.responseSchema).length > LIMITS.schemaChars) throw new InputError('too-large');
    out.responseSchema = config.responseSchema;
  }
  if (isImage) {
    delete out.responseMimeType;
    delete out.responseSchema;
    delete out.thinkingConfig;
  }
  return out;
}

/** Returns `{ model, contents, config }` for the route, or throws InputError. */
export function checkRequest(body) {
  if (!isObject(body)) throw new InputError('bad-request');
  if (JSON.stringify(body).length > LIMITS.bodyChars) throw new InputError('too-large');
  const requested = typeof body.model === 'string' ? body.model : DEFAULT_MODEL;
  const isImage = requested === IMAGE_MODEL;
  // Model names are browser request labels. Unknown labels use the default text label.
  const model = isImage || TEXT_MODELS.has(requested) ? requested : DEFAULT_MODEL;
  const contents = normalizeContents(body.contents);
  const config = pickConfig(body.config, isImage);
  const promptChars = contents.reduce((sum, item) => sum + item.parts.reduce((n, part) => n + part.text.length, 0), 0);
  if (promptChars === 0) throw new InputError('bad-request');
  if (promptChars > LIMITS.promptChars) throw new InputError('too-large');
  if ((config.systemInstruction?.length ?? 0) > LIMITS.systemChars) throw new InputError('too-large');
  if (isImage && promptChars > 2000) throw new InputError('too-large');
  return { model, contents, config };
}

/** Keeps only what the app reads from a response. */
export function shapeResponse(response) {
  const candidates = (response?.candidates ?? []).slice(0, 1).map(candidate => ({
    finishReason: candidate.finishReason,
    content: {
      parts: (candidate.content?.parts ?? [])
        .filter(part => !part.thought && (typeof part.text === 'string' || part.inlineData))
        .map(part => part.inlineData
          ? { inlineData: { mimeType: part.inlineData.mimeType, data: part.inlineData.data } }
          : { text: part.text }),
    },
  }));
  const text = candidates[0]?.content.parts.filter(part => typeof part.text === 'string').map(part => part.text).join('') ?? '';
  const blockReason = response?.promptFeedback?.blockReason;
  return { text, candidates, ...(blockReason ? { promptFeedback: { blockReason } } : {}) };
}
