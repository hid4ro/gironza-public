import type { GenerateContentParameters } from '@google/genai';
import { AIUnavailableError } from './errors';

const PROXY_URL = '/api/generate';

/**
 * Same shape as the SDK's `ai.models.generateContent`, but the request goes to
 * the app's own route (api/generate.js), which calls Cloudflare Workers AI.
 */
export const serverAI = {
  models: {
    generateContent: async ({ model, contents, config }: GenerateContentParameters): Promise<any> => {
      let response: Response;
      try {
        response = await fetch(PROXY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, contents, config }),
        });
      } catch (error) {
        if (!navigator.onLine) throw new AIUnavailableError('offline', 'オフラインでは使えません。ネットにつながってから、もう一度お試しください。');
        throw error;
      }
      let data: any = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      if (!response.ok) {
        const code = data?.error;
        if (code === 'quota') {
          throw new AIUnavailableError('quota', '今日の無料のAI枠を使い切りました。朝9時にまた使えます。設定から自分のAPIキーを登録すると続けられます。');
        }
        if (code === 'image-unsupported') {
          throw new AIUnavailableError('image-unsupported', 'このアプリのAIでは画像を生成できません。');
        }
        if (response.status === 429 || code === 'busy') {
          throw new AIUnavailableError('busy', 'AIが混み合っているか、使える回数の上限に達しました。時間をおいてもう一度お試しください。');
        }
        if (code === 'unconfigured') {
          throw new AIUnavailableError('unconfigured', 'このアプリのAIはいま使えません。設定から自分のAPIキーを登録すると使えます。');
        }
        if (code === 'too-large') {
          throw new AIUnavailableError('too-large', '送る内容が長すぎます。新しい議論で始めるか、自分のAPIキーを登録してください。');
        }
        if (code === 'upstream') {
          const status = Number.isInteger(data?.upstreamStatus) ? data.upstreamStatus : null;
          const codes = Array.isArray(data?.upstreamCodes) ? data.upstreamCodes.filter(Number.isInteger) : [];
          const detail = data?.shape === 'no-text'
            ? 'AIの返事に本文がありませんでした'
            : status === 0
              ? 'Cloudflare につながりませんでした'
              : `Cloudflare ${status ?? '不明'}${codes.length ? `・コード ${codes.join(',')}` : ''}`;
          throw new AIUnavailableError('upstream', `このアプリのAIが応答できませんでした（${detail}）。時間をおいてもう一度お試しください。`);
        }
        if (code === 'invalid') {
          throw new AIUnavailableError('invalid', 'AIの返事を読み取れませんでした（JSONの形が崩れていました）。もう一度お試しください。');
        }
        throw new Error(`AI route failed (${response.status}${code ? `: ${code}` : ''})`);
      }
      return data ?? {};
    },
  },
};
