import { useState, useSyncExternalStore } from 'react';
import { LogIn, LogOut, RefreshCw } from 'lucide-react';
import { IS_EMBEDDED } from '../mode';
import { DemoNotice } from '../demo/DemoNotice';
import { getSyncStatus, keepGuestData, moveGuestData, signInWith, signOut, subscribeSync, syncNow, UnsentChanges, type Provider, type SyncPhase } from '../cloud/sync';

const PROVIDERS: [Provider, string][] = [['google', 'Google でログイン'], ['github', 'GitHub でログイン']];

const PHASE_TEXT: Record<SyncPhase, string> = {
  off: '',
  syncing: '同期しています…',
  saved: '同期済みです。',
  error: '同期できませんでした。接続を確かめて「今すぐ同期」を押してください。',
  reload: 'ほかの端末の変更を取り込みました。再読み込みすると表示されます。',
};

/** ログインと同期: optional. Without it everything is saved on this device, as before. */
export const AccountSection = () => {
  const status = useSyncExternalStore(subscribeSync, getSyncStatus);
  const [pending, setPending] = useState<Provider | 'out' | 'move' | ''>('');
  const [problem, setProblem] = useState('');
  const [unsent, setUnsent] = useState(false);
  const [showOpenApp, setShowOpenApp] = useState(false);

  const login = async (provider: Provider) => {
    if (pending) return;
    if (!navigator.onLine) return setProblem('オフラインではログインできません。');
    setPending(provider);
    setProblem('');
    try {
      await signInWith(provider);
    } catch {
      setProblem('ログインを始められませんでした。少し時間をおいてもう一度お試しください。');
      setPending('');
    }
  };

  const logout = async (discardUnsent = false) => {
    setPending('out');
    setProblem('');
    try {
      await signOut({ discardUnsent });
    } catch (error) {
      if (error instanceof UnsentChanges) setUnsent(true);
      else setProblem('ログアウトできませんでした。少し時間をおいてもう一度お試しください。');
      setPending('');
    }
  };

  const move = async () => {
    setPending('move');
    setProblem('');
    try {
      await moveGuestData();
      window.location.reload();
    } catch {
      setProblem('このアカウントに保存できなかったので、移していません。ログイン前のデータはそのまま残っています。接続を確かめて、もう一度お試しください。');
      setPending('');
    }
  };

  return (
    <section className="settings-row" id="account" tabIndex={-1}>
      <div className="settings-label">
        <h3 className="modal-section-title">ログインと同期</h3>
      </div>
      <div className="settings-body">
        {IS_EMBEDDED ? (
          <>
            {/* Inside the portfolio page: the buttons stay, and pressing one says where login works. */}
            <p className="settings-text">
              {'ログインしなくても、すべての機能が使えます。データはこのブラウザに保存されます。'
                + 'ログインすると、議論の履歴、保存した参加者、追加したジャンルを、ほかの端末と同期できます。'}
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {PROVIDERS.map(([provider, label]) => (
                <button key={provider} type="button" className="btn btn-outline" onClick={() => setShowOpenApp(true)}>
                  <LogIn size={16} /> {label}
                </button>
              ))}
            </div>
            {showOpenApp && <DemoNotice />}
          </>
        ) : !status.configured ? (
          <p className="settings-text">同期は準備中です。データはこの端末に保存されます。</p>
        ) : status.user ? (
          <>
            <p className="text-base"><span className="text-muted">アカウント：</span><strong>{status.user.name}</strong></p>
            <p className="settings-text">
              {'議論の履歴、保存した参加者、追加したジャンルを、このアカウントのほかの端末と同期します。'
                + 'APIキーと「話者ごとのAI」の接続は、この端末にだけ残ります。'}
            </p>
            {status.guest && (
              <div className="settings-choice" role="group" aria-label="ログイン前のデータ">
                <p className="text-sm leading-relaxed">
                  {`ログインする前にこの端末で使っていたデータがあります（議論の履歴 ${status.guest.debates}件・保存した参加者 ${status.guest.speakers}人・ジャンル ${status.guest.genres}個）。`
                    + 'このアカウントに移すと、ほかの端末とも同期されます。移さなければ、この端末のログインしていないときの画面に残ります。'}
                </p>
                {status.phase === 'reload' && <p className="field-help">先に下の「再読み込み」を押してください。そのあとで移せます。</p>}
                <div className="grid grid-cols-2 gap-2.5">
                  <button type="button" className="btn btn-solid" disabled={Boolean(pending) || status.phase === 'reload'} onClick={() => void move()}>
                    {pending === 'move' ? '移しています…' : 'このアカウントに移す'}
                  </button>
                  <button type="button" className="btn btn-outline" disabled={Boolean(pending)} onClick={keepGuestData}>移さない</button>
                </div>
              </div>
            )}
            {status.phase !== 'off' && <p role="status" className={`text-sm ${status.phase === 'error' ? 'text-error font-bold' : 'text-ink-2'}`}>{PHASE_TEXT[status.phase]}</p>}
            <div className="grid grid-cols-2 gap-2.5">
              {status.phase === 'reload' ? (
                <button type="button" className="btn btn-solid" onClick={() => window.location.reload()}>
                  <RefreshCw size={16} /> 再読み込み
                </button>
              ) : (
                <button type="button" className="btn btn-outline" disabled={status.phase === 'syncing'} onClick={() => void syncNow()}>
                  <RefreshCw size={16} className={status.phase === 'syncing' ? 'animate-spin' : ''} /> 今すぐ同期
                </button>
              )}
              <button type="button" className="btn btn-outline" disabled={pending === 'out'} onClick={() => { setUnsent(false); void logout(); }}>
                <LogOut size={16} /> ログアウト
              </button>
            </div>
            {unsent && (
              <div className="settings-confirm">
                <p className="text-sm font-bold text-error leading-relaxed">
                  {'まだ送れていない変更があるので、ログアウトしませんでした。接続を確かめてもう一度お試しください。'
                    + 'このままログアウトすると、送れていない変更はなくなります。'}
                </p>
                <div className="flex gap-2">
                  <button type="button" className="btn btn-outline flex-1" onClick={() => setUnsent(false)}>やめる</button>
                  <button type="button" className="btn btn-danger flex-1" disabled={Boolean(pending)} onClick={() => void logout(true)}>変更を捨ててログアウト</button>
                </div>
              </div>
            )}
            <p className="field-help">ログアウトすると、このアカウントのデータはこの端末から消え、ログインしていないときのデータに戻ります。クラウドの分は残り、次にログインすると戻ってきます。ログインの期限が切れたときは、送り終えた分だけを次の起動で端末から消します。</p>
          </>
        ) : (
          <>
            <p className="settings-text">
              {'ログインしなくても、すべての機能が使えます。データはこの端末に保存されます。'
                + 'ログインすると、議論の履歴、保存した参加者、追加したジャンルを、アカウントごとにほかの端末と同期できます。'
                + '同期するデータは Supabase に保存されます。APIキーは送りません。'}
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {PROVIDERS.map(([provider, label]) => (
                <button key={provider} type="button" className="btn btn-outline" disabled={Boolean(pending)} onClick={() => void login(provider)}>
                  <LogIn size={16} /> {pending === provider ? '移動しています…' : label}
                </button>
              ))}
            </div>
          </>
        )}
        {problem && <p role="alert" className="text-sm text-error font-bold">{problem}</p>}
      </div>
    </section>
  );
};
