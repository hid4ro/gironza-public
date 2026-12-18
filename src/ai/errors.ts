export type AIUnavailableReason = 'offline' | 'busy' | 'quota' | 'image-unsupported' | 'unconfigured' | 'too-large' | 'declined' | 'upstream' | 'invalid'
  // A speaker's own connection (connections.ts).
  | 'network' | 'auth' | 'not-found' | 'empty';

/** An AI request that did not run, with a message meant for the person using the app. */
export class AIUnavailableError extends Error {
  constructor(public readonly reason: AIUnavailableReason, message: string) {
    super(message);
    this.name = 'AIUnavailableError';
  }
}

export const OFFLINE_MESSAGE = 'オフラインでは使えません。ネットにつながってから、もう一度お試しください。';
export const DECLINED_MESSAGE = 'AIを使わない設定になっています。設定の「AIの使い方」から変えるか、自分のAPIキーを登録すると使えます。';

/** Turns any AI failure into the message the app shows (the original wording for key problems). */
export function describeAIError(error: unknown, fallback: string): string {
  if (error instanceof AIUnavailableError) return error.message;
  const errMsg = String((error as { message?: string })?.message || error);
  if (errMsg.includes('permission denied') || errMsg.includes('PERMISSION_DENIED') || errMsg.includes('403')) {
    return 'Gemini APIのアクセス権限エラー（permission denied）が発生しました。設定（⚙️）から有効なAPIキーを設定・確認してください。';
  }
  if (errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('depleted') || errMsg.includes('429')) {
    return 'APIの利用上限または無料クレジット残高が不足しています。設定（⚙️）から有効なAPIキーに変更してください。';
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return OFFLINE_MESSAGE;
  return fallback;
}

export const SUGGESTION_FAILURE_MESSAGE = 'AIで提案できませんでした。時間をおいてもう一度お試しください。設定からAIの使い方を確認できます。';

export function describeKeyTestError(error: unknown): string {
  const detail = String((error as { message?: string })?.message ?? error);
  if (/\b429\b|RESOURCE_EXHAUSTED|quota|depleted/i.test(detail)) {
    return '使える回数を超えました。時間をおいて試してください。';
  }
  if (/API_KEY_INVALID|api key (?:is )?(?:invalid|not valid)|invalid (?:api )?key|UNAUTHENTICATED|PERMISSION_DENIED|permission denied|\b40[13]\b/i.test(detail)) {
    return 'キーが正しくありません。';
  }
  if ((typeof navigator !== 'undefined' && navigator.onLine === false) ||
      /failed to fetch|network|load failed|fetch failed|ECONN|ENOTFOUND|timed?\s*out/i.test(detail)) {
    return '接続できませんでした。';
  }
  return '接続テストに失敗しました。';
}
