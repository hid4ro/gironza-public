import { useEffect, useRef, useState } from 'react';
import { Smartphone, X } from 'lucide-react';
import { isIOS, isStandalone, promptInstall } from '../pwa';
import { IS_DEMO } from '../mode';
import { useBackLayer } from '../hooks/useBackLayer';

/** Menu entry: ホーム画面に追加. Hidden in the demo and once the app runs from the home screen. */
export function InstallButton({ className = '' }: { className?: string }) {
  const [showHelp, setShowHelp] = useState(false);
  useBackLayer('install', showHelp, () => setShowHelp(false));
  if (IS_DEMO || isStandalone()) return null;
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          if (!(await promptInstall())) setShowHelp(true);
        }}
        className={`tour-install icon-btn ${className}`}
        title="ホーム画面に追加"
        aria-label="ホーム画面に追加"
      >
        <Smartphone size={20} />
      </button>
      {showHelp && <InstallHelp onClose={() => setShowHelp(false)} />}
    </>
  );
}

function InstallHelp({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const ios = isIOS();
  return (
    <div className="modal-overlay z-[150] items-end sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="install-title"
        className="modal max-w-sm text-left"
        onClick={event => event.stopPropagation()}>
        <div className="modal-head mb-2">
          <h2 id="install-title">ホーム画面に追加</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="閉じる" className="icon-btn"><X size={20} /></button>
        </div>
        {ios ? (
          <ol className="text-base leading-relaxed list-decimal pl-5 space-y-1">
            <li>Safari の下の共有ボタン（四角から矢印が出ている形）を押します。</li>
            <li>「ホーム画面に追加」を選び、「追加」を押します。</li>
          </ol>
        ) : (
          <p className="text-base leading-relaxed">
            ブラウザのメニュー（︙ や ⋯）から「ホーム画面に追加」または「アプリをインストール」を選びます。
          </p>
        )}
        <p className="text-sm text-muted mt-3">追加すると、アプリのように全画面で開けます。</p>
      </div>
    </div>
  );
}
