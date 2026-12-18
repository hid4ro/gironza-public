import { useEffect, useRef } from 'react';
import { answerConsent, cancelConsent, useConsentPending } from '../ai/consent';
import { useBackLayer } from '../hooks/useBackLayer';

export function ConsentDialog() {
  const open = useConsentPending();
  const okRef = useRef<HTMLButtonElement>(null);
  // The back button closes the question without an answer, like Esc.
  useBackLayer('consent', open, cancelConsent);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    okRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cancelConsent();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="modal-overlay z-[300] items-end sm:items-center">
      <div role="dialog" aria-modal="true" aria-labelledby="consent-title" aria-describedby="consent-body consent-options"
        className="consent-panel modal max-w-md">
        <h2 id="consent-title" className="text-xl mb-2">AIに送る前に</h2>
        <p id="consent-body" className="text-base leading-relaxed text-ink">
          この内容は Cloudflare Workers AI に送られます。
          Cloudflare Workers AI の通常の処理では、入力と出力はリクエストの完了後に保存されず、学習にも使われません。
          アバター画像を探すときは、参加者の名前を Wikipedia に送ります。
        </p>
        <p id="consent-options" className="text-sm text-muted mt-2 leading-relaxed">
          自分のAPIキーを設定に登録すると、そのキーで Google の Gemini に直接送ります。送らない場合はAIを使う機能が止まります。あとで設定から変えられます。
        </p>
        <div className="flex gap-2 mt-5">
          <button type="button" onClick={() => answerConsent(false)}
            className="btn btn-outline flex-1">
            送らない
          </button>
          <button ref={okRef} type="button" onClick={() => answerConsent(true)}
            className="btn btn-solid flex-1">
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
